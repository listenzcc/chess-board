"""把 graph/data/graph.json 的局面关系图渲染成一张适合放进 blog 的静态图。

配色沿用 graph 页面：
  - 节点 Blues：低频浅、高频深，对数尺度；初始局面画黑点
  - 边 Reds：低频浅红、高频深红，对数尺度
  - 高亮一条从初始局面出发的最长发展路径（可选）

用法：
  python graph/analysis/draw_graph_for_blog.py
输出：
  graph/analysis/figures/position_graph.png
"""
import json
import math
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "graph" / "data" / "graph.json"
OUT = ROOT / "graph" / "analysis" / "figures" / "position_graph.png"
OUT.parent.mkdir(parents=True, exist_ok=True)

# 与 graph/main.js 完全一致的色带（RGB 0-255）
BLUES = [
    [247, 251, 255], [222, 235, 247], [198, 219, 239], [158, 202, 225],
    [107, 174, 214], [66, 146, 198], [33, 113, 181], [8, 81, 156], [8, 48, 107],
]
REDS = [
    [255, 245, 240], [254, 224, 210], [252, 187, 161], [252, 146, 114],
    [251, 106, 74], [239, 59, 44], [203, 24, 29], [165, 15, 21], [103, 0, 13],
]


def ramp(palette, t):
    """t in [0,1] -> rgb float in [0,1], 与 main.js 的 ramp 一致。"""
    t = max(0.0, min(1.0, t)) * (len(palette) - 1)
    i = min(int(t), len(palette) - 2)
    f = t - i
    c = (np.array(palette[i]) + (np.array(palette[i + 1]) - np.array(palette[i])) * f) / 255.0
    return c


def main():
    data = json.loads(DATA.read_text(encoding="utf-8"))
    nodes = data["nodes"]
    links = data["links"]
    print(f"nodes={len(nodes)} links={len(links)}")

    id2node = {n["id"]: n for n in nodes}
    idx = {n["id"]: i for i, n in enumerate(nodes)}

    # 归一化 FEN：局势只看前 4 段。用 id 当布局键即可。
    counts = np.array([n["count"] for n in nodes], dtype=float)
    max_count = counts.max()
    t_count = np.log1p(counts) / np.log1p(max_count)

    # 根节点（无入边）= 初始局面
    incoming = {n["id"]: 0 for n in nodes}
    for l in links:
        incoming[l["target"]] += 1
    root_ids = [nid for nid, deg in incoming.items() if deg == 0]
    # 主根：出现次数最多的初始局面
    main_root = max(root_ids, key=lambda nid: id2node[nid]["count"])
    print(f"roots={len(root_ids)} main_root={main_root} count={id2node[main_root]['count']}")

    # ---- 布局：Fruchterman-Reingold 力导向 ----
    # 局面图是一张有向图（开局树 + 少量换位汇合），力导向让相连节点自然聚拢，
    # 主干路径连贯可读，这也是 3d-force-graph 页面的观感。
    import networkx as nx

    children = {nid: [] for nid in idx}
    G = nx.Graph()
    G.add_nodes_from(idx.keys())
    for l in links:
        children[l["source"]].append(l["target"])
        G.add_edge(l["source"], l["target"], weight=math.log1p(l["weight"]))
    print("layout: spring_layout ...", flush=True)
    pos = nx.spring_layout(
        G, k=0.12, iterations=40, weight="weight", seed=42,
    )
    print("layout done", flush=True)

    # ---- 画布 ----
    plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False
    fig, ax = plt.subplots(figsize=(13, 11), dpi=160)
    fig.patch.set_facecolor("#efede7")
    ax.set_facecolor("#efede7")

    # 边：按权重 Reds，对数尺度
    segs = []
    seg_colors = []
    max_w = max(l["weight"] for l in links)
    for l in links:
        s, t = l["source"], l["target"]
        segs.append([pos[s], pos[t]])
        seg_colors.append(ramp(REDS, math.log1p(l["weight"]) / math.log1p(max_w)))
    lc = LineCollection(segs, colors=np.array(seg_colors), linewidths=0.45, alpha=0.42, zorder=1)
    ax.add_collection(lc)

    # 节点：按出现次数 Blues，对数尺度；初始局面黑点
    node_colors = []
    node_sizes = []
    for n in nodes:
        nid = n["id"]
        if nid in root_ids:
            node_colors.append(np.array([26 / 255, 23 / 255, 18 / 255]))
            node_sizes.append(26)
        else:
            t = math.log1p(n["count"]) / math.log1p(max_count)
            node_colors.append(ramp(BLUES, t))
            node_sizes.append(2.2 + math.log2(1 + n["count"]) * 2.6)
    xy = np.array([pos[n["id"]] for n in nodes])
    ax.scatter(
        xy[:, 0], xy[:, 1],
        c=np.array(node_colors), s=np.array(node_sizes),
        edgecolors="none", alpha=0.92, zorder=2,
    )

    # 高亮一条从主根出发的最深路径（一条典型开局的主干）
    best_weight = {}
    for l in links:
        k = (l["source"], l["target"])
        if k not in best_weight or l["weight"] > best_weight[k]:
            best_weight[k] = l["weight"]
    path = []
    cur = main_root
    seen = set()
    while cur not in seen:
        seen.add(cur)
        path.append(cur)
        nxt = children.get(cur, [])
        if not nxt:
            break
        # 沿权重最大的后继走
        cur = max(nxt, key=lambda c: best_weight.get((cur, c), 0))
    if len(path) > 1:
        px, py = zip(*(pos[nid] for nid in path))
        ax.plot(px, py, color="#c2410c", linewidth=2.0, alpha=0.95, zorder=3)
        ax.scatter(px, py, s=20, color="#c2410c", edgecolors="white", linewidths=0.5, zorder=4)
        # 路径起点保持黑点，避免被橙色覆盖
        ax.scatter([pos[main_root][0]], [pos[main_root][1]], s=42,
                   color="#1a1712", edgecolors="white", linewidths=1.0, zorder=5)

    # 装饰
    rx, ry = pos[main_root]
    ax.annotate(
        "初始局面\n(FEN 前 4 段归一化)",
        xy=(rx, ry), xytext=(rx + 0.10, ry + 0.16),
        fontsize=11, color="#1a1712",
        arrowprops=dict(arrowstyle="->", color="#1a1712", lw=1.2),
        zorder=5,
    )
    ax.set_aspect("equal")
    pad = 0.08
    ax.set_xlim(xy[:, 0].min() - pad, xy[:, 0].max() + pad)
    ax.set_ylim(xy[:, 1].min() - pad, xy[:, 1].max() + pad)
    ax.axis("off")
    ax.set_title(
        f"局面关系图 · {len(nodes)} 个局面节点 / {len(links)} 条走法边\n"
        f"节点 Blues（出现次数，对数尺度） · 边 Reds（走法频次） · 橙线为主干发展路径",
        fontsize=13, color="#2f2c27", pad=16,
    )

    # 图例色条
    sm_blues = plt.cm.ScalarMappable(cmap=plt.cm.Blues, norm=plt.Normalize(0, 1))
    sm_blues.set_array([0, 1])
    cb1 = fig.colorbar(sm_blues, ax=ax, fraction=0.032, pad=0.02, location="right")
    cb1.set_label("节点出现次数 (log)", color="#2f2c27", fontsize=10)
    cb1.ax.tick_params(colors="#2f2c27", labelsize=8)

    sm_reds = plt.cm.ScalarMappable(cmap=plt.cm.Reds, norm=plt.Normalize(0, 1))
    sm_reds.set_array([0, 1])
    cb2 = fig.colorbar(sm_reds, ax=ax, fraction=0.032, pad=0.06, location="right")
    cb2.set_label("边走法频次 (log)", color="#2f2c27", fontsize=10)
    cb2.ax.tick_params(colors="#2f2c27", labelsize=8)

    fig.tight_layout()
    fig.savefig(OUT, facecolor=fig.get_facecolor(), bbox_inches="tight")
    print(f"saved -> {OUT}")


if __name__ == "__main__":
    main()
