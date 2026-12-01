import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const PIECE_NAMES = {
  king: '王',
  queen: '后',
  rook: '车',
  bishop: '象',
  knight: '马',
  pawn: '兵'
}

export const BACK_RANK = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook']

function lathe(points, segments = 48) {
  return new THREE.LatheGeometry(
    points.map(([r, h]) => new THREE.Vector2(r, h)),
    segments
  )
}

function baseGeometry() {
  return lathe([
    [0, 0], [0.30, 0], [0.34, 0.03], [0.34, 0.07],
    [0.30, 0.11], [0.27, 0.14], [0.26, 0.17], [0, 0.17]
  ])
}

function buildGeometry(type) {
  const parts = [baseGeometry()]

  switch (type) {
    case 'pawn':
      parts.push(lathe([
        [0, 0.17], [0.22, 0.17], [0.20, 0.27], [0.15, 0.50],
        [0.13, 0.60], [0.20, 0.66], [0.22, 0.72], [0.18, 0.79],
        [0.15, 0.84], [0.17, 0.90], [0.13, 0.96], [0, 0.98]
      ]))
      break

    case 'rook':
      parts.push(lathe([
        [0, 0.17], [0.26, 0.17], [0.24, 0.28], [0.21, 0.72],
        [0.27, 0.82], [0.30, 0.88], [0.30, 1.04], [0, 1.04]
      ]))
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4
        const block = new THREE.BoxGeometry(0.17, 0.17, 0.17)
        block.translate(Math.cos(a) * 0.235, 1.12, Math.sin(a) * 0.235)
        parts.push(block)
      }
      break

    case 'knight': {
      const s = new THREE.Shape()
      s.moveTo(-0.18, 0.17)
      s.lineTo(0.18, 0.17)
      s.lineTo(0.20, 0.32)
      s.lineTo(0.08, 0.50)
      s.lineTo(0.20, 0.68)
      s.lineTo(0.27, 0.88)
      s.lineTo(0.14, 0.84)
      s.lineTo(0.06, 0.94)
      s.lineTo(-0.06, 0.88)
      s.lineTo(-0.15, 0.72)
      s.lineTo(-0.11, 0.54)
      s.lineTo(-0.19, 0.36)
      s.closePath()
      const head = new THREE.ExtrudeGeometry(s, {
        depth: 0.26,
        bevelEnabled: true,
        bevelSize: 0.025,
        bevelThickness: 0.025,
        bevelSegments: 2,
        steps: 1,
        curveSegments: 8
      })
      head.translate(0, 0, -0.13)
      head.rotateY(Math.PI / 2)
      parts.push(head)
      break
    }

    case 'bishop':
      parts.push(lathe([
        [0, 0.17], [0.24, 0.17], [0.22, 0.30], [0.18, 0.52],
        [0.15, 0.74], [0.13, 0.88], [0.19, 0.94], [0.17, 1.00],
        [0.12, 1.06], [0.10, 1.14], [0.14, 1.20], [0.10, 1.26], [0, 1.28]
      ]))
      break

    case 'queen':
      parts.push(lathe([
        [0, 0.17], [0.26, 0.17], [0.24, 0.30], [0.20, 0.58],
        [0.18, 0.88], [0.24, 0.98], [0.26, 1.04], [0.20, 1.10],
        [0.22, 1.16], [0.16, 1.22], [0, 1.24]
      ]))
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3
        const ball = new THREE.SphereGeometry(0.055, 12, 8)
        ball.translate(Math.cos(a) * 0.20, 1.25, Math.sin(a) * 0.20)
        parts.push(ball)
      }
      {
        const top = new THREE.SphereGeometry(0.075, 16, 12)
        top.translate(0, 1.26, 0)
        parts.push(top)
      }
      break

    case 'king':
      parts.push(lathe([
        [0, 0.17], [0.26, 0.17], [0.24, 0.30], [0.20, 0.58],
        [0.18, 0.98], [0.24, 1.06], [0.26, 1.13], [0.20, 1.19], [0, 1.21]
      ]))
      {
        const vertical = new THREE.BoxGeometry(0.075, 0.30, 0.075)
        vertical.translate(0, 1.36, 0)
        const horizontal = new THREE.BoxGeometry(0.22, 0.075, 0.075)
        horizontal.translate(0, 1.39, 0)
        parts.push(vertical, horizontal)
      }
      break
  }

  const nonIndexed = parts.map(g => (g.index ? g.toNonIndexed() : g))
  return mergeGeometries(nonIndexed, false)
}

export function createPieceGeometries() {
  const types = ['pawn', 'rook', 'knight', 'bishop', 'queen', 'king']
  const result = {}
  for (const type of types) {
    result[type] = buildGeometry(type)
  }
  return result
}
