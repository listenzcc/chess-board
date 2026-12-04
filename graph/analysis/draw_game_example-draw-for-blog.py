"""画第 27 局（BughouseKnight vs penguingm1, 2020-12-29, 0-1）的评分演化曲线。

数据来源：graph/analysis/data/scores.json（visits >= 2 的局面才入库）。
沿途查每个局面的 V(s)，未入库的中局局面留白并标注，体现模型的覆盖边界。

用法：
  python graph/analysis/draw_game_example-draw-for-blog.py
输出：
  graph/analysis/figures/game27_score_evolution.png
"""
import json
from pathlib import Path

import chess.pgn
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SCORES = ROOT / "graph" / "analysis" / "data" / "scores.json"
PGN = ROOT / "graph" / "data" / "games.pgn"
OUT = ROOT / "graph" / "analysis" / "figures" / "game27_score_evolution.png"
OUT.parent.mkdir(parents=True, exist_ok=True)

TARGET_GAME = 27  # games.pgn 中第 27 局


def load_scores():
    d = json.loads(SCORES.read_text(encoding="utf-8"))
    keys = d["node_keys"]
    table = {}
    for row in d["nodes"]:
        r = dict(zip(keys, row))
        fen = " ".join(r["fen"].split()[:4])
        table[fen] = r
    return table


def main():
    table = load_scores()
    pgn = open(PGN, encoding="utf-8")
    game = None
    for i in range(TARGET_GAME):
        game = chess.pgn.read_game(pgn)
    assert game is not None, f"PGN 里没有第 {TARGET_GAME} 局"

    # 逐步走，记录 (ply, san, 覆盖信息)
    steps = [(0, ".", game.board().copy())]
    board = game.board()
    for mv in game.mainline_moves():
        san = board.san(mv)
        board.push(mv)
        steps.append((len(steps), san, board.copy()))

    plies, sans, covered = [], [], []
    for ply, san, b in steps:
        r = table.get(" ".join(b.fen().split()[:4]))
        plies.append(ply)
        sans.append(san)
        covered.append(r)  # None 表示未入库

    xs = np.array(plies, dtype=float)
    ys = np.array([r["score"] if r else np.nan for r in covered])
    vis = np.array([r["visits"] if r else 0 for r in covered])
    has = ~np.isnan(ys)

    plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False
    fig, ax = plt.subplots(figsize=(12, 6.2), dpi=160)
    fig.patch.set_facecolor("#efede7")
    ax.set_facecolor("#efede7")

    # 覆盖 / 未覆盖的 ply 区间背景
    gap_start = None
    for i, ok in enumerate(has):
        if not ok and gap_start is None:
            gap_start = xs[i]
        if ok and gap_start is not None:
            ax.axvspan(gap_start - 0.5, xs[i] - 0.5, color="#d9d2c4", alpha=0.45, zorder=0)
            gap_start = None
    if gap_start is not None:
        ax.axvspan(gap_start - 0.5, xs[-1] + 0.5, color="#d9d2c4", alpha=0.45, zorder=0)

    # 已覆盖点连线（只在相邻步数之间连，跨缺口断开）+ 散点（大小按访问次数对数）
    seg_x, seg_y = [], []
    for i in range(len(plies)):
        if not has[i]:
            continue
        if seg_x and xs[i] - seg_x[-1] > 1:
            ax.plot(seg_x, seg_y, color="#08306b", linewidth=1.4, alpha=0.6, zorder=2)
            seg_x, seg_y = [], []
        seg_x.append(xs[i])
        seg_y.append(ys[i])
    if seg_x:
        ax.plot(seg_x, seg_y, color="#08306b", linewidth=1.4, alpha=0.6, zorder=2)
    sizes = 26 + np.log2(1 + vis[has]) * 26
    ax.scatter(xs[has], ys[has], s=sizes, color="#2171b5", edgecolors="#08306b",
               linewidths=0.5, zorder=3, label="局面在评分图中（visits ≥ 2）")

    # 终局点单独标红
    term_i = len(plies) - 1
    ax.scatter([xs[term_i]], [ys[term_i]], s=110, color="#cb181d", edgecolors="white",
               linewidths=1.0, zorder=4, label="终局局面（边界条件）")

    # 关键注释
    def annotate(ply_i, text, dy, dx=0.4):
        ax.annotate(
            text,
            xy=(xs[ply_i], ys[ply_i]), xytext=(xs[ply_i] + dx, ys[ply_i] + dy),
            fontsize=10, color="#2f2c27",
            arrowprops=dict(arrowstyle="->", color="#2f2c27", lw=1.0),
            zorder=5,
        )

    annotate(1, "1.e4  +0.109\n（1027 次观测）", 0.13)
    annotate(2, "1...e6  -0.146\n法国防御分支", 0.10)
    annotate(9, "9.Ng3  -0.452\n（16 次观测）", -0.12)
    annotate(term_i, "44...Rxg3  -1.000\n白方认输，回报直接落定", -0.04, dx=-11.5)

    # 未覆盖区间说明
    gap_lo = 21
    ax.text(gap_lo, 0.30,
            "中局局面未入库\n（访问数 < 2，导出被过滤）",
            fontsize=10, color="#5c564a", ha="center",
            bbox=dict(boxstyle="round,pad=0.4", fc="#efede7", ec="#b9b0a0", lw=0.8))

    ax.axhline(0, color="#8a8377", linewidth=0.8, linestyle="--", alpha=0.7)
    ax.set_xticks(xs[::4])
    ax.set_xticklabels([f"{p}.{sans[p]}" for p in range(0, len(plies), 4)],
                       fontsize=8, color="#2f2c27", rotation=45)
    ax.set_xlim(-0.8, 45.5)
    ax.set_ylim(-1.15, 0.42)
    ax.set_xlabel("步数（白方视角评分 $V(s)=p_W-p_B$）", fontsize=11, color="#2f2c27")
    ax.set_ylabel("局面评分 $V(s)$", fontsize=11, color="#2f2c27")
    ax.tick_params(colors="#2f2c27", labelsize=9)
    for spine in ax.spines.values():
        spine.set_color("#b9b0a0")

    ax.set_title(
        "对局 27：BughouseKnight vs penguingm1，2020-12-29，0-1，法国防御\n"
        "评分随局面演化：开局先验漂移 → 中局低支持度缺口 → 终局边界回报",
        fontsize=12.5, color="#2f2c27", pad=12,
    )
    leg = ax.legend(loc="lower left", fontsize=9, framealpha=0.9)
    for t in leg.get_texts():
        t.set_color("#2f2c27")

    fig.tight_layout()
    fig.savefig(OUT, facecolor=fig.get_facecolor(), bbox_inches="tight")
    print(f"saved -> {OUT}")


if __name__ == "__main__":
    main()
