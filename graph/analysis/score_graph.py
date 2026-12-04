"""第三阶段：局面评分。

把对局看成图上的随机游走：节点 = 局面，边 = 走法；终局节点带回报。
用吸收马尔可夫链求解 "从某局面出发走到终局" 的路径积分：
    V(s) = E[ payoff(T) | S_0 = s ]
         = sum_{s'} P(s -> s') V(s')

输出紧凑 JSON 供 Vue 可视化页面读取。
"""

import argparse
import hashlib
import json
import math
from collections import Counter, defaultdict, deque
from pathlib import Path

import chess
import chess.pgn

RESULT_CODE = {"1-0": "W", "0-1": "B", "1/2-1/2": "D"}


def position_key(board: chess.Board) -> str:
    """FEN 前四段：局面、行棋方、易位权、吃过路兵。"""
    return " ".join(board.fen().split()[:4])


def short_id(key: str) -> str:
    return hashlib.sha1(key.encode()).hexdigest()[:8]


def san_of(fen: str, uci: str) -> str:
    """把 UCI 走法还原成 SAN；变体局面失败时退回 UCI。"""
    try:
        board = chess.Board(fen)
        return board.san(chess.Move.from_uci(uci))
    except Exception:
        try:
            board = chess.Board(fen, chess960=True)
            return board.san(chess.Move.from_uci(uci))
        except Exception:
            return uci


def collect_games(game_iterable):
    """从一批 PGN 对局对象构建图；留出验证时复用。"""
    nodes: dict[str, dict] = {}
    edges: Counter = Counter()
    edge_uci: dict[tuple[str, str], str] = {}
    terminal: dict[str, Counter] = defaultdict(Counter)
    prior: Counter = Counter()
    games = 0
    plies = 0

    for game in game_iterable:
        code = RESULT_CODE.get(game.headers.get("Result", ""))
        if code is None:
            continue
        games += 1
        prior[code] += 1

        board = game.board()
        prev = position_key(board)
        nodes.setdefault(prev, {"fen": prev, "visits": 0, "ply": 0, "side": board.turn})
        nodes[prev]["visits"] += 1

        for move in game.mainline_moves():
            board.push(move)
            plies += 1
            key = position_key(board)
            if key not in nodes:
                nodes[key] = {
                    "fen": key,
                    "visits": 0,
                    "ply": board.ply(),
                    "side": board.turn,
                }
            nodes[key]["visits"] += 1
            pair = (prev, key)
            edges[pair] += 1
            edge_uci.setdefault(pair, move.uci())
            prev = key

        terminal[prev][code] += 1

    return nodes, edges, edge_uci, terminal, prior, games, plies


def collect(pgn_path: Path):
    with pgn_path.open(encoding="utf-8") as handle:
        games = []
        while True:
            game = chess.pgn.read_game(handle)
            if game is None:
                break
            games.append(game)
    return collect_games(games)


def solve(nodes, edges, terminal, prior):
    """部分吸收马尔可夫链的路径积分。

    每个局面 s 以观测频率 q_s = 终局次数 / 访问次数 在此吸收，
    其余情况按观测走法分布继续游走。终局回报取该局面的结果分布。
    返回值均为白方视角概率：pw = P(白胜), pd = P(和), pb = P(黑胜)。
    """
    total = sum(prior.values())
    prior_dist = {c: prior[c] / total for c in ("W", "D", "B")}

    # 邻接表一次构建，后续求解都是 O(V + E)
    adj: dict[str, list[tuple[str, int]]] = defaultdict(list)
    out_sum: Counter = Counter()
    for (a, b), w in edges.items():
        adj[a].append((b, w))
        out_sum[a] += w

    pw: dict[str, float] = {}
    pd: dict[str, float] = {}
    pb: dict[str, float] = {}
    ev: dict[str, float] = {}
    censored: set[str] = set()
    q: dict[str, float] = {}

    for s, info in nodes.items():
        visits = info["visits"]
        t = sum(terminal.get(s, Counter()).values())
        q[s] = t / visits if visits else 0.0
        if t:
            pw[s] = terminal[s]["W"] / t
            pd[s] = terminal[s]["D"] / t
            pb[s] = terminal[s]["B"] / t
        else:
            pw[s], pd[s], pb[s] = (
                prior_dist["W"],
                prior_dist["D"],
                prior_dist["B"],
            )
        ev[s] = 0.0
        if out_sum[s] == 0 and q[s] < 1:
            censored.add(s)

    # 终局回报固定为边界值，迭代时不被当前估计覆盖
    pay_w, pay_d, pay_b = dict(pw), dict(pd), dict(pb)

    # Kahn 拓扑排序；存在回路时改用迭代法
    indeg: Counter = Counter()
    for (_a, b) in edges:
        indeg[b] += 1
    queue = deque(s for s in nodes if indeg[s] == 0)
    topo = []
    while queue:
        s = queue.popleft()
        topo.append(s)
        for b, _w in adj.get(s, []):
            indeg[b] -= 1
            if indeg[b] == 0:
                queue.append(b)
    acyclic = len(topo) == len(nodes)

    def update(s: str) -> tuple[float, float, float, float]:
        """V(s) = q_s * payoff_s + (1 - q_s) * E[V(next)]"""
        qs = q[s]
        denom = out_sum[s]
        a, b, c, e = 0.0, 0.0, 0.0, 0.0
        if denom:
            for dst, w in adj.get(s, []):
                p = w / denom
                a += p * pw[dst]
                b += p * pd[dst]
                c += p * pb[dst]
                e += p * ev[dst]
        return (
            qs * pay_w[s] + (1 - qs) * a,
            qs * pay_d[s] + (1 - qs) * b,
            qs * pay_b[s] + (1 - qs) * c,
            (1 - qs) * (1.0 + e),
        )

    if acyclic:
        # 反向拓扑，一次扫过即为精确解
        for s in reversed(topo):
            pw[s], pd[s], pb[s], ev[s] = update(s)
        return pw, pd, pb, ev, censored, "topological", len(topo), 0.0

    # 有回路：值迭代，直到最大残差小于 1e-7
    iterations = 0
    residual = math.inf
    for iterations in range(1, 2001):
        residual = 0.0
        for s in nodes:
            a, b, c, e = update(s)
            residual = max(residual, abs(a - pw[s]), abs(b - pd[s]), abs(c - pb[s]))
            pw[s], pd[s], pb[s], ev[s] = a, b, c, e
        if residual < 1e-7:
            break
    return pw, pd, pb, ev, censored, "iteration", iterations, residual


def build(pgn_path: Path, out_path: Path, min_visits: int) -> dict:
    nodes, edges, edge_uci, terminal, prior, games, plies = collect(pgn_path)
    pw, pd, pb, ev, censored, method, iterations, residual = solve(
        nodes, edges, terminal, prior
    )

    prior_total = sum(prior.values())
    prior_dist = {c: prior[c] / prior_total for c in ("W", "D", "B")}

    has_parent = {b for (_a, b) in edges}
    roots = [k for k in nodes if k not in has_parent]
    include = {
        k
        for k, info in nodes.items()
        if info["visits"] >= min_visits or k in roots or k in terminal
    }

    # 位标志：1=有终局记录, 2=删失, 4=根, 8=低支持度
    out_nodes = []
    for k in sorted(include, key=lambda x: nodes[x]["ply"]):
        info = nodes[k]
        flags = 0
        if k in terminal:
            flags |= 1
        if k in censored:
            flags |= 2
        if k in roots:
            flags |= 4
        if info["visits"] < 3:
            flags |= 8
        out_nodes.append(
            [
                short_id(k),
                info["fen"],
                info["ply"],
                info["visits"],
                round(pw[k], 4),
                round(pd[k], 4),
                round(pb[k], 4),
                round(pw[k] - pb[k], 4),
                round(ev[k], 2),
                flags,
            ]
        )

    out_degree: Counter = Counter()
    for (a, _b), w in edges.items():
        out_degree[a] += w

    out_links = []
    for (a, b), w in edges.items():
        if a not in include or b not in include:
            continue
        out_links.append(
            [
                short_id(a),
                short_id(b),
                w,
                round(w / out_degree[a], 4),
                san_of(nodes[a]["fen"], edge_uci[(a, b)]),
                edge_uci[(a, b)],
            ]
        )

    data = {
        "meta": {
            "games": games,
            "plies": plies,
            "positions": len(nodes),
            "transitions": len(edges),
            "absorbing": len(terminal),
            "censored": len(censored),
            "roots": len(roots),
            "solve_method": method,
            "iterations": iterations,
            "residual": residual,
            "prior": {
                "white": prior_dist["W"],
                "draw": prior_dist["D"],
                "black": prior_dist["B"],
            },
            "min_visits": min_visits,
            "exported_nodes": len(out_nodes),
            "exported_links": len(out_links),
            "source": f"lichess.org/api/games/user (Penguingm1, {games} games)",
        },
        "node_keys": ["id", "fen", "ply", "visits", "pw", "pd", "pb", "score", "ev", "flags"],
        "link_keys": ["source", "target", "weight", "prob", "san", "uci"],
        "nodes": out_nodes,
        "links": out_links,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")

    print(
        f"games={games} plies={plies} positions={len(nodes)} "
        f"transitions={len(edges)} absorbing={len(terminal)}"
    )
    print(
        f"solve={method} iterations={iterations} residual={residual:.2e} "
        f"export nodes={len(out_nodes)} links={len(out_links)}"
    )
    return data


def main() -> int:
    parser = argparse.ArgumentParser(description="Position scoring via path integral on the game graph")
    parser.add_argument("--pgn", default="graph/data/games_pool.pgn")
    parser.add_argument("--out", default="graph/analysis/data/scores.json")
    parser.add_argument("--min-visits", type=int, default=2)
    args = parser.parse_args()
    build(Path(args.pgn), Path(args.out), args.min_visits)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
