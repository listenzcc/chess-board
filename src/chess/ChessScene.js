import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { createMaterialSet } from './materials.js'
import { createPieceGeometries, PIECE_NAMES } from './pieces.js'
import { createInitialBoard, boardToPlacements, replayGame } from './gameEngine.js'

export class ChessScene {
  constructor(canvas, options = {}) {
    this.canvas = canvas
    this.options = options
    this.pieces = []
    this.capturedMeshes = []
    this.currentMaterial = 'wood'
    this.selected = null
    this._disposed = false

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color('#efede7')

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100)
    this.defaultCameraPosition = new THREE.Vector3(0, 10.5, 12.5)
    this.defaultTarget = new THREE.Vector3(0, 0.35, 0)
    this.camera.position.copy(this.defaultCameraPosition)

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this.scene.environment = this.envMap

    this.setupLights()

    this.materials = createMaterialSet(this.envMap)
    this.geometries = createPieceGeometries()

    this.setupGround()
    this.createBoard()
    this.pieceGroup = new THREE.Group()
    this.capturedGroup = new THREE.Group()
    this.scene.add(this.pieceGroup)
    this.scene.add(this.capturedGroup)
    this.trayGeometry = new THREE.BoxGeometry(6.4, 0.12, 1.0)
    this.createSelectionRing()
    this.resetToInitial()

    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.07
    this.controls.minDistance = 5
    this.controls.maxDistance = 26
    this.controls.maxPolarAngle = Math.PI / 2.05
    this.controls.target.copy(this.defaultTarget)
    this.controls.update()

    this.raycaster = new THREE.Raycaster()
    this.pointer = new THREE.Vector2()

    this._onResize = () => this.resize()
    this._onPointerDown = event => this.handlePointerDown(event)
    window.addEventListener('resize', this._onResize)
    this.canvas.addEventListener('pointerdown', this._onPointerDown)

    this.resize()
    this._tick = () => {
      if (this._disposed) return
      this._raf = requestAnimationFrame(this._tick)
      this.controls.update()
      this.renderer.render(this.scene, this.camera)
    }
    this._raf = requestAnimationFrame(this._tick)
  }

  setupLights() {
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.5))

    const key = new THREE.DirectionalLight(0xfff4e2, 2.6)
    key.position.set(6, 12, 7)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.camera.left = -9
    key.shadow.camera.right = 9
    key.shadow.camera.top = 9
    key.shadow.camera.bottom = -9
    key.shadow.camera.near = 0.5
    key.shadow.camera.far = 40
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.02
    this.scene.add(key)

    const fill = new THREE.DirectionalLight(0xdbe8ff, 0.9)
    fill.position.set(-7, 8, -6)
    this.scene.add(fill)

    const rim = new THREE.PointLight(0xffffff, 45, 28)
    rim.position.set(0, 7, -9)
    this.scene.add(rim)
  }

  setupGround() {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(30, 64),
      this.materials.ground
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.42
    ground.receiveShadow = true
    this.scene.add(ground)
  }

  createBoard() {
    const group = new THREE.Group()
    const cell = 1
    const size = 8

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(size + 0.9, 0.36, size + 0.9),
      this.materials.boardFrame
    )
    frame.position.y = -0.30
    frame.receiveShadow = true
    frame.castShadow = true
    group.add(frame)

    const squareGeo = new THREE.BoxGeometry(cell, 0.14, cell)
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const isLight = (row + col) % 2 === 0
        const square = new THREE.Mesh(
          squareGeo,
          isLight ? this.materials.boardLight : this.materials.boardDark
        )
        square.position.set((col - 3.5) * cell, -0.07, (row - 3.5) * cell)
        square.receiveShadow = true
        group.add(square)
      }
    }

    this.scene.add(group)
    this.boardGroup = group
  }

  clearPieceMeshes() {
    this.pieceGroup.clear()
    this.capturedGroup.clear()
    this.pieces = []
    this.capturedMeshes = []
  }

  addPiece(type, side, col, row, selectable = true) {
    const mesh = new THREE.Mesh(
      this.geometries[type],
      this.materials[this.currentMaterial][side]
    )
    mesh.position.set(col - 3.5, 0, row - 3.5)
    mesh.rotation.y = side === 'white' ? 0 : Math.PI
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData = { type, side, name: PIECE_NAMES[type], col, row }
    this.pieceGroup.add(mesh)
    if (selectable) this.pieces.push({ mesh, type, side })
    return mesh
  }

  buildCapturedTray(captures) {
    for (const side of ['white', 'black']) {
      const list = captures.filter(item => item.capturedBy === side)
      const z = side === 'white' ? -5.3 : 5.3

      const tray = new THREE.Mesh(this.trayGeometry, this.materials.boardFrame)
      tray.position.set(0, -0.48, z)
      tray.receiveShadow = true
      this.capturedGroup.add(tray)

      const spacing = 0.62
      const startX = -((list.length - 1) * spacing) / 2
      list.forEach((item, index) => {
        const mesh = new THREE.Mesh(
          this.geometries[item.type],
          this.materials[this.currentMaterial][item.side]
        )
        mesh.scale.setScalar(0.62)
        mesh.position.set(startX + index * spacing, -0.42, z)
        mesh.rotation.y = item.side === 'white' ? 0 : Math.PI
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.userData = { type: item.type, side: item.side, captured: true }
        this.capturedGroup.add(mesh)
        this.capturedMeshes.push(mesh)
      })
    }
  }

  resetToInitial() {
    this.clearPieceMeshes()
    const placements = boardToPlacements(createInitialBoard())
    for (const placement of placements) {
      this.addPiece(placement.type, placement.side, placement.col, placement.row)
    }
    this.clearSelection()
    this.renderer.render(this.scene, this.camera)
  }

  loadGame(game) {
    const { board, captures } = replayGame(game.moves)
    this.clearPieceMeshes()
    const placements = boardToPlacements(board)
    for (const placement of placements) {
      this.addPiece(placement.type, placement.side, placement.col, placement.row)
    }
    this.buildCapturedTray(captures)
    this.clearSelection()
    this.renderer.render(this.scene, this.camera)
    return {
      plyCount: game.moves.length,
      moveCount: Math.round(game.moves.length / 2),
      captureCount: captures.length
    }
  }

  createSelectionRing() {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.45, 48),
      new THREE.MeshBasicMaterial({
        color: 0xf0a83c,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
        depthWrite: false
      })
    )
    ring.rotation.x = -Math.PI / 2
    ring.visible = false
    this.scene.add(ring)
    this.selectionRing = ring
  }

  setMaterial(key) {
    if (!this.materials[key]) return
    this.currentMaterial = key
    for (const piece of this.pieces) {
      piece.mesh.material = this.materials[key][piece.side]
    }
    for (const mesh of this.capturedMeshes) {
      mesh.material = this.materials[key][mesh.userData.side]
    }
    this.renderer.render(this.scene, this.camera)
  }

  handlePointerDown(event) {
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)

    const hits = this.raycaster.intersectObjects(
      this.pieces.map(piece => piece.mesh),
      false
    )
    if (hits.length > 0) {
      const piece = this.pieces.find(p => p.mesh === hits[0].object)
      if (piece) this.selectPiece(piece)
    } else {
      this.clearSelection()
    }
  }

  selectPiece(piece) {
    this.selected = piece
    this.selectionRing.visible = true
    this.selectionRing.position.set(piece.mesh.position.x, 0.015, piece.mesh.position.z)
    this.options.onSelect?.({
      type: piece.type,
      side: piece.side,
      name: PIECE_NAMES[piece.type],
      sideName: piece.side === 'white' ? '白方' : '黑方'
    })
  }

  clearSelection() {
    this.selected = null
    this.selectionRing.visible = false
    this.options.onSelect?.(null)
  }

  resetView() {
    this.camera.position.copy(this.defaultCameraPosition)
    this.controls.target.copy(this.defaultTarget)
    this.controls.update()
    this.clearSelection()
  }

  resize() {
    const width = this.canvas.clientWidth || window.innerWidth
    const height = this.canvas.clientHeight || window.innerHeight
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  dispose() {
    this._disposed = true
    cancelAnimationFrame(this._raf)
    window.removeEventListener('resize', this._onResize)
    this.canvas.removeEventListener('pointerdown', this._onPointerDown)
    this.controls.dispose()

    Object.values(this.geometries).forEach(g => g.dispose())
    this.trayGeometry.dispose()
    Object.values(this.materials).forEach(entry => {
      if (entry.isMaterial) entry.dispose()
      else Object.values(entry).forEach(m => m.dispose())
    })
    this.selectionRing.geometry.dispose()
    this.selectionRing.material.dispose()
    this.boardGroup.children.forEach(child => child.geometry?.dispose())
    this.envMap.dispose()
    this.renderer.dispose()
  }
}
