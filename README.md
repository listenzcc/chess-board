# 2026年，用AI做一个小玩具有多简单

这篇短文记录一个国际象棋展示应用的制作过程。代码全部在对话中生成，两轮指令，1481 行源码，三张浏览器截图。下面按指令原文、实现方案、验证数据三部分展开。

## 成品形态

应用基于 Vue 3 + Vite + Three.js。棋盘和棋子都是 3D 模型，棋子有木头、石头、玻璃三种材质，右侧面板点击即可切换。棋盘固定用石头。

![初始布局与木材质](screenshots/01-wood-material.png)

玻璃材质用 `MeshPhysicalMaterial` 实现，`transmission` 设为 1、`ior` 设为 1.5。白方棋子透明，黑方棋子呈紫色烟熏效果。

![玻璃材质](screenshots/02-glass-material.png)

## 指令与落地对照

| 轮次 | 指令要点 | 落地内容 | 验证方式 |
|---|---|---|---|
| 1 | 做棋盘和棋子展示；棋子可选木头、石头、玻璃，实时更换；棋盘用石头 | 程序化生成六种棋子几何体，三套 PBR 材质，轨道控制与点击选中 | `npm run build`，浏览器截图，CDP 注入点击 |
| 2 | 连接简单数据库；选中对局后摆出对应局面；被吃棋子放对方侧、从左到右；旁边做秒表 | 本地 JSON 对局库，走法回放引擎，吃子托盘，左下角悬浮秒表 | python-chess 逐局校验，CDP 实测 |
| 3 | 整理指令与实现成 README，配截图，写成技术 blog 短文 | 本文档与三张配图 | 禁用句式 grep，图片引用检查 |

## 第一轮：3D 场景与材质

棋子没有使用外部模型文件。兵、车、象、后、王用 `LatheGeometry` 旋转成型，马用 `Shape` 加 `ExtrudeGeometry` 做侧影。每种棋子的部件先转成非索引几何体，再合并为一个 `BufferGeometry`。切换材质时替换 `mesh.material` 引用，几何体保持复用。

材质分三套：

| 材质 | 实现方式 | 关键参数 |
|---|---|---|
| 木头 | Canvas 程序化木纹 + `MeshStandardMaterial` | roughness 0.60 |
| 石头 | 噪声斑点纹理 + `MeshStandardMaterial` | roughness 0.88 |
| 玻璃 | `MeshPhysicalMaterial` | transmission 1、ior 1.5、clearcoat 1 |

棋盘为 8×8 共 64 个格子，深浅两色石材贴图配不同底色。场景用 `PMREMGenerator` 和 `RoomEnvironment` 生成环境贴图，给玻璃提供反射源。光照由环境光、带阴影的主平行光、补光和轮廓光组成。

交互层用 `OrbitControls` 处理旋转缩放，用 `Raycaster` 处理点击选中。选中的棋子下方显示橙色光环。

## 第二轮：对局重现

数据层放在 `src/data/games.json`，四局对局以 UCI 走法存储：

| 对局 | 步数 | 吃子次数 |
|---|---|---|
| 学者将杀 | 7 | 1 |
| 愚人将杀 | 4 | 0 |
| 伊文思弃兵 | 13 | 2 |
| 不朽对局 | 45 | 9 |

写数据时用 python-chess 逐步校验。Evans Gambit 初稿里的 `7.cxd4` 被判非法，原因是 `6...Ba5` 之后 c3 兵被黑象钉在 a5-e1 对角线上。换成标准续着 `7.O-O` 后通过校验。这类错误靠肉眼审查走法列表很难发现。

`gameEngine.js` 从标准初始局面出发逐条应用走法。它处理普通移动、吃子、王车易位、吃过路兵和升变，同时记录每次吃子的吃子方与被吃棋子。

![不朽对局最终局面与被吃棋子托盘](screenshots/03-immortal-game.png)

被吃棋子按指定规则摆放：白方吃掉的黑子放到远端白方托盘，黑方吃掉的白子放到近端黑方托盘，都按吃子顺序从左到右排列。棋子缩放至 0.62 倍，托盘底座沿用棋盘石材。

秒表放在左下角独立卡片，显示到百分秒，提供开始/暂停和复位。它独立于右侧面板，切换对局时始终可见。

## 验证记录

| 项目 | 结果 |
|---|---|
| `npm run build` | 通过，19 个模块，产物 615 kB（gzip 168 kB） |
| 走法数据 | 4 局全部经 python-chess 校验 |
| 浏览器实测 | 对局信息、秒表、材质切换均正常，运行时错误 0 条 |
| 界面截图 | 3 张，覆盖木材质、玻璃材质与对局重现 |

验证过程中遇到两个工程问题。Dev server 长时间运行后，`style.css` 的 HMR 产物变成空字符串，页面失去样式，重启服务器后恢复。CDP 截图偶尔捕获到样式未注入的中间状态，改用命令行 `--screenshot` 参数后稳定。

## 运行方式

```bash
cd chess-board
npm install
npm run dev
```

打开 `http://127.0.0.1:5173/`。应用支持两个 URL 参数：

- `?game=immortal-game` 直接载入指定对局，可用 id 包括 `scholar-mate`、`fools-mate`、`evans-gambit`、`immortal-game`
- `?material=glass` 直接切换材质，可选 `wood`、`stone`、`glass`

## 代码分布

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/style.css` | 473 | 界面样式 |
| `src/chess/ChessScene.js` | 326 | 场景、光照、相机、交互 |
| `src/App.vue` | 244 | 界面与状态 |
| `src/chess/pieces.js` | 137 | 六种棋子几何体 |
| `src/chess/materials.js` | 137 | 程序化纹理与材质 |
| `src/chess/gameEngine.js` | 106 | 走法回放与吃子记录 |
| `src/data/games.json` | 53 | 四局对局数据 |
| `src/main.js` | 5 | Vue 入口 |

## 小结

源码合计 1481 行，其中样式 473 行，场景代码 326 行。两轮需求从自然语言转成可运行代码，中间没有引入模型文件或棋谱解析框架：棋子几何体程序化生成，走法数据交给专业库校验，渲染交给 Three.js，界面状态由 Vue 管理。真正需要人工判断的部分集中在摆放规则、秒表交互和视觉细节。

按这次的流程，做一个同类小玩具的步骤是：描述需求、生成代码、校验数据、看截图、改细节。
