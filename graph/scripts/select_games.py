"""从 PGN 候选池中筛选对局，使局面重复率最大化。

两种策略：

- cluster（默认）：按前 N 步的签名聚类，取最大簇中最短的 count 局。
  同一开局分支的对局前半段大量重合，开局树干节点出现次数接近 count，
  色带效果最明显。
- greedy：贪心最大重叠，每步选与已选覆盖面重叠最多的一局。
"""

import argparse
import sys
from pathlib import Path

import chess
import chess.pgn


def node_key(board: chess.Board) -> str:
    parts = board.fen().split()
    return " ".join(parts[:4])


def game_positions(game: chess.pgn.Game) -> list[str]:
    board = game.board()
    positions = [node_key(board)]
    for move in game.mainline_moves():
        board.push(move)
        positions.append(node_key(board))
    return positions


def _greedy_from_pool(games: list[list[str]], candidate_idx: list[int], count: int) -> list[int]:
    """在候选子集内贪心最大重叠选局。"""
    if len(candidate_idx) <= count:
        return sorted(candidate_idx)
    remaining = list(candidate_idx)
    first = max(remaining, key=lambda i: len(games[i]))
    chosen = [first]
    remaining.remove(first)
    covered: set[str] = set(games[first])
    while len(chosen) < count and remaining:
        best_i = max(remaining, key=lambda i: (len(set(games[i]) & covered), len(games[i])))
        chosen.append(best_i)
        remaining.remove(best_i)
        covered |= set(games[best_i])
    return sorted(chosen)


def select_cluster(games: list[list[str]], count: int, prefix_plies: int) -> list[int]:
    # 签名 = 第 prefix_plies 步的局面（超出对局长度时取最后一手）
    clusters: dict[str, list[int]] = {}
    for i, positions in enumerate(games):
        sig = positions[min(prefix_plies, len(positions) - 1)]
        clusters.setdefault(sig, []).append(i)

    biggest = max(clusters.values(), key=len)
    print(f"clusters: {len(clusters)}, biggest has {len(biggest)} games "
          f"(prefix = {prefix_plies} plies)")

    # 簇内再用贪心最大化重复，而非简单取最短
    chosen = _greedy_from_pool(games, biggest, count)
    return sorted(chosen)


def select_greedy(games: list[list[str]], count: int) -> list[int]:
    selected_idx: list[int] = []
    remaining = list(range(len(games)))
    first = max(remaining, key=lambda i: len(games[i]))
    selected_idx.append(first)
    remaining.remove(first)
    covered: set[str] = set(games[first])

    while len(selected_idx) < count and remaining:
        best_i = max(remaining, key=lambda i: (len(set(games[i]) & covered), len(games[i])))
        selected_idx.append(best_i)
        remaining.remove(best_i)
        covered |= set(games[best_i])
    return sorted(selected_idx)


def select(pool_path: Path, out_path: Path, count: int, strategy: str, prefix_plies: int) -> None:
    games: list[list[str]] = []
    with pool_path.open(encoding="utf-8") as handle:
        while True:
            game = chess.pgn.read_game(handle)
            if game is None:
                break
            games.append(game_positions(game))
    print(f"pool: {len(games)} games, "
          f"{sum(len(p) for p in games)} position instances, "
          f"{len(set().union(*[set(p) for p in games]))} unique positions")

    if strategy == "cluster":
        chosen = select_cluster(games, count, prefix_plies)
    else:
        chosen = select_greedy(games, count)

    total_positions = sum(len(games[i]) for i in chosen)
    unique_positions = len(set().union(*[set(games[i]) for i in chosen]))
    print(f"selected {len(chosen)} games: {total_positions} position instances "
          f"-> {unique_positions} unique (duplication "
          f"{total_positions / unique_positions:.2f}x)")

    # 按 PGN 文件中的原始顺序写出
    chosen_set = set(chosen)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    with pool_path.open(encoding="utf-8") as handle, out_path.open("w", encoding="utf-8") as out:
        game_no = -1
        while True:
            game = chess.pgn.read_game(handle)
            if game is None:
                break
            game_no += 1
            if game_no in chosen_set:
                print(game, file=out, end="\n\n")
                written += 1
    print(f"written {written} games -> {out_path}")

    # 每个节点的最大出现次数（用于确认色带会出效果）
    from collections import Counter
    node_counter: Counter[str] = Counter()
    for i in chosen:
        node_counter.update(games[i])
    top = node_counter.most_common(6)
    print("top node counts:", top)


def main() -> int:
    parser = argparse.ArgumentParser(description="Select games with maximum position overlap")
    parser.add_argument("--pool", default="graph/data/games_pool.pgn")
    parser.add_argument("--out", default="graph/data/games.pgn")
    parser.add_argument("--count", type=int, default=100)
    parser.add_argument("--strategy", choices=["cluster", "greedy"], default="cluster")
    parser.add_argument("--prefix-plies", type=int, default=16)
    args = parser.parse_args()
    select(Path(args.pool), Path(args.out), args.count, args.strategy, args.prefix_plies)
    return 0


if __name__ == "__main__":
    sys.exit(main())
