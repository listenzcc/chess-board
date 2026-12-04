"""时间留出验证：前 80% 对局建模，后 20% 对局检验评分。

对测试集中每个出现次数 >= MIN_TRAIN_VISITS 的局面：
    pred = pw(s) - pb(s)（模型给白方的评分）
    y    = 该局实际结果（白胜 +1，和 0，黑胜 -1）
比较模型与先验基线的均方误差，并按预测分箱检查校准。
"""

import argparse
import json
from pathlib import Path

import chess.pgn

from score_graph import RESULT_CODE, collect_games, position_key, solve

MIN_TRAIN_VISITS = 5


def read_games(path: Path):
    games = []
    with path.open(encoding="utf-8") as handle:
        while True:
            game = chess.pgn.read_game(handle)
            if game is None:
                break
            if game.headers.get("Result") in RESULT_CODE:
                games.append(game)
    return games


def evaluate(pgn_path: Path, out_path: Path, train_ratio: float) -> dict:
    games = read_games(pgn_path)
    cut = int(len(games) * train_ratio)
    train, test = games[:cut], games[cut:]

    nodes, edges, _uci, terminal, prior, _n, _p = collect_games(train)
    pw, _pd, pb, _ev, _censored, method, iterations, residual = solve(
        nodes, edges, terminal, prior
    )
    prior_score = (prior["W"] - prior["B"]) / sum(prior.values())

    records = []
    for game in test:
        y = {"W": 1.0, "D": 0.0, "B": -1.0}[RESULT_CODE[game.headers["Result"]]]
        board = game.board()
        seen = {position_key(board)}
        for move in game.mainline_moves():
            board.push(move)
            seen.add(position_key(board))
        for key in seen:
            if nodes.get(key, {}).get("visits", 0) >= MIN_TRAIN_VISITS:
                records.append((pw[key] - pb[key], y))

    def mse(pred_fn) -> float:
        return sum((pred_fn(p) - y) ** 2 for p, y in records) / len(records)

    model_mse = mse(lambda p: p)
    baseline_mse = mse(lambda _p: prior_score)

    # 按预测十分位分箱，检查校准（预测均值 vs 实际均值）
    bins = []
    for i in range(10):
        lo, hi = -1.0 + i * 0.2, -1.0 + (i + 1) * 0.2
        chunk = [y for p, y in records if lo <= p < hi]
        if chunk:
            bins.append(
                {
                    "bin": f"[{lo:.1f}, {hi:.1f})",
                    "n": len(chunk),
                    "pred_mean": round(
                        sum(p for p, y in records if lo <= p < hi) / len(chunk), 3
                    ),
                    "obs_mean": round(sum(chunk) / len(chunk), 3),
                }
            )

    result = {
        "train_games": len(train),
        "test_games": len(test),
        "min_train_visits": MIN_TRAIN_VISITS,
        "scored_positions": len(records),
        "prior_score": round(prior_score, 4),
        "model_mse": round(model_mse, 4),
        "baseline_mse": round(baseline_mse, 4),
        "mse_reduction": round(1 - model_mse / baseline_mse, 4),
        "solve_method": method,
        "iterations": iterations,
        "residual": residual,
        "bins": bins,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="Hold-out validation for position scores")
    parser.add_argument("--pgn", default="graph/data/games_pool.pgn")
    parser.add_argument("--out", default="graph/analysis/data/validation.json")
    parser.add_argument("--train-ratio", type=float, default=0.8)
    args = parser.parse_args()
    evaluate(Path(args.pgn), Path(args.out), args.train_ratio)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
