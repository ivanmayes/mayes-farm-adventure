import * as THREE from 'three'
import { mulberry32 } from './geometry'

/**
 * Small procedural canvas textures. Everything in phase 1 is generated in code
 * so the repo has no binary art yet; swap these for real textures later.
 */

function canvasTexture(size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void, repeat = true) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  draw(ctx, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  return tex
}

/** Grey-ish speckle used to multiply over ground colours so close-ups aren't flat. */
export function makeGroundDetailTexture() {
  return canvasTexture(256, (ctx, s) => {
    const rand = mulberry32(7)
    ctx.fillStyle = '#e8e8e8'
    ctx.fillRect(0, 0, s, s)
    for (let i = 0; i < 9000; i++) {
      const v = 170 + Math.floor(rand() * 85)
      ctx.fillStyle = `rgb(${v},${v},${v})`
      const w = 1 + rand() * 2
      ctx.fillRect(rand() * s, rand() * s, w, w * (1 + rand() * 3))
    }
  })
}

const cropStyles: Record<string, { base: string; row: string; rowFrac: number; speckle: string[] }> = {
  corn: { base: '#5a4630', row: '#3f6b25', rowFrac: 0.55, speckle: ['#4f7d2c', '#355a1d'] },
  soy: { base: '#5e4a33', row: '#5c8a2e', rowFrac: 0.6, speckle: ['#6f9c3a', '#4d7726'] },
  wheat: { base: '#c9a95a', row: '#d8bb6a', rowFrac: 0.5, speckle: ['#b8964a', '#e3c97c'] },
  hay: { base: '#7f9a45', row: '#a3b560', rowFrac: 0.25, speckle: ['#8fa852', '#6d8a3a'] },
  plowed: { base: '#5b4129', row: '#3e2b1a', rowFrac: 0.45, speckle: ['#6a4d31', '#4a3420'] },
  pasture: { base: '#5f8a35', row: '#5f8a35', rowFrac: 0, speckle: ['#6e9a3e', '#527a2d', '#7aa146'] },
}

/**
 * One tile = one crop row across (u) by some length along (v).
 * The field geometry sets UVs so u counts rows.
 */
export function makeCropTexture(crop: string) {
  const style = cropStyles[crop] ?? cropStyles.pasture
  return canvasTexture(128, (ctx, s) => {
    const rand = mulberry32(crop.length * 97)
    ctx.fillStyle = style.base
    ctx.fillRect(0, 0, s, s)
    if (style.rowFrac > 0) {
      const w = s * style.rowFrac
      const g = ctx.createLinearGradient((s - w) / 2, 0, (s + w) / 2, 0)
      g.addColorStop(0, style.base)
      g.addColorStop(0.3, style.row)
      g.addColorStop(0.7, style.row)
      g.addColorStop(1, style.base)
      ctx.fillStyle = g
      ctx.fillRect((s - w) / 2, 0, w, s)
    }
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = style.speckle[Math.floor(rand() * style.speckle.length)]
      ctx.globalAlpha = 0.5
      ctx.fillRect(rand() * s, rand() * s, 1 + rand() * 2, 2 + rand() * 4)
    }
    ctx.globalAlpha = 1
  })
}

/** Corrugated metal stripes for sheds and grain bins. */
export function makeCorrugatedTexture(color = '#b9bec4') {
  return canvasTexture(64, (ctx, s) => {
    const c = new THREE.Color(color)
    for (let x = 0; x < s; x++) {
      const k = 0.82 + 0.18 * Math.sin((x / s) * Math.PI * 8)
      ctx.fillStyle = `rgb(${(c.r * 255 * k) | 0},${(c.g * 255 * k) | 0},${(c.b * 255 * k) | 0})`
      ctx.fillRect(x, 0, 1, s)
    }
  })
}

/** Vertical board siding for the barn. */
export function makeBoardTexture(color = '#9b2d24') {
  return canvasTexture(128, (ctx, s) => {
    const rand = mulberry32(3)
    const c = new THREE.Color(color)
    const boards = 8
    for (let b = 0; b < boards; b++) {
      const k = 0.88 + rand() * 0.14
      ctx.fillStyle = `rgb(${(c.r * 255 * k) | 0},${(c.g * 255 * k) | 0},${(c.b * 255 * k) | 0})`
      ctx.fillRect((b * s) / boards, 0, s / boards, s)
      ctx.fillStyle = 'rgba(0,0,0,0.35)'
      ctx.fillRect((b * s) / boards, 0, 1.5, s)
    }
  })
}

/** Horizontal lap siding for the farmhouse. */
export function makeSidingTexture(color = '#f1ede3') {
  return canvasTexture(64, (ctx, s) => {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, s, s)
    for (let y = 0; y < s; y += 8) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)'
      ctx.fillRect(0, y, s, 1.5)
    }
  })
}

/**
 * Weathered poured concrete for the low-water crossings, tiling every 4 m: blotchy grey,
 * fine aggregate speckle, broom lines across the slab and a few hairline cracks.
 */
export function makeConcreteTexture() {
  return canvasTexture(256, (ctx, s) => {
    const rand = mulberry32(41)
    ctx.fillStyle = '#a19c92'
    ctx.fillRect(0, 0, s, s)
    // Blotches (drawn wrapped so the tile repeats without seams).
    for (let i = 0; i < 70; i++) {
      const x = rand() * s, y = rand() * s, r = 10 + rand() * 40
      const dark = rand() < 0.5
      for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
        const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r)
        g.addColorStop(0, dark ? 'rgba(60,58,50,0.16)' : 'rgba(225,220,205,0.14)')
        g.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = g
        ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2)
      }
    }
    // Broom lines across the slab (along v).
    for (let y = 0; y < s; y += 2) {
      ctx.fillStyle = `rgba(40,38,32,${0.03 + rand() * 0.05})`
      ctx.fillRect(0, y, s, 1)
    }
    // Aggregate speckle.
    for (let i = 0; i < 2600; i++) {
      const v = rand() < 0.5 ? 70 + rand() * 40 : 190 + rand() * 50
      ctx.fillStyle = `rgba(${v | 0},${(v * 0.97) | 0},${(v * 0.9) | 0},0.55)`
      ctx.fillRect(rand() * s, rand() * s, 1 + rand() * 1.5, 1 + rand() * 1.5)
    }
    // Hairline cracks.
    ctx.strokeStyle = 'rgba(45,42,36,0.55)'
    ctx.lineWidth = 1
    for (let i = 0; i < 4; i++) {
      let x = rand() * s, y = rand() * s
      ctx.beginPath()
      ctx.moveTo(x, y)
      for (let k = 0; k < 9; k++) { x += (rand() - 0.5) * 30; y += (rand() - 0.3) * 22; ctx.lineTo(x, y) }
      ctx.stroke()
    }
  })
}
