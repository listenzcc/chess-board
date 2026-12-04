<script setup>
import { computed, ref } from 'vue'
import data from './data/scores.json'

const nodes = data.nodes.map(row =>
  Object.fromEntries(data.node_keys.map((key, i) => [key, row[i]]))
)
const links = data.links.map(row =>
  Object.fromEntries(data.link_keys.map((key, i) => [key, row[i]]))
)
const nodeById = new Map(nodes.map(node => [node.id, node]))
const children = new Map()
for (const link of links) {
  if (!children.has(link.source)) children.set(link.source, [])
  children.get(link.source).push(link)
}

const root = nodes
  .filter(node => node.flags & 4)
  .sort((a, b) => b.visits - a.visits)[0]

const selectedId = ref(root.id)
const trail = ref([])
const minVisits = ref(data.meta.min_visits)
const sortMode = ref('visits')

const selected = computed(() => nodeById.get(selectedId.value))
const moves = computed(() =>
  (children.get(selectedId.value) || [])
    .slice()
    .sort((a, b) => (nodeById.get(b.target)?.score ?? 0) - (nodeById.get(a.target)?.score ?? 0))
)
const lastMove = computed(() => trail.value.length ? trail.value[trail.value.length - 1].uci : '')

const GLYPHS = {
  K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙',
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟'
}

const squares = computed(() => {
  const rows = selected.value.fen.split(' ')[0].split('/')
  const result = []
  rows.forEach((row, rowIndex) => {
    let file = 0
    for (const ch of row) {
      if (/\d/.test(ch)) {
        const empty = Number(ch)
        for (let i = 0; i < empty; i += 1) {
          result.push({
            file: file + i,
            rank: 8 - rowIndex,
            glyph: '',
            side: ''
          })
        }
        file += empty
      } else {
        result.push({
          file,
          rank: 8 - rowIndex,
          glyph: GLYPHS[ch] || ch,
          side: ch === ch.toUpperCase() ? 'white' : 'black'
        })
        file += 1
      }
    }
  })
  return result
})

const highlight = computed(() => {
  if (!lastMove.value || lastMove.value.length < 4) return new Set()
  const fileIndex = c => c.charCodeAt(0) - 97
  const rankIndex = c => Number(c) - 1
  const uci = lastMove.value
  return new Set([
    `${fileIndex(uci[0])}-${rankIndex(uci[1])}`,
    `${fileIndex(uci[2])}-${rankIndex(uci[3])}`
  ])
})

const scoreColor = value => (value > 0.02 ? '#b91c1c' : value < -0.02 ? '#1e40af' : '#6b7280')
const pct = value => `${(value * 100).toFixed(1)}%`

const distribution = computed(() => {
  const count = 20
  const bins = Array.from({ length: count }, (_, i) => ({
    lo: -1 + i * 0.1,
    hi: -1 + (i + 1) * 0.1,
    n: 0,
    terminal: 0
  }))
  for (const node of nodes) {
    if (node.visits < minVisits.value) continue
    const index = Math.max(0, Math.min(count - 1, Math.floor((node.score + 1) * 10)))
    bins[index].n += 1
    if (node.flags & 1) bins[index].terminal += 1
  }
  const max = Math.max(1, ...bins.map(bin => bin.n))
  return bins.map(bin => ({ ...bin, height: (bin.n / max) * 100 }))
})

const topList = computed(() => {
  const list = nodes.filter(node => node.visits >= minVisits.value)
  list.sort((a, b) =>
    sortMode.value === 'visits'
      ? b.visits - a.visits || b.score - a.score
      : b.score - a.score || b.visits - a.visits
  )
  return list.slice(0, 14)
})

const flagText = computed(() => {
  const flags = []
  if (selected.value.flags & 1) flags.push('有终局记录')
  if (selected.value.flags & 2) flags.push('删失局面')
  if (selected.value.flags & 4) flags.push('初始局面')
  if (selected.value.flags & 8) flags.push('低支持度')
  return flags.length ? flags.join(' · ') : '常规局面'
})

function pickMove(link) {
  trail.value.push({ id: selectedId.value, uci: link.uci })
  selectedId.value = link.target
}

function jumpTo(node) {
  trail.value = []
  selectedId.value = node.id
}

function goBack() {
  const last = trail.value.pop()
  if (last) selectedId.value = last.id
}
</script>

<template>
  <header class="header">
    <div>
      <p class="eyebrow">CHESS GRAPH · STAGE 03</p>
      <h1>局面评分 · 图上的路径积分</h1>
      <p class="subtitle">把对局看成图上的随机游走，沿所有可见路径把终局回报反向传播到每个局面。</p>
    </div>
    <div class="meta">
      <span><b>{{ data.meta.games.toLocaleString() }}</b> 局</span>
      <span><b>{{ data.meta.positions.toLocaleString() }}</b> 局面</span>
      <span><b>{{ data.meta.transitions.toLocaleString() }}</b> 走法边</span>
      <span><b>{{ data.meta.iterations }}</b> 次迭代</span>
    </div>
  </header>

  <main class="layout">
    <section class="card board-card">
      <div class="card-head">
        <h2>当前局面</h2>
        <span class="tag">{{ selected.fen.split(' ')[1] === 'w' ? '白方行棋' : '黑方行棋' }}</span>
      </div>
      <div class="board">
        <div
          v-for="sq in squares"
          :key="`${sq.file}-${sq.rank}`"
          class="square"
          :class="[
            (sq.file + sq.rank) % 2 ? 'dark' : 'light',
            { marked: highlight.has(`${sq.file}-${sq.rank}`) }
          ]"
        >
          <span :class="sq.side">{{ sq.glyph }}</span>
        </div>
      </div>
      <div class="fen">{{ selected.fen }}</div>
      <div class="board-actions">
        <button :disabled="!trail.length" @click="goBack">← 上一步</button>
        <span>路径深度 {{ trail.length }}</span>
        <span class="flag">{{ flagText }}</span>
      </div>
    </section>

    <section class="stack">
      <div class="card score-card">
        <div class="card-head">
          <h2>评分</h2>
          <span class="tag">白方视角</span>
        </div>
        <div class="score-line">
          <div class="score-value" :style="{ color: scoreColor(selected.score) }">
            {{ selected.score > 0 ? '+' : '' }}{{ selected.score.toFixed(3) }}
          </div>
          <div class="score-note">
            <div>访问 {{ selected.visits.toLocaleString() }} 次 · 第 {{ selected.ply }} 步</div>
            <div>期望剩余 {{ selected.ev.toFixed(1) }} 步</div>
          </div>
        </div>
        <div class="bar-row">
          <span>白胜</span>
          <div class="bar-track"><div class="bar white" :style="{ width: pct(selected.pw) }"></div></div>
          <b>{{ pct(selected.pw) }}</b>
        </div>
        <div class="bar-row">
          <span>和棋</span>
          <div class="bar-track"><div class="bar draw" :style="{ width: pct(selected.pd) }"></div></div>
          <b>{{ pct(selected.pd) }}</b>
        </div>
        <div class="bar-row">
          <span>黑胜</span>
          <div class="bar-track"><div class="bar black" :style="{ width: pct(selected.pb) }"></div></div>
          <b>{{ pct(selected.pb) }}</b>
        </div>
      </div>

      <div class="card moves-card">
        <div class="card-head">
          <h2>候选走法</h2>
          <span class="tag">{{ moves.length }} 条可见走法</span>
        </div>
        <table>
          <thead>
            <tr><th>走法</th><th>走法占比</th><th>后继评分</th><th>后继访问</th></tr>
          </thead>
          <tbody>
            <tr v-for="link in moves" :key="link.target" @click="pickMove(link)">
              <td class="move">{{ link.san }}</td>
              <td>{{ pct(link.prob) }}</td>
              <td :style="{ color: scoreColor(nodeById.get(link.target).score) }">
                {{ nodeById.get(link.target).score > 0 ? '+' : '' }}{{ nodeById.get(link.target).score.toFixed(3) }}
              </td>
              <td>{{ nodeById.get(link.target).visits }}</td>
            </tr>
            <tr v-if="!moves.length">
              <td colspan="4" class="empty">该局面在当前数据中没有后续走法</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="stack">
      <div class="card dist-card">
        <div class="card-head">
          <h2>评分分布</h2>
          <label class="filter">
            访问 ≥
            <select v-model.number="minVisits">
              <option :value="1">1</option>
              <option :value="2">2</option>
              <option :value="5">5</option>
              <option :value="10">10</option>
              <option :value="20">20</option>
            </select>
          </label>
        </div>
        <svg class="chart" viewBox="0 0 320 150" role="img" aria-label="评分分布柱状图">
          <line x1="16" y1="130" x2="310" y2="130" stroke="#cfc9bd" stroke-width="1" />
          <line x1="163" y1="8" x2="163" y2="134" stroke="#cfc9bd" stroke-width="1" stroke-dasharray="3 3" />
          <rect
            v-for="(bin, i) in distribution"
            :key="i"
            :x="16 + i * 14.5"
            :y="130 - bin.height"
            width="12"
            :height="Math.max(bin.height, 0.6)"
            :fill="bin.lo + 0.05 >= 0 ? '#d97757' : '#6b8fb8'"
            opacity="0.85"
          >
            <title>{{ bin.lo.toFixed(1) }} ~ {{ bin.hi.toFixed(1) }}：{{ bin.n }} 个局面</title>
          </rect>
          <text x="16" y="146" font-size="10" fill="#8a8578">-1</text>
          <text x="158" y="146" font-size="10" fill="#8a8578">0</text>
          <text x="296" y="146" font-size="10" fill="#8a8578">+1</text>
        </svg>
      </div>

      <div class="card list-card">
        <div class="card-head">
          <h2>高频局面</h2>
          <select v-model="sortMode" class="sort">
            <option value="visits">按访问</option>
            <option value="score">按评分</option>
          </select>
        </div>
        <ul>
          <li v-for="node in topList" :key="node.id" @click="jumpTo(node)">
            <span class="list-score" :style="{ color: scoreColor(node.score) }">
              {{ node.score > 0 ? '+' : '' }}{{ node.score.toFixed(2) }}
            </span>
            <span class="list-fen">{{ node.fen.split(' ')[0].slice(0, 26) }}…</span>
            <span class="list-visits">{{ node.visits }}</span>
          </li>
        </ul>
      </div>
    </section>
  </main>
</template>

<style scoped>
.header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24px;
  margin-bottom: 22px;
  flex-wrap: wrap;
}
.eyebrow { font-size: 11px; letter-spacing: 0.18em; color: #9a8c79; font-weight: 700; }
h1 { font-size: 26px; letter-spacing: 0.02em; margin: 6px 0 6px; }
.subtitle { font-size: 13px; color: #746e63; }
.meta { display: flex; gap: 18px; font-size: 12px; color: #746e63; }
.meta b { font-size: 16px; color: #2f2c27; }

.layout { display: grid; grid-template-columns: 340px minmax(380px, 1fr) 330px; gap: 18px; align-items: start; }
.stack { display: flex; flex-direction: column; gap: 18px; }
.card {
  background: rgba(255, 255, 255, 0.93);
  border: 1px solid rgba(255, 255, 255, 0.95);
  border-radius: 18px;
  padding: 18px;
  box-shadow: 0 12px 40px rgba(60, 55, 45, 0.09);
}
.card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
.card h2 { font-size: 14px; font-weight: 700; }
.tag { font-size: 11px; color: #8a8578; background: #f2efe9; border-radius: 20px; padding: 4px 10px; }

.board { display: grid; grid-template-columns: repeat(8, 1fr); border: 2px solid #d6d0c4; border-radius: 4px; overflow: hidden; }
.square { aspect-ratio: 1; display: flex; align-items: center; justify-content: center; font-size: 28px; }
.square.light { background: #eee8dd; }
.square.dark { background: #9ba88f; }
.square.marked { box-shadow: inset 0 0 0 3px #d97706; }
.square .white { color: #fbfaf6; text-shadow: 0 1px 2px #4a463f, 0 -1px 2px #4a463f; }
.square .black { color: #26231f; text-shadow: 0 1px 1px rgba(255,255,255,0.45); }
.fen { font: 10px/1.6 ui-monospace, SFMono-Regular, Consolas, monospace; color: #8a8578; word-break: break-all; margin-top: 12px; }
.board-actions { display: flex; align-items: center; gap: 10px; margin-top: 10px; font-size: 11px; color: #8a8578; flex-wrap: wrap; }
.board-actions button { border: 1px solid #d8d2c6; background: #fff; border-radius: 8px; padding: 5px 10px; cursor: pointer; font-size: 11px; }
.board-actions button:disabled { opacity: 0.4; cursor: default; }
.flag { margin-left: auto; }

.score-line { display: flex; align-items: center; gap: 20px; margin-bottom: 14px; }
.score-value { font-size: 40px; font-weight: 700; font-variant-numeric: tabular-nums; }
.score-note { font-size: 12px; color: #746e63; line-height: 1.7; }
.bar-row { display: grid; grid-template-columns: 38px 1fr 52px; align-items: center; gap: 10px; font-size: 12px; margin: 7px 0; }
.bar-track { background: #ece8e0; border-radius: 6px; height: 9px; overflow: hidden; }
.bar { height: 100%; border-radius: 6px; }
.bar.white { background: #c2413c; }
.bar.draw { background: #b9b2a5; }
.bar.black { background: #3b65a7; }

table { width: 100%; border-collapse: collapse; font-size: 12px; }
th { text-align: left; color: #9a9385; font-weight: 500; padding: 6px 4px; border-bottom: 1px solid #ece8e0; }
td { padding: 7px 4px; border-bottom: 1px solid #f2efe9; }
tbody tr { cursor: pointer; }
tbody tr:hover { background: #f7f4ee; }
.move { font-weight: 700; font-size: 14px; }
.empty { text-align: center; color: #9a9385; cursor: default; }

.filter, .sort { font-size: 11px; color: #746e63; }
select { border: 1px solid #d8d2c6; border-radius: 8px; background: #fff; padding: 4px 8px; font-size: 11px; }
.chart { width: 100%; height: auto; }
ul { list-style: none; max-height: 280px; overflow: auto; }
li { display: grid; grid-template-columns: 52px 1fr 46px; gap: 8px; align-items: center; font-size: 11px; padding: 7px 2px; border-bottom: 1px solid #f2efe9; cursor: pointer; }
li:hover { background: #f7f4ee; }
.list-score { font-weight: 700; font-variant-numeric: tabular-nums; }
.list-fen { color: #8a8578; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list-visits { text-align: right; color: #746e63; }

@media (max-width: 1180px) {
  .layout { grid-template-columns: 320px 1fr; }
  .layout > section:last-child { grid-column: 1 / -1; flex-direction: row; }
  .layout > section:last-child > .card { flex: 1; }
}
@media (max-width: 760px) {
  body { padding: 16px; }
  .layout { grid-template-columns: 1fr; }
  .layout > section:last-child { flex-direction: column; }
  .meta { gap: 10px; }
}
</style>
