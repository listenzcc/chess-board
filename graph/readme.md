# 国际象棋局面三维力线图

这个目录实现一张三维力导向图：节点是国际象棋局面（FEN），有向边是走法关系。同一局面在不同对局中重复出现时合并成一个节点，出现次数编码为颜色与粗细。数据来自 Lichess 公开 API，渲染用 three.js 生态的 `3d-force-graph`。

## 目录结构

| 文件 | 职责 |
| --- | --- |
| `scripts/fetch_data.py` | 从 Lichess API 分页拉取 PGN，参数 `--user`、`--max`、`--out`、`--until` |
| `scripts/build_graph.py` | 解析 PGN 生成节点边 JSON，`--collapse` 开启线性链折叠 |
| `scripts/select_games.py` | 候选池筛选（贪心最大重叠 / 开局前缀聚类），当前管道未使用，保留备用 |
| `data/games_pool.pgn` | 3281 局候选池（2014–2023 年） |
| `data/games_pool_2.pgn` | 第二批拉取的 1281 局，已并入候选池 |
| `data/games.pgn` | 筛选实验留下的 100 局子集 |
| `data/graph.json` | 当前渲染用图数据，约 2.4 MB |
| `index.html` + `main.js` | 页面、图例、统计面板与渲染交互逻辑 |
| `analysis/` | 第三阶段：局面评分，含数学 blog、求解脚本与 Vue 可视化页面，详见 `analysis/README.md` |

## 操作顺序

在项目根目录（`chess-board/`）执行，Python 环境需要 `python-chess` 和 `requests`：

```bash
# 1. 拉取对局。首次取最新 2000 局
python graph/scripts/fetch_data.py --user Penguingm1 --max 2000 --out graph/data/games_pool.pgn

# 回溯更早的对局：--until 接受 ISO 日期（脚本自动转毫秒时间戳）
python graph/scripts/fetch_data.py --user Penguingm1 --max 2000 \
  --until 2017-04-23T19:23:18Z --out graph/data/games_pool_2.pgn

# 2. 合并候选池（第二批 1281 局），重建折叠图
cat graph/data/games_pool_2.pgn >> graph/data/games_pool.pgn
python graph/scripts/build_graph.py \
  --pgn graph/data/games_pool.pgn --out graph/data/graph.json --collapse

# 3. 启动 dev server，打开 http://127.0.0.1:5173/graph/
npm run dev

# 生产构建（主应用 + graph 双入口）
npm run build && npm run preview
```

`file://` 直接双击 `graph/index.html` 会报 `Failed to resolve module specifier "3d-force-graph"`。源码里的 npm 包名需要 Vite 转换，必须经 dev server 或 `npm run preview` 访问。

依赖重装或升级后如遇渲染异常，用 `npm run dev -- --force` 清理 Vite 依赖预打包缓存。

## 数据处理

### 局面归一化与合并

每个局面取 FEN 的前 4 段（棋子布局、行棋方、易位权、吃过路兵），用 sha1 前 8 位作节点 id。半回合数与回合数不计入 id。走法为有向边，重复出现累加权重。

### 线性链折叠

`--collapse` 开启后，入度 1 且出度 1 的中间局面（无分叉、无汇合）合并为一个链段节点。链尾若为终局局面（出度 0、入度 1），一并吸收。链段节点的出现次数记为 1，附加 `chain` 字段记录首尾 FEN、起止步数、合并局面数、结尾类型（终局或分叉）。

悬停链段节点时，标签按“当前状态 → 终局状态（或分叉状态）”显示首尾两个 FEN 和步数差。

### 当前数据规模

| 指标 | 数值 |
| --- | --- |
| 对局数 | 3281 局（Penguingm1 全部历史） |
| 总步数 | 208979 |
| 原始局面数 | 185632 |
| 折叠后节点数 | 8124 |
| 折叠后边数 | 9267 |
| 初始局面根 | 5 个 |

5 个根来自同一个棋手的变体开局和自定义起始局面，各有自己的初始布局。路径回溯从所有根同时做 BFS。

## 渲染与交互

- **节点颜色**：出现次数，Blues 色带（低频白 → 高频蓝），对数尺度展开。初始局面固定黑点，不参与色带归一
- **边颜色与粗细**：走法出现次数，Reds 色带（浅红 → 深红），对数尺度展开
- **节点大小**：出现次数，链段节点因计 1 次而偏小
- **相机**：orbit 控制器 + 阻尼，滚轮缩放；`maxDistance` 20000，相机远裁剪面 60000
- **路径回溯**：点击任意节点，多源 BFS 求出开局到该节点的最短路径，橙色高亮路径边、路径节点放大 3 倍，其余元素淡化，相机聚焦路径包围球；右下角面板显示路径长度、链段范围和 FEN；点击空白处取消并回到全图视野
- **布局冻结**：力模拟收敛后移除 link、charge、center 三种力，之后拖拽节点不再触发布局重算
- **控件保护**：用户一旦开始旋转或缩放，收敛时的自动 `zoomToFit` 不再执行；没有选中态时点击空白不做任何事，避免误触导致视角跳变

## 迭代记录

| 轮次 | 指令要点 | 落地内容 |
| --- | --- | --- |
| 1 | 建 graph 目录，获取 PGN，画三维力线图（节点 = 局面，边 = 走法） | Lichess API 拉 80 局，python-chess 解析，`3d-force-graph` 渲染，Vite 双入口 |
| 2 | 缩放不好用；局面一样就是一样 | orbit 控制器替换 trackball；颜色不再按步数区分，同 FEN 同节点 |
| 3 | 按出现概率着色，colormap 用 RdBu | 对数尺度映射；次数分布右偏，线性映射会把节点全压在色带一端 |
| 4 | 布局冻结、RdBu_r、点击回溯路径、放宽视野；初始局面画黑点 | 移除三种 d3 力；多源 BFS 路径回溯；相机聚焦；`maxDistance` 扩大 |
| 5 | 修复视角突然 reset | 拦截无选中态的空白点击；用户交互后跳过自动相机动画 |
| 6 | 再下对局，筛选 100 局高重复；随后改为全量展示 | 贪心 / 开局聚类筛选实验；最终回到全量池，线性链折叠成单点，合并节点计 1 次 |
| 7 | 主干用 Reds，随后明确为边用 Reds、节点用 Blues | 边按权重 Reds 着色；节点保持 Blues；图例拆成两条色带 |
| 8 | 再下载 2000 局让分簇明显 | `--until` 分页回溯，得 1281 局，合计 3281 局；重建后主干密度明显提升 |

## 排障记录

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| Lichess 对局导出接口返回 404 | 请求缺 `User-Agent`，用户端点正常，容易误判为用户不存在 | 补 UA 请求头 |
| `--until` 第一次拉取返回重复文件 | Lichess 只接受毫秒时间戳，ISO 字符串被忽略 | `--until` 自动把 ISO 日期转成毫秒；用 5 局小样本确认格式 |
| 画布空白，`intersectsFrustum is not a function` | 根目录 three 0.170 与 `3d-force-graph` 依赖的 three 0.187 形成双实例 | 根 three 升到 0.187，并用 `npm run dev -- --force` 清 Vite 预打包缓存 |
| 选中节点后相机被弹回初始位置 | `graph.refresh()` 重建全部对象并重置相机 | 高亮改为直接改写已有 three 对象的材质和缩放 |
| 路径节点缩放变了，颜色却被淡化覆盖 | force-graph 按颜色共享材质实例，同色节点共用一个 material | 初始化后逐对象克隆材质 |
| 首版折叠图渲染报 d3 `find` 错误 | 保留节点的出边仍指向已被折叠的内部节点，产生 3066 条悬空引用 | 出边发射时跳过 internal 后继；重建后悬空引用为 0 |
| CDP 探针取值全为 `undefined` | 探针把 CDP 响应读浅了一层，实际负载在 `res.result.result` | 修正探针取值路径 |

## 验证方式

- `npm run build`：主应用与 graph 双入口均通过
- 数据完整性检查：节点 id 无重复；所有边的 `source` / `target` 均能在节点表中找到
- 浏览器实测：CDP 探针读取节点数、边数、路径回溯结果；控制台错误 0 条
- 截图核验：红色主干边、蓝白节点云、黑点根、两条色带图例、统计面板
