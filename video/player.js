// 视频舞台：所有画面状态由 __seek(t) 确定性驱动，供逐帧离线捕获。

const clamp = (v, a, b) => Math.min(Math.max(v, a), b)
const smooth = u => {
  const x = clamp(u, 0, 1)
  return x * x * (3 - 2 * x)
}
const easeOut = u => 1 - Math.pow(1 - clamp(u, 0, 1), 3)
const lerp = (a, b, u) => a + (b - a) * u

function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------- DOM ----------
const $ = id => document.getElementById(id)
const frame = $('appFrame')
const silLayer = $('silhouette')
const bgGlow = $('bgGlow')
const glyphField = $('glyphField')
const pieceRow = $('pieceRow')
const silChip = $('silChip')
const silLines = $('silLines')
const silPanel = $('silPanel')
const silImg = $('silImg')
const silExtra = $('silExtra')
const endcard = $('endcard')
const endcardTitle = $('endcardTitle')
const endcardSub = $('endcardSub')
const captionBar = $('captionBar')
const chapterTag = $('chapterTag')
const captionText = $('captionText')
const codechip = $('codechip')
const progressFill = $('progressFill')

// ---------- 背景剪影元素 ----------
const rand = mulberry32(20260101)
const GLYPHS = ['♚', '♛', '♜', '♝', '♞', '♟', '♛', '♞', '♜', '♟']
const fieldGlyphs = GLYPHS.map((g, i) => {
  const el = document.createElement('div')
  el.className = 'glyph'
  el.textContent = g
  const size = 90 + rand() * 180
  el.style.fontSize = size + 'px'
  el.style.opacity = (0.05 + rand() * 0.07).toFixed(3)
  glyphField.appendChild(el)
  return {
    el,
    x: 4 + rand() * 90,
    y: 8 + rand() * 70,
    speed: 5 + rand() * 9,
    sway: 8 + rand() * 14,
    phase: rand() * Math.PI * 2
  }
})

const PUPPETS = ['♟', '♞', '♝', '♜', '♛', '♚']
const puppets = PUPPETS.map((g, i) => {
  const el = document.createElement('div')
  el.className = 'puppet'
  el.textContent = g
  el.style.fontSize = (66 + (i % 3) * 22) + 'px'
  el.style.left = (10 + i * 15.5) + '%'
  pieceRow.appendChild(el)
  return { el, phase: i * 1.1 }
})

// ---------- 时间轴 ----------
let TL = null
let segs = []
let appStart = 0
let total = 0
let curSeg = null
let curLines = []
let curExtraRows = []
let curChunks = []
const applied = { mat: null, game: null, sel: null }

function splitChunks(text) {
  const parts = text.split(/(?<=[。；！？])/).filter(s => s.trim())
  const chunks = []
  let buf = ''
  for (const p of parts) {
    if ((buf + p).length <= 30) buf += p
    else { if (buf) chunks.push(buf); buf = p }
  }
  if (buf) chunks.push(buf)
  return chunks
}

function loadTimeline() {
  return fetch('/video/output/timeline.json')
    .then(r => r.json())
    .then(data => {
      TL = data
      segs = data.segments
      total = data.total
      appStart = segs.find(s => s.kind === 'app').start
      // 预处理：字幕分块
      for (const s of segs) {
        if (s.kind === 'app') s._chunks = splitChunks(s.text)
      }
      return waitForApp()
    })
}

function waitForApp() {
  return new Promise(resolve => {
    const check = () => {
      const w = frame.contentWindow
      if (w && w.__chessVideo && w.__chessVideo.ready) {
        w.document.fonts?.ready?.catch(() => {})
        resolve()
      } else {
        setTimeout(check, 120)
      }
    }
    check()
  })
}

// ---------- 相机 ----------
function camAt(seg, p, t) {
  const kfs = seg.visual.kf
  let a = kfs[0], b = kfs[0]
  for (let i = 0; i < kfs.length - 1; i++) {
    if (p >= kfs[i].p && p <= kfs[i + 1].p) { a = kfs[i]; b = kfs[i + 1]; break }
  }
  if (p < kfs[0].p) { a = kfs[0]; b = kfs[0] }
  if (p > kfs[kfs.length - 1].p) { a = kfs[kfs.length - 1]; b = kfs[kfs.length - 1] }
  let u
  if (a === b) u = 0
  else if (b.cut) u = p >= b.p ? 1 : 0
  else u = smooth((p - a.p) / (b.p - a.p))
  const drift = seg.visual.drift || {}
  const az = lerp(a.az, b.az, u) + (drift.az || 0) * (t - seg.start)
  const polar = lerp(a.polar, b.polar, u) + (drift.polar || 0) * (t - seg.start)
  const dist = lerp(a.dist, b.dist, u) + (drift.dist || 0) * (t - seg.start)
  const tg = [
    lerp(a.t[0], b.t[0], u),
    lerp(a.t[1], b.t[1], u),
    lerp(a.t[2], b.t[2], u)
  ]
  return { az, polar, dist, tg }
}

// 基于绝对时间回溯出「此时此刻」应有的完整应用状态。
// 这样无论从哪个 t 开始捕获（断点续跑 / probe 跳帧），状态都一致，
// 不会因 applied 缓存从零开始而出现材质、对局、选中态串台。
function expectedState(t) {
  const st = { mat: 'wood', game: '', sel: null, sr: false }
  for (const s of segs) {
    if (s.kind !== 'app') continue
    if (s.start > t) break
    for (const c of (s.visual && s.visual.cues) || []) {
      const ct = s.start + c.p * (s.end - s.start)
      if (ct <= t) {
        if (c.material) st.mat = c.material
        if (c.game) st.game = c.game
        if (c.select) st.sel = c.select
        if (c.clear) st.sel = null
        if (c.stopwatchReset) st.sr = true
      }
    }
  }
  return st
}

function applyAppVisual(seg, p, t) {
  const api = frame.contentWindow.__chessVideo
  if (!api) return

  const st = expectedState(t)
  const gameChanged = applied.game !== st.game
  if (gameChanged) { api.setGame(st.game); applied.game = st.game }
  if (applied.mat !== st.mat) { api.setMaterial(st.mat); applied.mat = st.mat }
  if (applied.sel !== st.sel || (gameChanged && st.sel)) {
    if (st.sel) api.selectAt(st.sel)
    else api.clearSelection()
    applied.sel = st.sel
  }
  if (st.sr && !applied.sr) { api.stopwatchReset(); applied.sr = true }

  if (seg.visual.stopwatch) {
    const ms = Math.max(0, (t - seg.start - 0.45)) * 1000
    api.stopwatch(ms)
  }

  const cam = camAt(seg, p, t)
  api.setCamera({ azimuth: cam.az, polar: cam.polar, distance: cam.dist, target: cam.tg })
}

// ---------- 剪影部分渲染 ----------
function buildIntroDom(seg) {
  silChip.textContent = seg.section || ''
  silLines.className = 'sil-lines' + (seg.style === 'title' ? ' title' : '')

  silLines.innerHTML = ''
  curLines = []
  const lines = seg.lines || [seg.text]
  lines.forEach((line, i) => {
    const el = document.createElement('div')
    el.className = 'sil-line ' + (i === 0 ? 'lv1' : 'lv2')
    el.textContent = line
    silLines.appendChild(el)
    curLines.push(el)
  })

  // 图片卡
  if (seg.image) {
    silImg.src = `/video/${seg.image}.png`
    silPanel.classList.add('show')
  } else {
    silPanel.classList.remove('show')
  }

  // 扩展组件
  silExtra.innerHTML = ''
  curExtraRows = []
  const extra = seg.extra
  if (extra && extra.type === 'check') {
    extra.items.forEach(item => {
      const row = document.createElement('div')
      row.className = 'xrow'
      const mark = document.createElement('span')
      mark.className = 'mark'
      mark.textContent = '✓'
      const label = document.createElement('span')
      label.textContent = item
      const tag = document.createElement('span')
      tag.className = 'xlabel'
      tag.textContent = '有了'
      row.appendChild(mark); row.appendChild(label); row.appendChild(tag)
      silExtra.appendChild(row)
      curExtraRows.push(row)
    })
  } else if (extra && extra.type === 'stages') {
    extra.items.forEach((item, i) => {
      const row = document.createElement('div')
      row.className = 'srow'
      const no = document.createElement('span')
      no.className = 'no'
      no.textContent = '0' + (i + 1)
      const label = document.createElement('span')
      label.textContent = item
      row.appendChild(no); row.appendChild(label)
      silExtra.appendChild(row)
      curExtraRows.push(row)
    })
  } else if (extra && extra.type === 'count') {
    const wrap = document.createElement('div')
    wrap.className = 'crow'
    extra.items.forEach(item => {
      const cell = document.createElement('div')
      cell.className = 'citem'
      const num = document.createElement('div')
      num.className = 'num'
      num.textContent = '0'
      const lab = document.createElement('div')
      lab.className = 'lab'
      lab.textContent = item.label
      cell.appendChild(num); cell.appendChild(lab)
      wrap.appendChild(cell)
      curExtraRows.push(cell)
      cell._num = num
      cell._n = item.n
    })
    silExtra.appendChild(wrap)
  }
}

function renderIntro(seg, t) {
  const dur = seg.end - seg.start
  const p = clamp((t - seg.start) / dur, 0, 1)
  const exit = clamp((seg.end - t) / 0.35, 0, 1)

  silChip.style.opacity = String(0.9 * exit * clamp((t - seg.start) / 0.5, 0, 1))

  curLines.forEach((el, i) => {
    const u = easeOut((t - seg.start - 0.15 - i * 0.3) / 0.75)
    el.style.opacity = String(u * exit)
    el.style.transform = `translateY(${(1 - u) * 26}px)`
    el.style.filter = `blur(${(1 - u) * 9}px)`
  })

  if (seg.image) {
    const u = easeOut((t - seg.start - 0.4) / 0.9)
    silPanel.style.opacity = String(u * exit)
    silPanel.style.transform = `translateY(${(1 - u) * 22}px) scale(${lerp(0.97, 1, u)})`
    silPanel.style.filter = `blur(${(1 - u) * 7}px)`
  }

  if (seg.extra) {
    const n = curExtraRows.length
    curExtraRows.forEach((el, i) => {
      const startAt = 0.22 + (i / Math.max(n, 1)) * 0.55
      const u = easeOut((p - startAt) / 0.12)
      el.style.opacity = String(u * exit)
      el.style.transform = `translateY(${(1 - u) * 18}px) scale(${lerp(0.94, 1, u)})`
      el.style.filter = `blur(${(1 - u) * 6}px)`
      if (el._num) {
        const v = Math.round(easeOut((p - startAt) / 0.35) * el._n)
        el._num.textContent = String(v)
      }
    })
  }
}

// ---------- 应用部分 HUD ----------
function renderAppHud(seg, t) {
  const dur = seg.end - seg.start
  const p = clamp((t - seg.start) / dur, 0, 1)
  const chunks = seg._chunks || [seg.text]
  const n = chunks.length
  let idx = Math.min(Math.floor(p * n), n - 1)
  const chunkStart = (idx / n) * dur * 0.94
  const chunkEnd = ((idx + 1) / n) * dur * 0.94
  const fade = clamp((t - seg.start - chunkStart) / 0.3, 0, 1) * clamp((chunkEnd - (t - seg.start)) / 0.3, 0, 1)
  const globalIn = clamp((t - seg.start) / 0.5, 0, 1)

  chapterTag.textContent = seg.chapter || ''
  captionText.textContent = chunks[idx] || ''

  captionBar.style.opacity = String(0.96 * fade * globalIn)
  captionBar.style.transform = `translateX(-50%) translateY(${(1 - globalIn) * -14}px)`

  // 代码小卡
  if (seg.codechip) {
    if (codechip._for !== seg.id) {
      codechip.innerHTML = seg.codechip.map(l => `<div class="ln">${l}</div>`).join('')
      codechip._for = seg.id
    }
    const u = easeOut((p - 0.08) / 0.1) * clamp((seg.end - t) / 0.4, 0, 1)
    codechip.style.opacity = String(u)
    codechip.style.transform = `translateY(-50%) translateX(${(1 - u) * -18}px)`
  } else {
    codechip.style.opacity = '0'
  }
}

// ---------- 结尾 ----------
function renderEndcard(seg, t) {
  if (endcardTitle._for !== seg.id) {
    endcardTitle.textContent = seg.endcard.title
    endcardSub.textContent = seg.endcard.sub
    endcardTitle._for = seg.id
  }
  const u = easeOut((t - seg.start) / 0.9)
  endcard.style.opacity = String(u)
}

// ---------- 主渲染 ----------
function findSeg(t) {
  for (const s of segs) {
    if (t >= s.start && t < s.end) return s
  }
  return segs[segs.length - 1]
}

function render(t) {
  const seg = findSeg(t)
  const dur = seg.end - seg.start
  const p = clamp((t - seg.start) / dur, 0, 1)

  // 层透明度
  let silOp = 0, appOp = 0
  const firstApp = segs.find(s => s.kind === 'app')
  if (seg.kind === 'intro') {
    silOp = 1
  } else if (seg.kind === 'app') {
    const sinceAppStart = t - firstApp.start
    appOp = clamp(sinceAppStart / 1.1, 0, 1)
    silOp = 1 - appOp
  } else if (seg.kind === 'outro') {
    appOp = 1 - clamp(p / 0.14, 0, 1)
    silOp = clamp(p / 0.14, 0, 1)
  } else if (seg.kind === 'endcard') {
    silOp = 1
  }

  silLayer.style.opacity = String(silOp)
  frame.style.opacity = String(appOp)
  frame.style.transform = `scale(${lerp(1.035, 1, smooth(appOp))})`
  silLayer.style.visibility = silOp <= 0.001 ? 'hidden' : 'visible'

  // 背景剪影动态
  const breathe = 0.9 + Math.sin(t * 0.55) * 0.1
  bgGlow.style.opacity = String(breathe)
  for (const g of fieldGlyphs) {
    const y = ((g.y - t * g.speed * 0.12) % 115 + 115) % 115 - 8
    const sway = Math.sin(t * 0.28 + g.phase) * g.sway
    g.el.style.transform = `translate(${g.x + 0}vw, ${y}vh) translateX(${sway}px)`
    g.el.style.left = g.x + '%'
    g.el.style.top = '0'
  }
  for (const pp of puppets) {
    const bob = Math.sin(t * 0.5 + pp.phase) * 3
    pp.el.style.transform = `translateY(${bob}px)`
  }

  if (seg.kind === 'intro') {
    if (curSeg !== seg) { curSeg = seg; buildIntroDom(seg) }
    renderIntro(seg, t)
    endcard.style.opacity = '0'
    captionBar.style.opacity = '0'
    codechip.style.opacity = '0'
  } else if (seg.kind === 'app') {
    curSeg = null
    endcard.style.opacity = '0'
    silLines.innerHTML = ''
    silPanel.classList.remove('show')
    silExtra.innerHTML = ''
    silChip.style.opacity = '0'
    applyAppVisual(seg, p, t)
    renderAppHud(seg, t)
  } else if (seg.kind === 'outro') {
    curSeg = null
    silLines.innerHTML = ''
    silPanel.classList.remove('show')
    silExtra.innerHTML = ''
    silChip.style.opacity = '0'
    endcardTitle.textContent = seg.endcard.title
    endcardSub.textContent = seg.endcard.sub
    renderEndcard(seg, t)
    captionBar.style.opacity = '0'
    codechip.style.opacity = '0'
    // 应用淡出期间保持最后一帧相机
    if (appOp > 0.001) {
      const lastApp = [...segs].reverse().find(s => s.kind === 'app')
      applyAppVisual(lastApp, 1, t)
    }
  } else if (seg.kind === 'endcard') {
    curSeg = null
    renderEndcard(seg, t)
    captionBar.style.opacity = '0'
    codechip.style.opacity = '0'
  }

  progressFill.style.width = ((t / total) * 100).toFixed(3) + '%'
}

// ---------- 对外接口 ----------
window.__seek = async function (t) {
  render(t)
  // 应用可见时同步渲染 3D 场景（headless 下 iframe rAF 不可靠）
  const appOp = Number(frame.style.opacity) || 0
  if (appOp > 0.002) {
    const w = frame.contentWindow
    if (w && w.__chessVideo) w.__chessVideo.renderOnce()
  }
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
}

window.__stageTotal = () => total

// 预加载剪影段落用图
const PRELOAD = ['/video/chesses.png', '/video/glass.png']
PRELOAD.forEach(src => { const im = new Image(); im.src = src })

loadTimeline().then(() => {
  render(0)
  window.__stageReady = true
})
