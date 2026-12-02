<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { ChessScene } from './chess/ChessScene.js'
import { gameList } from './chess/gameEngine.js'
import { videoApi } from './videoApi.js'

const canvasRef = ref(null)
const currentMaterial = ref('wood')
const selected = ref(null)
const currentGameId = ref('')
const gameInfo = ref(null)
let chessScene = null

const materialOptions = [
  { key: 'wood', name: '木头', desc: '温润木纹 · 哑光质感', color: '#b8814a' },
  { key: 'stone', name: '石头', desc: '天然石纹 · 细腻颗粒', color: '#9a968c' },
  { key: 'glass', name: '玻璃', desc: '通透折射 · 清亮高光', color: '#9fc4d6' }
]

const glyphs = {
  white: { king: '♔', queen: '♕', rook: '♖', bishop: '♗', knight: '♘', pawn: '♙' },
  black: { king: '♚', queen: '♛', rook: '♜', bishop: '♝', knight: '♞', pawn: '♟' }
}

const gameOptions = [
  { id: '', name: '标准初始布局' },
  ...gameList.map(game => ({ id: game.id, name: `${game.name} · ${game.english}` }))
]

const stopwatch = ref('00:00.00')
const isRunning = ref(false)
let elapsed = 0
let lastTick = 0
let timerId = null

function formatTime(ms) {
  const centiseconds = Math.floor(ms / 10)
  const cs = centiseconds % 100
  const seconds = Math.floor(centiseconds / 100)
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0')
  const ss = String(seconds % 60).padStart(2, '0')
  return `${mm}:${ss}.${String(cs).padStart(2, '0')}`
}

function toggleStopwatch() {
  if (isRunning.value) {
    elapsed += performance.now() - lastTick
    clearInterval(timerId)
    timerId = null
    isRunning.value = false
    stopwatch.value = formatTime(elapsed)
    return
  }
  lastTick = performance.now()
  isRunning.value = true
  timerId = setInterval(() => {
    stopwatch.value = formatTime(elapsed + (performance.now() - lastTick))
  }, 33)
}

function resetStopwatch() {
  if (timerId) clearInterval(timerId)
  timerId = null
  elapsed = 0
  isRunning.value = false
  stopwatch.value = '00:00.00'
}

// 视频模式：外部按帧设定秒表显示，真实计时停用
function setStopwatchMs(ms, running = true) {
  if (timerId) clearInterval(timerId)
  timerId = null
  elapsed = ms
  lastTick = performance.now()
  isRunning.value = running
  stopwatch.value = formatTime(ms)
}

onMounted(() => {
  const isVideo = new URLSearchParams(window.location.search).has('video')
  chessScene = new ChessScene(canvasRef.value, {
    preserveDrawingBuffer: isVideo,
    onSelect: info => {
      selected.value = info
    }
  })
  chessScene.setMaterial('wood')

  videoApi.attach({
    scene: chessScene,
    chooseMaterial,
    chooseGame,
    setStopwatchMs
  })

  const params = new URLSearchParams(window.location.search)

  const requestedMaterial = params.get('material')
  if (requestedMaterial && materialOptions.some(item => item.key === requestedMaterial)) {
    currentMaterial.value = requestedMaterial
    chessScene.setMaterial(requestedMaterial)
  }

  const requestedGame = params.get('game')
  if (requestedGame) {
    const game = gameList.find(item => item.id === requestedGame)
    if (game) {
      currentGameId.value = game.id
      const stats = chessScene.loadGame(game)
      gameInfo.value = { ...game, ...stats }
    }
  }
})

onBeforeUnmount(() => {
  if (timerId) clearInterval(timerId)
  chessScene?.dispose()
})

function chooseMaterial(key) {
  currentMaterial.value = key
  chessScene?.setMaterial(key)
}

function chooseGame(id) {
  currentGameId.value = id
  if (!id) {
    chessScene?.resetToInitial()
    gameInfo.value = null
    return
  }
  const game = gameList.find(item => item.id === id)
  if (!game) return
  const stats = chessScene?.loadGame(game)
  gameInfo.value = { ...game, ...stats }
}

function resetView() {
  chessScene?.resetView()
}
</script>

<template>
  <div class="app-shell">
    <canvas ref="canvasRef" class="scene"></canvas>

    <header class="brand">
      <div class="brand-mark">♞</div>
      <div>
        <h1>国际象棋 · 对局与材质</h1>
        <p>CHESS GAME &amp; MATERIAL SHOWCASE</p>
      </div>
    </header>

    <aside class="control-panel">
      <section>
        <div class="section-head">
          <span class="section-index">01</span>
          <h2>对局库</h2>
        </div>
        <select
          class="game-select"
          v-model="currentGameId"
          @change="chooseGame(currentGameId)"
        >
          <option v-for="option in gameOptions" :key="option.id" :value="option.id">
            {{ option.name }}
          </option>
        </select>
        <div v-if="gameInfo" class="game-info">
          <div class="game-players">
            {{ gameInfo.white }} <span>vs</span> {{ gameInfo.black }}
          </div>
          <div class="game-meta">{{ gameInfo.event }} · {{ gameInfo.result }}</div>
          <div class="game-stats">
            <span><b>{{ gameInfo.moveCount }}</b> 回合</span>
            <span><b>{{ gameInfo.captureCount }}</b> 次吃子</span>
          </div>
          <p class="game-note">{{ gameInfo.note }}</p>
        </div>
        <div v-else class="game-info empty">
          选择对局后，棋盘还原到该对局结束时的局面
        </div>
      </section>

      <section>
        <div class="section-head">
          <span class="section-index">02</span>
          <h2>棋子材质</h2>
        </div>
        <div class="material-list">
          <button
            v-for="option in materialOptions"
            :key="option.key"
            class="material-item"
            :class="{ active: currentMaterial === option.key }"
            @click="chooseMaterial(option.key)"
          >
            <span class="swatch" :style="{ background: option.color }"></span>
            <span class="material-text">
              <strong>{{ option.name }}</strong>
              <small>{{ option.desc }}</small>
            </span>
            <span v-if="currentMaterial === option.key" class="check">✓</span>
          </button>
        </div>
      </section>

      <section>
        <div class="section-head">
          <span class="section-index">03</span>
          <h2>棋盘材质</h2>
        </div>
        <div class="board-card">
          <span class="board-swatch"></span>
          <div>
            <strong>天然石材</strong>
            <small>固定材质 · 深浅双色石面</small>
          </div>
        </div>
      </section>

      <section>
        <div class="section-head">
          <span class="section-index">04</span>
          <h2>当前选中</h2>
        </div>
        <div class="selection-card" :class="{ empty: !selected }">
          <template v-if="selected">
            <span class="piece-glyph">{{ glyphs[selected.side][selected.type] }}</span>
            <div>
              <strong>{{ selected.sideName }}{{ selected.name }}</strong>
              <small>{{ selected.type.toUpperCase() }}</small>
            </div>
          </template>
          <span v-else class="empty-text">点击棋子查看详情</span>
        </div>
      </section>

      <button class="reset-btn" @click="resetView">
        <span>↺</span> 重置视角
      </button>
    </aside>

    <div class="stopwatch-widget">
      <div class="widget-label">秒表 · STOPWATCH</div>
      <div class="stopwatch-card">
        <div class="stopwatch-time" :class="{ running: isRunning }">
          {{ stopwatch }}
        </div>
        <div class="stopwatch-actions">
          <button class="stopwatch-primary" @click="toggleStopwatch">
            {{ isRunning ? '暂停' : '开始' }}
          </button>
          <button @click="resetStopwatch">复位</button>
        </div>
      </div>
    </div>

    <footer class="hint">
      <span>拖拽旋转</span><i></i><span>滚轮缩放</span><i></i><span>点击棋子选中</span>
    </footer>
  </div>
</template>
