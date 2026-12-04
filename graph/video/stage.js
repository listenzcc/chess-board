const canvas = document.getElementById('stage')
const ctx = canvas.getContext('2d')
const W = 1280, H = 720
const C = {
  bg: '#efede7', paper: '#f8f6f0', ink: '#2f2c27', muted: '#7d776c',
  line: '#dcd6ca', blue: '#2166ac', blue2: '#6baed6', red: '#c2410c',
  orange: '#d97706', green: '#2f7d5b', white: '#ffffff', softBlue: '#e8f1f8',
  softRed: '#f9e8df', softGreen: '#e7f1eb'
}
let tl = null, images = {}
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const ease = v => 1 - Math.pow(1 - clamp(v), 3)
const lerp = (a, b, t) => a + (b - a) * t

function rr(x, y, w, h, r = 18, fill = C.paper, stroke = null, lw = 1) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r)
  if (fill) { ctx.fillStyle = fill; ctx.fill() }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke() }
}
function text(str, x, y, size = 24, color = C.ink, weight = 400, align = 'left') {
  ctx.fillStyle = color; ctx.font = `${weight} ${size}px "Microsoft YaHei", "PingFang SC", sans-serif`
  ctx.textAlign = align; ctx.textBaseline = 'alphabetic'; ctx.fillText(str, x, y)
}
function wrap(str, x, y, maxW, size = 22, color = C.ink, weight = 400, lh = 1.55) {
  ctx.font = `${weight} ${size}px "Microsoft YaHei", "PingFang SC", sans-serif`
  ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
  let line = '', yy = y
  for (const ch of str) {
    if (ch === '\n') { ctx.fillText(line, x, yy); line = ''; yy += size * lh; continue }
    if (ctx.measureText(line + ch).width > maxW && line) { ctx.fillText(line, x, yy); line = ch; yy += size * lh }
    else line += ch
  }
  if (line) ctx.fillText(line, x, yy)
  return yy
}
function dot(x, y, r, color, alpha = 1) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); ctx.restore()
}
function line(x1, y1, x2, y2, color = C.line, width = 2, alpha = 1) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore()
}
function arrow(x1, y1, x2, y2, color = C.red, width = 3) {
  line(x1, y1, x2, y2, color, width)
  const a = Math.atan2(y2 - y1, x2 - x1)
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x2, y2)
  ctx.lineTo(x2 - 12 * Math.cos(a - .45), y2 - 12 * Math.sin(a - .45))
  ctx.lineTo(x2 - 12 * Math.cos(a + .45), y2 - 12 * Math.sin(a + .45)); ctx.closePath(); ctx.fill()
}
function tag(label, x, y, color = C.blue, bg = C.softBlue) {
  ctx.font = '600 15px "Microsoft YaHei", sans-serif'; const w = ctx.measureText(label).width + 26
  rr(x, y, w, 30, 15, bg); text(label, x + 13, y + 21, 15, color, 600); return w
}
function base(t, seg) {
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H)
  ctx.save(); ctx.globalAlpha = .24; ctx.fillStyle = '#cfc9bd'
  for (let x = 30; x < W; x += 34) for (let y = 96; y < H - 54; y += 34) { ctx.beginPath(); ctx.arc(x, y, 1, 0, Math.PI * 2); ctx.fill() }
  ctx.restore()
  text(seg.chapter, 64, 52, 15, C.muted, 600)
  text('根据 graph/readme.md 生成', W - 64, 52, 14, C.muted, 400, 'right')
  line(64, 70, W - 64, 70, C.line, 1)
  const p = clamp(t / tl.total)
  ctx.fillStyle = C.line; ctx.fillRect(64, H - 26, W - 128, 3)
  ctx.fillStyle = C.red; ctx.fillRect(64, H - 26, (W - 128) * p, 3)
}
function heading(seg, sub = '') {
  text(seg.title, 64, 140, 36, C.ink, 700)
  if (sub) text(sub, 66, 178, 17, C.muted, 400)
}
function footer(seg) { text(seg.title, 64, H - 52, 16, C.muted, 500) }
function reveal(p, delay = 0, dur = .18) { return ease((p - delay) / dur) }

function networkDots(t, x, y, w, h, n = 80, alpha = .8) {
  const pts = []
  for (let i = 0; i < n; i++) {
    const a = i * 2.399963 + t * .04
    const rad = Math.sqrt((i + .5) / n)
    pts.push({ x: x + w / 2 + Math.cos(a) * rad * w * .46, y: y + h / 2 + Math.sin(a) * rad * h * .42, r: 2 + (i % 5) })
  }
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)
    if (d < 90) line(pts[i].x, pts[i].y, pts[j].x, pts[j].y, i % 7 === 0 ? C.red : C.blue2, .7, alpha * (1 - d / 100))
  }
  pts.forEach((p, i) => dot(p.x, p.y, p.r, i % 9 === 0 ? C.red : i % 13 === 0 ? C.ink : C.blue, alpha))
}

function drawIntro(t, seg, p) {
  networkDots(t, 690, 100, 520, 520, 95, .85 * reveal(p, .02))
  tag('FEN NODES / MOVE EDGES', 66, 112, C.red, C.softRed)
  wrap(seg.title, 64, 212, 610, 48, C.ink, 700, 1.28)
  wrap('节点是局面，边是走法。\n把大量历史棋谱，压成一张可探索的三维网络。', 66, 366, 560, 23, C.muted, 400, 1.7)
  const stats = [['3281', '对局'], ['8124', '局面节点'], ['9267', '走法边']]
  stats.forEach((s, i) => {
    const a = reveal(p, .35 + i * .08)
    ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - a) * 18)
    text(s[0], 66 + i * 180, 526, 36, i === 0 ? C.red : C.blue, 700)
    text(s[1], 66 + i * 180, 557, 15, C.muted, 500); ctx.restore()
  })
}

function drawDownload(t, seg, p) {
  heading(seg, 'Lichess Public API → PGN → Position Graph')
  const cards = [
    { x: 70, title: 'Lichess API', sub: ' Penguingm1 历史对局', color: C.ink },
    { x: 470, title: 'PGN 棋谱', sub: '流式下载 · 关闭时钟与评估', color: C.blue },
    { x: 870, title: '候选池', sub: '首批 + 日期回溯', color: C.red }
  ]
  cards.forEach((c, i) => {
    const a = reveal(p, i * .13); ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - a) * 24)
    rr(c.x, 236, 340, 176, 22, C.paper, C.line)
    dot(c.x + 38, 278, 9, c.color); text(c.title, c.x + 60, 287, 24, C.ink, 700)
    text(c.sub, c.x + 28, 335, 16, C.muted, 400)
    if (i === 0) text('api/games/user', c.x + 28, 378, 18, C.blue, 600)
    if (i === 1) text('[Event ...]', c.x + 28, 378, 18, C.blue, 600)
    if (i === 2) text('2000 + 1281', c.x + 28, 378, 26, C.red, 700)
    ctx.restore()
    if (i < 2) arrow(c.x + 348, 324, c.x + 388, 324, C.muted, 2)
  })
  const n = Math.round(3281 * ease(p / .7))
  text(n.toLocaleString(), 640, 522, 70, C.red, 700, 'center')
  text('局完整棋谱进入建图管道', 640, 562, 19, C.muted, 500, 'center')
}

function drawRelation(t, seg, p) {
  heading(seg, '相同起点与终点，合并为同一条有向边')
  const pts = [{x:190,y:330},{x:500,y:230},{x:500,y:460},{x:850,y:300},{x:1080,y:430}]
  const edges = [[0,1],[0,2],[1,3],[2,3],[3,4],[1,4]]
  edges.forEach((e, i) => {
    const a = reveal(p, .05 + i * .05); ctx.save(); ctx.globalAlpha = a
    arrow(pts[e[0]].x, pts[e[0]].y, pts[e[1]].x, pts[e[1]].y, i === 2 ? C.red : C.blue2, i === 2 ? 5 : 2)
    ctx.restore()
  })
  pts.forEach((q, i) => {
    const a = reveal(p, i * .06); ctx.save(); ctx.globalAlpha = a
    dot(q.x, q.y, i === 0 ? 16 : 12, i === 0 ? C.ink : C.blue)
    text(i === 0 ? '初始局面' : `局面 ${i}`, q.x, q.y + 42, 15, C.muted, 500, 'center'); ctx.restore()
  })
  const moveT = (p * 3) % 1
  const a = pts[1], b = pts[3]
  dot(lerp(a.x, b.x, moveT), lerp(a.y, b.y, moveT), 7, C.orange)
  rr(790, 92, 420, 92, 18, C.paper, C.line)
  text('一步棋 = 一次状态转移', 820, 130, 23, C.ink, 700)
  text('edge = (source FEN, target FEN)', 820, 161, 16, C.muted, 400)
}

function drawForce(t, seg, p) {
  heading(seg, 'd3-force · charge + link + center')
  const box = { x: 70, y: 210, w: 760, h: 390 }
  rr(box.x, box.y, box.w, box.h, 24, C.paper, C.line)
  const pts = []
  for (let i = 0; i < 34; i++) {
    const a = i * 2.399963, r = Math.sqrt((i + 1) / 34)
    const tx = box.x + box.w / 2 + Math.cos(a) * r * 300
    const ty = box.y + box.h / 2 + Math.sin(a) * r * 140
    const sx = box.x + 60 + ((i * 137) % 640), sy = box.y + 40 + ((i * 83) % 300)
    const k = ease(clamp((p - .04 * (i % 5)) / .55))
    pts.push({ x: lerp(sx, tx, k), y: lerp(sy, ty, k) })
  }
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)
    if (d < 105) line(pts[i].x, pts[i].y, pts[j].x, pts[j].y, (i + j) % 8 === 0 ? C.red : C.blue2, 1, (1 - d / 110) * .7)
  }
  pts.forEach((q, i) => dot(q.x, q.y, 3 + (i % 4), i % 9 === 0 ? C.red : C.blue))
  const items = [['电荷斥力', '把拥挤节点推开', C.blue], ['弹簧引力', '把相连节点拉近', C.red], ['居中力', '让整体围绕中心', C.green]]
  items.forEach((it, i) => {
    const a = reveal(p, .18 + i * .12); ctx.save(); ctx.globalAlpha = a; ctx.translate((1 - a) * 20, 0)
    rr(870, 220 + i * 118, 340, 94, 18, C.paper, C.line)
    dot(900, 253 + i * 118, 7, it[2]); text(it[0], 922, 261 + i * 118, 22, C.ink, 700)
    text(it[1], 892, 294 + i * 118, 16, C.muted, 400); ctx.restore()
  })
  text('200 ticks / 15s 上限 → 收敛后冻结布局', 450, 635, 18, C.muted, 600, 'center')
}

function imageCover(img, x, y, w, h, zoom = 1, focusX = .5, focusY = .5) {
  const scale = Math.max(w / img.width, h / img.height) * zoom
  const dw = img.width * scale, dh = img.height * scale
  ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, 20); ctx.clip()
  ctx.drawImage(img, x + (w - dw) * focusX, y + (h - dh) * focusY, dw, dh); ctx.restore()
}
function drawShot(t, seg, p, trace) {
  heading(seg, trace ? '多源 BFS · 橙色路径 · 相机聚焦' : '节点 Blues · 边 Reds · 初始局面黑点')
  const a = reveal(p, .02); ctx.save(); ctx.globalAlpha = a
  const z = 1.02 + .07 * ease(p)
  imageCover(trace ? images.trace : images.graph, 520, 104, 696, 548, z, trace ? .54 : .5, .52)
  ctx.restore()
  const items = trace ? [
    ['01', '点击任意局面节点'], ['02', '从所有根做多源 BFS'], ['03', '橙色高亮最短发展路径'], ['04', '聚焦路径并显示 FEN']
  ] : [
    ['01', '蓝白节点云 = 局面频率'], ['02', '红色主干 = 高频走法'], ['03', '黑色根节点 = 初始局面'], ['04', '链段节点 = 折叠后的连续局面']
  ]
  items.forEach((it, i) => {
    const q = reveal(p, .12 + i * .1); ctx.save(); ctx.globalAlpha = q; ctx.translate((1 - q) * -18, 0)
    rr(64, 214 + i * 94, 410, 76, 16, C.paper, C.line)
    text(it[0], 86, 260 + i * 94, 20, trace ? C.orange : C.blue, 700)
    text(it[1], 136, 258 + i * 94, 19, C.ink, 600); ctx.restore()
  })
}

function drawScale(t, seg, p) {
  heading(seg, '全量绘制会掩住开局主干，也让首帧布局变慢')
  const n = Math.round(185632 * ease(p / .62))
  text(n.toLocaleString(), 640, 314, 82, C.ink, 700, 'center')
  text('折叠前的不同局面数', 640, 354, 20, C.muted, 500, 'center')
  const bars = [{ label: '原始局面', val: 185632, w: 780, c: C.red }, { label: '折叠后节点', val: 8124, w: 780 * 8124 / 185632, c: C.blue }]
  bars.forEach((b, i) => {
    const y = 430 + i * 86, a = reveal(p, .28 + i * .12)
    text(b.label, 120, y + 26, 18, C.muted, 600)
    rr(260, y, 820, 38, 19, '#e4ded3')
    ctx.save(); ctx.globalAlpha = a; rr(260, y, Math.max(38, b.w * ease((p - .25) / .55)), 38, 19, b.c); ctx.restore()
    text(b.val.toLocaleString(), 1090, y + 26, 18, b.c, 700)
  })
  tag('压缩比约 22.9×', 980, 196, C.green, C.softGreen)
}

function drawCollapse(t, seg, p) {
  heading(seg, '入度 1、出度 1 的中间局面合并；终局一并吸收')
  const xs = [110, 230, 350, 470, 590, 710, 830]
  xs.forEach((x, i) => {
    if (i < xs.length - 1) arrow(x + 14, 292, xs[i + 1] - 16, 292, i === 2 ? C.red : C.blue2, i === 2 ? 4 : 2)
    dot(x, 292, 11, i === 0 ? C.ink : C.blue)
    text(`P${i}`, x, 330, 14, C.muted, 500, 'center')
  })
  const k = ease((p - .25) / .45)
  ctx.save(); ctx.globalAlpha = k
  rr(176, 396, 720, 116, 24, C.softBlue, C.blue2, 2)
  text('一个链段节点', 536, 448, 30, C.blue, 700, 'center')
  text('from FEN  →  to FEN   ·   positions   ·   fromPly / toPly   ·   terminal / branch', 536, 483, 15, C.muted, 500, 'center')
  ctx.restore()
  for (let i = 0; i < 6; i++) {
    const q = ease((p - .28 - i * .025) / .35)
    dot(lerp(xs[i], 536, q), lerp(292, 396, q), lerp(11, 3, q), C.blue, 1 - q * .8)
  }
  text('保留分叉与汇合，压缩“一条路走到黑”的连续局面', 640, 580, 20, C.muted, 600, 'center')
}

function drawStructure(t, seg, p) {
  heading(seg, '每个目录只承担一个清晰职责')
  rr(70, 196, 1140, 436, 22, '#242620')
  const rows = [
    ['graph/', '', C.white], ['├─ scripts/', '', C.blue2], ['│  ├─ fetch_data.py', '下载 PGN', C.white], ['│  ├─ build_graph.py', '解析 / 折叠 / 建图', C.white], ['│  └─ select_games.py', '候选筛选实验（未接入）', C.muted],
    ['├─ data/', '', C.blue2], ['│  ├─ games_pool*.pgn', '3281 局候选池', C.white], ['│  ├─ games.pgn', '100 局实验子集', C.white], ['│  └─ graph.json', '8124 节点 / 9267 边', C.white],
    ['├─ img/', '', C.blue2], ['│  ├─ graph.png', '全量图截图', C.white], ['│  └─ traceback.png', '路径回溯截图', C.white],
    ['├─ video/', '', C.blue2], ['└─ index.html + main.js', '页面与交互', C.white]
  ]
  const visible = Math.ceil(rows.length * clamp(p / .78))
  rows.slice(0, visible).forEach((r, i) => {
    text(r[0], 102, 236 + i * 27, 16, r[2], r[0].endsWith('/') ? 700 : 400)
    if (r[1]) text(r[1], 610, 236 + i * 27, 15, '#aeb4a4', 400)
  })
  const cursorOn = Math.floor(t * 2) % 2 === 0
  if (cursorOn && visible < rows.length) text('▊', 102, 236 + visible * 27, 17, C.blue2, 400)
}

function drawOperation(t, seg, p) {
  heading(seg, '从原始棋谱到可交互页面')
  rr(70, 204, 1140, 390, 22, '#242620')
  const cmds = [
    ['1', 'python graph/scripts/fetch_data.py --user Penguingm1 --max 2000'],
    ['2', 'python graph/scripts/fetch_data.py --until 2017-04-23T19:23:18Z'],
    ['3', 'cat graph/data/games_pool_2.pgn >> graph/data/games_pool.pgn'],
    ['4', 'python graph/scripts/build_graph.py --pgn ... --out ... --collapse'],
    ['5', 'npm run dev   →   http://127.0.0.1:5173/graph/'],
    ['6', 'npm run build && npm run preview']
  ]
  const visible = Math.ceil(cmds.length * clamp((p - .05) / .7))
  cmds.slice(0, visible).forEach((c, i) => {
    const y = 248 + i * 54
    dot(106, y - 6, 13, i === 4 ? C.red : C.blue)
    text(c[0], 106, y - 1, 13, C.white, 700, 'center')
    text(c[1], 138, y, 17, i === 4 ? '#ffb088' : '#e8ebdf', 400)
  })
  tag('必须经 Vite 访问', 950, 610, C.red, C.softRed)
}

function drawNormalize(t, seg, p) {
  heading(seg, '只保留决定局面的四段信息')
  const parts = [['棋子布局', 'rnbqkbnr/...', C.blue], ['行棋方', 'w', C.green], ['易位权', 'KQkq', C.orange], ['吃过路兵', '-', C.red]]
  parts.forEach((it, i) => {
    const a = reveal(p, i * .1); ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - a) * 18)
    rr(70 + i * 286, 226, 264, 132, 18, C.paper, C.line)
    tag(it[0], 88 + i * 286, 244, it[2], '#f0ede5')
    text(it[1], 88 + i * 286, 323, 20, C.ink, 600); ctx.restore()
  })
  arrow(640, 382, 640, 430, C.muted, 2)
  rr(300, 452, 680, 102, 22, C.softBlue, C.blue2, 2)
  text('sha1(FEN 前四段)[:8]', 640, 496, 27, C.blue, 700, 'center')
  text('node id · 重复出现累加 count / edge weight', 640, 530, 16, C.muted, 500, 'center')
  text('半回合数、回合数不参与归一化', 640, 604, 19, C.muted, 600, 'center')
}

function drawStats(t, seg, p) {
  heading(seg, '折叠把 18.5 万个原始局面压到 8124 个节点')
  const items = [['3281', '对局'], ['208979', '总步数'], ['8124', '折叠后节点'], ['9267', '折叠后边']]
  items.forEach((it, i) => {
    const a = reveal(p, i * .1), n = Math.round(Number(it[0]) * ease((p - i * .06) / .6))
    ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - a) * 20)
    rr(70 + (i % 2) * 575, 210 + Math.floor(i / 2) * 154, 545, 126, 20, C.paper, C.line)
    text(n.toLocaleString(), 100 + (i % 2) * 575, 276 + Math.floor(i / 2) * 154, 42, i === 2 ? C.blue : i === 3 ? C.red : C.ink, 700)
    text(it[1], 102 + (i % 2) * 575, 311 + Math.floor(i / 2) * 154, 17, C.muted, 500); ctx.restore()
  })
  const roots = [[210,570],[310,600],[410,566],[510,604],[610,572]]
  roots.forEach((q, i) => { if (i) line(roots[i-1][0], roots[i-1][1], q[0], q[1], C.line, 2); dot(q[0], q[1], 8, C.ink) })
  text('5 个初始局面根 · 多源 BFS 的起点', 720, 592, 21, C.ink, 600)
}

function drawInteraction(t, seg, p) {
  heading(seg, '保留自由视角，也避免自动动画抢镜头')
  const a = reveal(p, .02); ctx.save(); ctx.globalAlpha = .24 * a
  imageCover(images.graph, 0, 110, W, 540, 1.08 + .04 * p, .5, .5); ctx.restore()
  rr(70, 204, 1140, 392, 22, 'rgba(248,246,240,.94)', C.line)
  const items = [
    ['拖拽旋转', 'Orbit + damping'], ['滚轮缩放', '40 — 20000'], ['点击节点', 'BFS 回溯 + 聚焦'], ['布局冻结', '移除 link / charge / center'], ['控件保护', '用户交互后跳过 zoomToFit'], ['空白点击', '无选中态时不跳视角']
  ]
  items.forEach((it, i) => {
    const q = reveal(p, .08 + i * .08); ctx.save(); ctx.globalAlpha = q; ctx.translate((1 - q) * 20, 0)
    const x = 104 + (i % 2) * 552, y = 246 + Math.floor(i / 2) * 108
    dot(x, y - 7, 6, i < 3 ? C.blue : C.red)
    text(it[0], x + 22, y, 22, C.ink, 700); text(it[1], x + 22, y + 30, 16, C.muted, 400); ctx.restore()
  })
}

function drawIterations(t, seg, p) {
  heading(seg, '从能画出来，到规模、编码与交互都稳定')
  const labels = ['API + 3D', '缩放 / 合并', '对数色带', '冻结 / 回溯', '视角保护', '全量展示', 'Blues / Reds', '扩大候选池']
  const subs = ['80 局起步', '同 FEN 同节点', '展开右偏分布', '多源 BFS', '空白点击保护', '回到 3281 局', '双色带图例', '主干更清晰']
  line(112, 336, 1168, 336, C.line, 5)
  labels.forEach((lab, i) => {
    const q = reveal(p, i * .075), x = 112 + i * 151
    ctx.save(); ctx.globalAlpha = q; ctx.translate(0, (1 - q) * 20)
    dot(x, 336, i === 7 ? 15 : 11, i === 7 ? C.red : C.blue)
    text(String(i + 1).padStart(2, '0'), x, 286, 18, i === 7 ? C.red : C.blue, 700, 'center')
    wrap(lab, x - 58, 392, 116, 16, C.ink, 700, 1.4)
    wrap(subs[i], x - 58, 448, 116, 13, C.muted, 400, 1.45); ctx.restore()
  })
  rr(250, 544, 780, 64, 18, C.paper, C.line)
  text('3281 局 · 185632 原始局面 · 8124 折叠节点', 640, 584, 22, C.ink, 700, 'center')
}

function drawTroubleshooting(t, seg, p) {
  heading(seg, '请求、版本、材质、折叠与探针路径')
  const rows = [
    ['404', '补 User-Agent'], ['until 重复', 'ISO 转毫秒'], ['画布空白', 'three 单实例'], ['相机重置', '绕过 refresh'],
    ['颜色被覆盖', '逐对象克隆材质'], ['悬空引用', '跳过 internal 后继'], ['探针 undefined', '修正 CDP 取值路径']
  ]
  rows.forEach((r, i) => {
    const q = reveal(p, .05 + i * .08), col = i % 2, row = Math.floor(i / 2)
    const x = 70 + col * 580, y = 208 + row * 92
    ctx.save(); ctx.globalAlpha = q; ctx.translate(0, (1 - q) * 18)
    rr(x, y, 550, 74, 16, C.paper, C.line)
    text(r[0], x + 22, y + 44, 19, C.red, 700)
    arrow(x + 190, y + 37, x + 240, y + 37, C.muted, 2)
    text(r[1], x + 264, y + 44, 18, C.ink, 600); ctx.restore()
  })
}

function drawVerify(t, seg, p) {
  heading(seg, '构建、数据、浏览器与截图四层核验')
  rr(70, 202, 560, 410, 22, C.paper, C.line)
  const checks = ['主应用 + graph 双入口构建通过', '节点 id 无重复，边引用完整', 'CDP 探针读数正确，控制台 0 错误', '截图核验主干、节点云、根与图例']
  checks.forEach((s, i) => {
    const q = reveal(p, .08 + i * .12); ctx.save(); ctx.globalAlpha = q
    dot(108, 252 + i * 82, 14, C.green); text('✓', 108, 258 + i * 82, 17, C.white, 700, 'center')
    wrap(s, 140, 259 + i * 82, 450, 18, C.ink, 600, 1.45); ctx.restore()
  })
  const a = reveal(p, .02); ctx.save(); ctx.globalAlpha = a
  imageCover(images.graph, 670, 202, 540, 410, 1.03 + .05 * ease(p), .5, .5); ctx.restore()
  text('3281 局棋，最终成为一张可探索、可回溯的三维局面网络。', 640, 650, 20, C.ink, 600, 'center')
}

function drawEnd(t, seg, p) {
  networkDots(t, 0, 0, W, H, 120, .22)
  rr(390, 220, 500, 250, 30, 'rgba(248,246,240,.94)', C.line)
  text('♛', 640, 302, 62, C.ink, 700, 'center')
  text(seg.title, 640, 364, 30, C.ink, 700, 'center')
  text('FEN NODES / MOVE EDGES', 640, 408, 16, C.muted, 600, 'center')
  text('graph/video', 640, 446, 14, C.red, 600, 'center')
}

function render(t) {
  const seg = tl.segments.find(s => t >= s.start && t < s.end) || tl.segments[tl.segments.length - 1]
  const p = clamp((t - seg.start) / Math.max(.001, seg.end - seg.start))
  base(t, seg)
  switch (seg.kind) {
    case 'title': drawIntro(t, seg, p); break
    case 'download': drawDownload(t, seg, p); break
    case 'relation': drawRelation(t, seg, p); break
    case 'force': drawForce(t, seg, p); break
    case 'screenshot_graph': drawShot(t, seg, p, false); break
    case 'screenshot_trace': drawShot(t, seg, p, true); break
    case 'scale': drawScale(t, seg, p); break
    case 'collapse': drawCollapse(t, seg, p); break
    case 'structure': drawStructure(t, seg, p); break
    case 'operation': drawOperation(t, seg, p); break
    case 'normalize': drawNormalize(t, seg, p); break
    case 'stats': drawStats(t, seg, p); break
    case 'interaction': drawInteraction(t, seg, p); break
    case 'iterations': drawIterations(t, seg, p); break
    case 'troubleshooting': drawTroubleshooting(t, seg, p); break
    case 'verify': drawVerify(t, seg, p); break
    case 'endcard': drawEnd(t, seg, p); break
  }
  if (seg.kind !== 'endcard') footer(seg)
}

function loadImage(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src }) }
async function init() {
  tl = await fetch('./output/timeline.json').then(r => r.json())
  ;[images.graph, images.trace] = await Promise.all([loadImage('./assets/graph.png'), loadImage('./assets/traceback.png')])
  window.__seek = t => { render(clamp(t, 0, tl.total - .001)); return true }
  window.__stageTotal = () => tl.total
  render(0)
  window.__stageReady = true
  const params = new URLSearchParams(location.search)
  if (params.has('t')) render(Number(params.get('t')))
  else if (params.has('play')) {
    const t0 = performance.now()
    const loop = now => { const t = (now - t0) / 1000; if (t >= tl.total) return; render(t); requestAnimationFrame(loop) }
    requestAnimationFrame(loop)
  }
}
init().catch(e => { console.error(e); window.__stageError = String(e) })
