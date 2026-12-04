"""画时间留出验证的校准图（预测十分位均值 vs 实际均值）。

数据来自 graph/analysis/data/validation.json 的 bins 字段：
  - 横轴 pred_mean：该箱内模型评分的均值
  - 纵轴 obs_mean：该箱对应的对局实际结果均值（白胜 1 / 和 0 / 黑胜 -1）
  - 点大小按样本数 n；虚线 y=x 为完美校准参考线
  - 两端箱子向 0 收缩，体现模型在极端评分上偏自信

用法：
  python graph/analysis/draw_calibration-draw-for-blog.py
输出：
  graph/analysis/figures/calibration.png
"""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "graph" / "analysis" / "data" / "validation.json"
OUT = ROOT / "graph" / "analysis" / "figures" / "calibration.png"
OUT.parent.mkdir(parents=True, exist_ok=True)


def main():
    v = json.loads(DATA.read_text(encoding="utf-8"))
    bins = v["bins"]
    pred = np.array([b["pred_mean"] for b in bins])
    obs = np.array([b["obs_mean"] for b in bins])
    n = np.array([b["n"] for b in bins])
    labels = [b["bin"] for b in bins]

    plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False
    fig, ax = plt.subplots(figsize=(8.4, 7.6), dpi=160)
    fig.patch.set_facecolor("#efede7")
    ax.set_facecolor("#efede7")

    # 完美校准参考线
    ax.plot([-1, 1], [-1, 1], color="#8a8377", linewidth=1.1, linestyle="--",
            alpha=0.8, zorder=1, label="完美校准 (y = x)")

    # 主散点：中间段贴近对角线用蓝，两端收缩段用红
    colors = []
    for b in bins:
        lo = float(b["bin"][1:].split(",")[0])
        hi = float(b["bin"].split(",")[1].rstrip(")"))
        is_tail = lo <= -0.6 or hi >= 0.6
        colors.append("#cb181d" if is_tail else "#2171b5")
    sizes = 45 + np.sqrt(n) * 8
    ax.scatter(pred, obs, s=sizes, c=colors, edgecolors="white", linewidths=0.9,
               zorder=3, label="十分位分箱（点大小 ∝ 样本数）")

    # 连线展示单调趋势
    order = np.argsort(pred)
    ax.plot(pred[order], obs[order], color="#6f6a60", linewidth=0.8, alpha=0.5, zorder=2)

    # 标注每箱的区间标签（用序号避免拥挤，图例表格给出映射）
    for i, (x, y) in enumerate(zip(pred, obs)):
        ax.annotate(f"{i+1}", (x, y), textcoords="offset points",
                    xytext=(0, 10), ha="center", fontsize=8, color="#2f2c27", zorder=4)

    # 两端收缩的箭头注释
    ax.annotate(
        "极端评分偏自信\n实际结果向 0 收缩",
        xy=(pred[-1], obs[-1]), xytext=(0.25, -0.42),
        fontsize=10, color="#cb181d",
        arrowprops=dict(arrowstyle="->", color="#cb181d", lw=1.1),
        zorder=5,
        bbox=dict(boxstyle="round,pad=0.4", fc="#f7f2ea", ec="#cb181d", lw=0.8, alpha=0.95),
    )
    ax.annotate(
        "负向极值同样收缩",
        xy=(pred[0], obs[0]), xytext=(-0.72, 0.35),
        fontsize=9.5, color="#cb181d",
        arrowprops=dict(arrowstyle="->", color="#cb181d", lw=1.0),
        zorder=5,
    )

    # 右侧分箱表：序号 / 区间 / n
    table_lines = ["bin  score range      n", "-" * 22]
    for i, b in enumerate(bins):
        table_lines.append(f"{i+1:2d}  {b['bin']:13s}  {b['n']:4d}")
    ax.text(1.02, 0.98, "\n".join(table_lines), transform=ax.transAxes,
            fontsize=8, va="top", ha="left", family="monospace", color="#2f2c27",
            bbox=dict(boxstyle="round,pad=0.5", fc="#efede7", ec="#b9b0a0", lw=0.8))

    ax.set_xlim(-1.08, 1.08)
    ax.set_ylim(-1.08, 1.08)
    ax.set_xticks([-1, -0.5, 0, 0.5, 1])
    ax.set_yticks([-1, -0.5, 0, 0.5, 1])
    ax.set_xlabel("预测评分均值（模型 $V(s)$）", fontsize=11, color="#2f2c27")
    ax.set_ylabel("实际结果均值（白胜 1 / 和 0 / 黑胜 -1）", fontsize=11, color="#2f2c27")
    ax.tick_params(colors="#2f2c27", labelsize=9)
    for spine in ax.spines.values():
        spine.set_color("#b9b0a0")
    ax.set_aspect("equal")

    ax.set_title(
        "时间留出验证 · 校准图\n"
        f"3917 个观测点 · 模型 MSE {v['model_mse']:.4f} vs 先验基线 {v['baseline_mse']:.4f}（↓{v['mse_reduction']*100:.2f}%）",
        fontsize=12.5, color="#2f2c27", pad=12,
    )
    leg = ax.legend(loc="lower right", fontsize=8.5, framealpha=0.9)
    for t in leg.get_texts():
        t.set_color("#2f2c27")

    fig.tight_layout()
    fig.savefig(OUT, facecolor=fig.get_facecolor(), bbox_inches="tight")
    print(f"saved -> {OUT}")


if __name__ == "__main__":
    main()
