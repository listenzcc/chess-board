import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path

import chess
import chess.pgn


def node_key(board: chess.Board) -> str:
    """Normalized FEN: board + side to move + castling + en passant."""
    parts = board.fen().split()
    return " ".join(parts[:4])


def short_id(key: str) -> str:
    return hashlib.sha1(key.encode()).hexdigest()[:8]


def collapse_linear(nodes: dict, node_counts: defaultdict, edge_counts: defaultdict) -> tuple[list, list]:
    """把"一条路跑到黑"的线性链折叠成单个节点。

    中间局面（入度=1 且出度=1）无分叉无汇合，整段合并为一个链节点；
    链尾若为终局局面（出度=0 且入度=1）也吸收进来。标签记录
    当前状态（链首）与终局状态（链尾）。
    """
    out_map: defaultdict[str, list] = defaultdict(list)
    in_map: defaultdict[str, list] = defaultdict(list)
    for (a, b), w in edge_counts.items():
        out_map[a].append(b)
        in_map[b].append(a)

    roots = {k for k in nodes if len(in_map[k]) == 0}
    internal = {
        k
        for k in nodes
        if len(in_map[k]) == 1 and len(out_map[k]) == 1 and k not in roots
    }

    out_nodes = []
    out_links = []
    visited: set[str] = set()

    for k in nodes:
        if k in internal and k not in visited:
            # 只从链首出发：前驱不是 internal 的才是一段链的开头
            pred = in_map[k][0]
            if pred in internal:
                continue

            chain = [k]
            visited.add(k)
            while True:
                nxt = out_map[chain[-1]][0]
                if nxt in internal:
                    chain.append(nxt)
                    visited.add(nxt)
                    continue
                if len(out_map[nxt]) == 0 and len(in_map[nxt]) == 1:
                    # 终局局面吸收进链，整段"跑到黑"
                    chain.append(nxt)
                    visited.add(nxt)
                    succ = None
                    end_kind = "terminal"
                    break
                succ = nxt
                end_kind = "branch"
                break

            start_key, end_key = chain[0], chain[-1]
            cid = short_id(f"chain:{start_key}>{end_key}:{len(chain)}")
            out_nodes.append(
                {
                    "id": cid,
                    "fen": start_key,
                    "ply": nodes[start_key]["ply"],
                    # 合并的链段计为出现 1 次（出现次数可从链信息与边权重还原）
                    "count": 1,
                    "chain": {
                        "from": start_key.split(" ")[0],
                        "to": end_key.split(" ")[0],
                        "fromPly": nodes[start_key]["ply"],
                        "toPly": nodes[end_key]["ply"],
                        "positions": len(chain),
                        "end": end_kind,
                    },
                }
            )
            out_links.append(
                {
                    "source": short_id(pred),
                    "target": cid,
                    "weight": edge_counts[(pred, start_key)],
                }
            )
            if succ is not None:
                out_links.append(
                    {
                        "source": cid,
                        "target": short_id(succ),
                        "weight": edge_counts[(end_key, succ)],
                    }
                )
            continue

        if k not in visited:
            visited.add(k)
            out_nodes.append(
                {
                    "id": short_id(k),
                    "fen": k,
                    "ply": nodes[k]["ply"],
                    "count": node_counts[k],
                }
            )
            for b in out_map[k]:
                # internal 后继已折叠为链节点，其入边由链节点发射逻辑负责
                if b in internal:
                    continue
                out_links.append(
                    {"source": short_id(k), "target": short_id(b), "weight": edge_counts[(k, b)]}
                )

    return out_nodes, out_links


def build(pgn_path: Path, out_path: Path, collapse: bool = False) -> dict:
    nodes: dict[str, dict] = {}
    node_counts: defaultdict[str, int] = defaultdict(int)
    edge_counts: defaultdict[tuple[str, str], int] = defaultdict(int)

    game_count = 0
    total_plies = 0

    with pgn_path.open(encoding="utf-8") as handle:
        while True:
            game = chess.pgn.read_game(handle)
            if game is None:
                break
            game_count += 1

            board = game.board()
            prev_key = node_key(board)
            node_counts[prev_key] += 1
            nodes.setdefault(prev_key, {"ply": 0})

            for move in game.mainline_moves():
                board.push(move)
                total_plies += 1
                key = node_key(board)
                node_counts[key] += 1
                nodes.setdefault(key, {"ply": board.ply()})
                edge_counts[(prev_key, key)] += 1
                prev_key = key

    if collapse:
        out_nodes, out_links = collapse_linear(nodes, node_counts, edge_counts)
    else:
        out_nodes = [
            {
                "id": short_id(key),
                "fen": key,
                "ply": info["ply"],
                "count": node_counts[key],
            }
            for key, info in nodes.items()
        ]
        out_links = [
            {"source": short_id(a), "target": short_id(b), "weight": weight}
            for (a, b), weight in edge_counts.items()
        ]

    data = {
        "meta": {
            "games": game_count,
            "plies": total_plies,
            "nodes": len(out_nodes),
            "edges": len(out_links),
            "collapsed": collapse,
            "source": f"lichess.org/api/games/user (Penguingm1, {game_count} games)",
        },
        "nodes": out_nodes,
        "links": out_links,
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps(data, ensure_ascii=False), encoding="utf-8"
    )

    print(
        f"games={game_count} plies={total_plies} "
        f"nodes={len(out_nodes)} edges={len(out_links)}"
        + (f" (collapsed from {len(nodes)} raw positions)" if collapse else "")
    )
    return data


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build position graph (nodes=FEN, edges=moves) from PGN"
    )
    parser.add_argument("--pgn", default="graph/data/games.pgn")
    parser.add_argument("--out", default="graph/data/graph.json")
    parser.add_argument(
        "--collapse",
        action="store_true",
        help="折叠线性链：无分叉的连续局面合并为单点，标签记录首尾局面",
    )
    args = parser.parse_args()
    build(Path(args.pgn), Path(args.out), collapse=args.collapse)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
