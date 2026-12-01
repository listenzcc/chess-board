import * as THREE from 'three'

function makeWoodTexture() {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#c9a06a'
  ctx.fillRect(0, 0, size, size)

  for (let i = 0; i < 260; i++) {
    const y0 = Math.random() * size
    const amp = 2 + Math.random() * 12
    const freq = 0.006 + Math.random() * 0.018
    const phase = Math.random() * Math.PI * 2
    ctx.beginPath()
    for (let x = 0; x <= size; x += 6) {
      const y = y0 + Math.sin(x * freq + phase) * amp
      if (x === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    const r = 90 + Math.floor(Math.random() * 45)
    const g = 55 + Math.floor(Math.random() * 30)
    const b = 25 + Math.floor(Math.random() * 20)
    const a = 0.03 + Math.random() * 0.10
    ctx.strokeStyle = `rgba(${r},${g},${b},${a})`
    ctx.lineWidth = 0.5 + Math.random() * 2.5
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.repeat.set(2, 2)
  tex.anisotropy = 8
  return tex
}

function makeStoneTexture() {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#dcdad3'
  ctx.fillRect(0, 0, size, size)

  const img = ctx.getImageData(0, 0, size, size)
  const data = img.data
  for (let i = 0; i < data.length; i += 4) {
    const n = (Math.random() - 0.5) * 34
    data[i] += n
    data[i + 1] += n
    data[i + 2] += n
  }
  ctx.putImageData(img, 0, 0)

  for (let i = 0; i < 900; i++) {
    const x = Math.random() * size
    const y = Math.random() * size
    const r = 0.4 + Math.random() * 2.2
    ctx.fillStyle = Math.random() > 0.5
      ? `rgba(110,108,100,${0.10 + Math.random() * 0.18})`
      : `rgba(255,255,255,${0.15 + Math.random() * 0.25})`
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.repeat.set(2, 2)
  tex.anisotropy = 8
  return tex
}

export function createMaterialSet(envMap) {
  const woodTex = makeWoodTexture()
  const stoneTex = makeStoneTexture()

  const standard = opts => new THREE.MeshStandardMaterial({
    envMap,
    envMapIntensity: 0.75,
    ...opts
  })

  const physical = opts => new THREE.MeshPhysicalMaterial({
    metalness: 0,
    envMap,
    ...opts
  })

  return {
    wood: {
      white: standard({ map: woodTex, color: 0xffffff, roughness: 0.60 }),
      black: standard({ map: woodTex, color: 0x624027, roughness: 0.64 })
    },
    stone: {
      white: standard({ map: stoneTex, color: 0xf2f0ea, roughness: 0.88 }),
      black: standard({ map: stoneTex, color: 0x4c4b4e, roughness: 0.90 })
    },
    glass: {
      white: physical({
        color: 0xffffff,
        roughness: 0.04,
        transmission: 1,
        thickness: 0.9,
        ior: 1.5,
        envMapIntensity: 1.4,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
        transparent: true,
        side: THREE.DoubleSide
      }),
      black: physical({
        color: 0x7a6699,
        roughness: 0.07,
        transmission: 0.9,
        thickness: 1.2,
        ior: 1.5,
        envMapIntensity: 1.4,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        transparent: true,
        side: THREE.DoubleSide
      })
    },
    boardLight: standard({ map: stoneTex, color: 0xe8e4da, roughness: 0.92 }),
    boardDark: standard({ map: stoneTex, color: 0x7f7869, roughness: 0.92 }),
    boardFrame: standard({ map: stoneTex, color: 0xb4ac9b, roughness: 0.86 }),
    ground: standard({ color: 0xeeece6, roughness: 1.0, envMapIntensity: 0.2 })
  }
}
