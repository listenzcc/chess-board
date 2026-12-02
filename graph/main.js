import ForceGraph3D from '3d-force-graph'
import graphData from './data/graph.json'

const { meta, nodes, links } = graphData

document.getElementById('stat-games').textContent = meta.games
document.getElementById('stat-nodes').textContent = meta.nodes.toLocaleString()
document.getElementById('stat-edges').textContent = meta.edges.toLocaleString()
document.getElementById('stat-plies').textContent = meta.plies.toLocaleString()
document.getElementById('stat-source').textContent = `数据来源：${meta.source}`

// ---- 邻接表：在任何渲染之前构建（graphData 会把 link.source/target 从字符串换成对象引用） ----
const outgoing = new Map() // parentId -> [link]
const incoming = new Map() // childId -> [link]
for (const l of links) {
  if (!outgoing.has(l.source)) outgoing.set(l.source, [])
  if (!incoming.has(l.target)) incoming.set(l.target, [])
  outgoing.get(l.source).push(l)
  incoming.get(l.target).push(l)
}
// 根节点：所有无入边的初始局面（不同变体开局各有自己的根）
const rootIds = nodes
  .filter(n => !incoming.has(n.id) || incoming.get(n.id).length === 0)
  .map(n => n.id)
const rootSet = new Set(rootIds)
const nodeById = new Map(nodes.map(n => [n.id, n]))

// 双色带：节点用 Blues（低频白 → 高频蓝），边用 Reds（低频浅红 → 高频深红）
const BLUES = [
  [247, 251, 255], [222, 235, 247], [198, 219, 239], [158, 202, 225],
  [107, 174, 214], [66, 146, 198], [33, 113, 181], [8, 81, 156], [8, 48, 107]
]
const REDS = [
  [255, 245, 240], [254, 224, 210], [252, 187, 161], [252, 146, 114],
  [251, 106, 74], [239, 59, 44], [203, 24, 29], [165, 15, 21], [103, 0, 13]
]

function ramp(palette, t) {
  const x = Math.max(0, Math.min(1, t)) * (palette.length - 1)
  const i = Math.min(Math.floor(x), palette.length - 2)
  const f = x - i
  const c = palette[i].map((v, k) => Math.round(v + (palette[i + 1][k] - v) * f))
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`
}

// 初始局面不计入色带参考，单独画黑点
const ROOT_COLOR = '#1a1712'
const maxCount = Math.max(...nodes.filter(n => !rootSet.has(n.id)).map(n => n.count))
const maxWeight = Math.max(...links.map(l => l.weight))

function colorByCount(node) {
  if (rootSet.has(node.id)) return ROOT_COLOR
  // 低频白 → 高频蓝；次数分布右偏，对数尺度展开色带
  const t = Math.log(1 + node.count) / Math.log(1 + maxCount)
  return ramp(BLUES, t)
}

function colorByWeight(link) {
  // 边 Reds：走得越多越红，对数尺度展开
  const t = Math.log(1 + link.weight) / Math.log(1 + maxWeight)
  return ramp(REDS, t)
}

// 让相机沿当前方向移动到能装下目标节点集合的包围球处
function focusOnNodes(nodeIds, minDist = 140) {
  const pts = nodeIds.map(id => nodeById.get(id)).filter(n => n && n.x !== undefined)
  if (!pts.length) return
  const radius = Math.max(...pts.map(n => Math.hypot(n.x, n.y, n.z)))
  const dist = Math.max(radius * 1.6, minDist)
  const dir = graph.camera().position.clone().normalize()
  graph.cameraPosition({ x: dir.x * dist, y: dir.y * dist, z: dir.z * dist })
}

// 从所有根局面到目标节点的最短发展路径（多源 BFS，换位合流取其一）
function pathTo(targetId) {
  const prev = new Map()
  const visited = new Set(rootIds)
  const queue = [...rootIds]
  while (queue.length) {
    const cur = queue.shift()
    if (cur === targetId) break
    for (const l of outgoing.get(cur) || []) {
      const child = typeof l.target === 'string' ? l.target : l.target.id
      if (!visited.has(child)) {
        visited.add(child)
        prev.set(child, { from: cur, link: l })
        queue.push(child)
      }
    }
  }
  const pathNodes = [targetId]
  const pathLinks = []
  let cur = targetId
  while (!rootSet.has(cur)) {
    const step = prev.get(cur)
    if (!step) break // 目标与根不连通（理论不应发生）
    pathLinks.push(step.link)
    pathNodes.push(step.from)
    cur = step.from
  }
  return { pathNodes, pathLinks }
}

function nodeSize(node) {
  return 3 + Math.log2(1 + node.count) * 4
}

function nodeLabel(node) {
  const board = node.fen.split(' ')[0]
  // 链节点：一段"一条路跑到黑"的合并，标签写 当前状态 -> 终局状态
  if (node.chain) {
    const endTag = node.chain.end === 'terminal' ? '终局状态' : '分叉状态'
    return `
      <div style="
        max-width: 380px; padding: 10px 12px; border-radius: 10px;
        background: rgba(255,255,255,0.94); border: 1px solid rgba(255,255,255,0.9);
        box-shadow: 0 8px 24px rgba(60,55,45,0.18);
        font: 11px/1.6 -apple-system, 'Segoe UI', sans-serif; color: #2f2c27;
      ">
        <b>链段 · 合并 ${node.chain.positions} 个局面 · 出现 ${node.count} 次</b><br>
        <span style="color:#2f2c27;">当前状态 <span style="color:#9a9385;">-&gt;</span> ${endTag}</span><br>
        <span style="color:#6f6a60; word-break: break-all;">${node.chain.from}</span><br>
        <span style="color:#9a9385; word-break: break-all;">↓ ${node.chain.toPly - node.chain.fromPly} 步</span><br>
        <span style="color:#6f6a60; word-break: break-all;">${node.chain.to}</span><br>
        <span style="color:#9a9385;">点击查看从开局到此的发展路径</span>
      </div>
    `
  }
  return `
    <div style="
      max-width: 340px; padding: 10px 12px; border-radius: 10px;
      background: rgba(255,255,255,0.94); border: 1px solid rgba(255,255,255,0.9);
      box-shadow: 0 8px 24px rgba(60,55,45,0.18);
      font: 11px/1.6 -apple-system, 'Segoe UI', sans-serif; color: #2f2c27;
    ">
      <b>局面 · 出现 ${node.count} 次</b><br>
      <span style="color:#6f6a60; word-break: break-all;">${board}</span><br>
      <span style="color:#9a9385;">点击查看从开局到此处的发展路径</span>
    </div>
  `
}

// ---- 选中状态 ----
let selected = null
let highlightNodes = new Set()
let highlightLinks = new Set()

const selectionPanel = document.getElementById('selection')

// 用户一旦开始交互（旋转/缩放），后续的自动相机动画都不再触发，
// 防止引擎收敛时的 zoomToFit 抢走用户正在调整的视角
let userInteracted = false

function clearSelection() {
  const hadSelection = selected !== null
  selected = null
  highlightNodes = new Set()
  highlightLinks = new Set()
  selectionPanel.classList.remove('visible')
  applyHighlight()
  // 没有选中态时点空白处不做任何事，避免误触单击导致视角突然重置
  if (hadSelection) graph.zoomToFit(600, 60)
}

function selectNode(node) {
  selected = node
  const { pathNodes, pathLinks } = pathTo(node.id)
  highlightNodes = new Set(pathNodes)
  highlightLinks = new Set(pathLinks)
  const board = node.fen.split(' ')[0]
  const chainRows = node.chain
    ? `<div class="sel-row"><span>链段范围</span><b>${node.chain.fromPly} → ${node.chain.toPly} 步（${node.chain.end === 'terminal' ? '终局' : '分叉'}）</b></div>`
    : ''
  selectionPanel.innerHTML = `
    <h2>发展路径</h2>
    <div class="sel-row"><span>路径长度</span><b>${pathLinks.length} 步（含初始局面 ${pathNodes.length} 个节点）</b></div>
    ${chainRows}
    <div class="sel-row"><span>出现次数</span><b>${node.count} 次</b></div>
    <div class="sel-board">${board}</div>
    <div class="sel-tip">点击空白处取消选中</div>
  `
  selectionPanel.classList.add('visible')
  applyHighlight()
  // 相机聚焦到整条路径，否则深层路径散布全图、视野内只剩被压暗的背景节点
  focusOnNodes(pathNodes)
  // 调试句柄
  window.__lastPath = pathNodes
  window.__lastPathLinks = pathLinks
}

// 材质去共享：force-graph 会给同色节点/边复用同一个 material 实例，
// 必须逐对象克隆，否则高亮一个节点会连带改掉所有同色对象
function uniqueMaterials() {
  for (const n of nodes) {
    const obj = n.__threeObj
    if (obj?.material && !obj.userData.__matCloned) {
      obj.material = obj.material.clone()
      obj.userData.__matCloned = true
    }
  }
  for (const l of links) {
    const obj = l.__lineObj
    if (obj?.material && !obj.userData.__matCloned) {
      obj.material = obj.material.clone()
      obj.userData.__matCloned = true
    }
  }
}

// 直接改写 three 对象的材质来高亮/压暗，不走 graph.refresh()——
// refresh 会重建全部对象并把相机重置回初始位置
function applyHighlight() {
  for (const n of nodes) {
    const obj = n.__threeObj
    if (!obj || !obj.material) continue
    const mat = obj.material
    if (!highlightNodes.size) {
      mat.color.set(colorByCount(n))
      mat.opacity = 0.94
      obj.scale.setScalar(1)
    } else if (highlightNodes.has(n.id)) {
      // 路径节点放大 3 倍：全图尺度的路径在相机拉远后节点会变成亚像素小点
      mat.color.set(colorByCount(n))
      mat.opacity = 1
      obj.scale.setScalar(3)
    } else {
      mat.color.set('#969288')
      mat.opacity = 0.15
      obj.scale.setScalar(1)
    }
  }
  for (const l of links) {
    const obj = l.__lineObj
    if (!obj || !obj.material) continue
    const mat = obj.material
    mat.transparent = true
    if (highlightLinks.has(l)) {
      mat.color.set('#c2410c')
      mat.opacity = 1
    } else {
      // 还原 Reds 本色（按边权重），淡化仅通过透明度表达
      mat.color.set(colorByWeight(l))
      mat.opacity = highlightLinks.size ? 0.06 : 0.55
    }
  }
}

const graph = ForceGraph3D({ controlType: 'orbit' })(document.getElementById('graph'))
  .backgroundColor('#efede7')
  .graphData({ nodes, links })
  .nodeColor(node => colorByCount(node))
  .nodeVal(node => nodeSize(node))
  .nodeOpacity(0.94)
  .nodeLabel(node => nodeLabel(node))
  .linkColor(link => colorByWeight(link))
  .linkWidth(link => 0.4 + Math.sqrt(link.weight) * 0.8)
  .linkOpacity(0.5)
  .cooldownTicks(200)
  .cooldownTime(15000)
  .onNodeClick(node => (selected === node ? clearSelection() : selectNode(node)))
  .onBackgroundClick(clearSelection)

// 滚轮缩放顺滑化：开启阻尼并限制推拉范围
const controls = graph.controls()
controls.enableDamping = true
controls.dampingFactor = 0.12
controls.zoomSpeed = 1.4
controls.minDistance = 40
controls.maxDistance = 20000
controls.addEventListener('start', () => {
  userInteracted = true
})

// 放远视野上限：同步扩大相机远裁剪面，否则拉太远会被裁剪消失
const camera = graph.camera()
camera.far = 60000
camera.updateProjectionMatrix()

graph.onEngineStop(() => {
  document.getElementById('loading').classList.add('done')
  uniqueMaterials()
  // 布局已收敛：移除所有力，之后拖拽节点不会再触发力模拟重算
  ;['link', 'charge', 'center'].forEach(k => graph.d3Force(k, null))
  // 用户已经在操作时不再自动调整视角
  if (!userInteracted) {
    graph.zoomToFit(600, 60, () => {
      const pos = graph.camera().position
      graph.cameraPosition({ x: pos.x * 0.75, y: pos.y * 0.75, z: pos.z * 0.75 })
    })
  }
})

setTimeout(() => {
  document.getElementById('loading').classList.add('done')
}, 20000)

// 对象创建后立即克隆材质（用户可能在力模拟收敛前就点击节点）
setTimeout(uniqueMaterials, 300)

// 调试句柄：控制台可通过 __graph 访问实例
window.__graph = graph
window.__selectNode = selectNode
window.__clearSelection = clearSelection
