// 视频驱动接口：供外部（视频舞台页 / CDP 脚本）确定性地驱动应用状态。
// 通过 window.__chessVideo 暴露。所有方法均为同步、幂等，便于逐帧离线渲染。
import * as THREE from 'three'

const DEG = Math.PI / 180

export const videoApi = {
  ready: false,
  scene: null,
  hooks: null,

  attach({ scene, chooseMaterial, chooseGame, setStopwatchMs }) {
    this.scene = scene
    this.hooks = { chooseMaterial, chooseGame, setStopwatchMs }
    // 视频模式：
    // - 关闭阻尼；相机位置完全由 setCamera 决定（lookAt），不经过 OrbitControls
    // - 渲染循环保留（负责绘制 Vue 的 DOM 更新），但跳过 controls.update()，
    //   避免残留状态改写机位；渲染内容与 renderOnce 一致，无闪烁
    scene.controls.enableDamping = false
    cancelAnimationFrame(scene._raf)
    const s = scene
    s._tick = () => {
      if (s._disposed) return
      s._raf = requestAnimationFrame(s._tick)
      s.renderer.render(s.scene, s.camera)
    }
    s._raf = requestAnimationFrame(s._tick)
    this.ready = true
  },

  // azimuth: 水平方位角（度，0 = 默认机位，在黑方一侧）
  // polar:   相对竖直轴的极角（度，越小越俯视）
  // distance: 相机到目标点距离
  // target:  [x, y, z] 观察目标点
  setCamera({ azimuth = 0, polar = 51, distance = 16, target = [0, 0.35, 0] } = {}) {
    const s = this.scene
    if (!s) return
    const phi = Math.min(Math.max(polar, 2), 87) * DEG
    const theta = azimuth * DEG
    const t = new THREE.Vector3(target[0], target[1], target[2])
    const offset = new THREE.Vector3(
      Math.sin(phi) * Math.sin(theta),
      Math.cos(phi),
      Math.sin(phi) * Math.cos(theta)
    ).multiplyScalar(distance)
    s.camera.position.copy(t).add(offset)
    // 不再调用 controls.update()：避免 OrbitControls 依据残留阻尼/缩放状态
    // 重写相机位置，保证同一 t 一定得到同一机位。
    s.controls.target.copy(t)
    s.camera.lookAt(t)
  },

  setMaterial(key) {
    this.hooks?.chooseMaterial?.(key)
  },

  setGame(id) {
    this.hooks?.chooseGame?.(id)
  },

  // square 形如 'g1'；找不到时清除选中
  selectAt(square) {
    const s = this.scene
    if (!s) return
    const FILES = 'abcdefgh'
    const col = FILES.indexOf(square[0])
    const row = Number(square[1]) - 1
    const piece = s.pieces.find(
      p => p.mesh.userData.col === col && p.mesh.userData.row === row
    )
    if (piece) s.selectPiece(piece)
    else s.clearSelection()
  },

  clearSelection() {
    this.scene?.clearSelection()
  },

  // 直接设定秒表显示（毫秒），并停掉真实计时
  stopwatch(ms) {
    this.hooks?.setStopwatchMs?.(ms, true)
  },

  // 复位秒表显示
  stopwatchReset() {
    this.hooks?.setStopwatchMs?.(0, false)
  },

  // 同步渲染一帧（离线逐帧捕获用，不依赖 rAF）
  renderOnce() {
    const s = this.scene
    if (!s) return false
    s.renderer.render(s.scene, s.camera)
    return true
  }
}

if (typeof window !== 'undefined') {
  window.__chessVideo = videoApi
}
