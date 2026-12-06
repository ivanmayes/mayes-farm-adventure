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

/** Gravel / dirt / asphalt for paths. */
/** Hay road: two bare-dirt tyre ruts with grass between and beside them (transparent there). */
function makeTrackTexture() {
  return canvasTexture(128, (ctx, s) => {
    const rand = mulberry32(41)
    ctx.clearRect(0, 0, s, s)
    for (const c of [0.27, 0.73]) {
      const g = ctx.createLinearGradient((c - 0.15) * s, 0, (c + 0.15) * s, 0)
      g.addColorStop(0, 'rgba(110,88,60,0)')
      g.addColorStop(0.3, 'rgba(110,88,60,0.85)')
      g.addColorStop(0.5, 'rgba(98,76,52,0.95)')
      g.addColorStop(0.7, 'rgba(110,88,60,0.85)')
      g.addColorStop(1, 'rgba(110,88,60,0)')
      ctx.fillStyle = g
      ctx.fillRect((c - 0.15) * s, 0, 0.3 * s, s)
    }
    // Pebbles and tread marks in the ruts, worn patches in the middle strip.
    for (let i = 0; i < 900; i++) {
      const c = rand() < 0.5 ? 0.27 : 0.73
      const x = (c + (rand() - 0.5) * 0.18) * s
      ctx.fillStyle = rand() < 0.5 ? 'rgba(80,62,42,0.6)' : 'rgba(150,128,96,0.6)'
      ctx.fillRect(x, rand() * s, 1 + rand() * 2, 1 + rand() * 2)
    }
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = 'rgba(115,95,65,0.35)'
      ctx.beginPath()
      ctx.ellipse((0.5 + (rand() - 0.5) * 0.12) * s, rand() * s, 2 + rand() * 4, 3 + rand() * 8, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  })
}

export function makePathTexture(kind: 'gravel' | 'dirt' | 'paved' | 'track') {
  if (kind === 'track') return makeTrackTexture()
  const palette = {
    gravel: ['#a59d8f', '#8c8579', '#bdb6a8', '#77716a'],
    dirt: ['#7a6045', '#6a5139', '#8a6e50', '#5c452f'],
    paved: ['#4a4a4c', '#424244', '#545457', '#3c3c3e'],
  }[kind]
  return canvasTexture(128, (ctx, s) => {
    const rand = mulberry32(kind.length * 13)
    ctx.fillStyle = palette[0]
    ctx.fillRect(0, 0, s, s)
    for (let i = 0; i < 3000; i++) {
      ctx.fillStyle = palette[1 + Math.floor(rand() * 3)]
      const w = 1 + rand() * 2.5
      ctx.fillRect(rand() * s, rand() * s, w, w)
    }
    if (kind === 'dirt') {
      // Two worn tyre tracks.
      ctx.fillStyle = 'rgba(60,45,30,0.35)'
      ctx.fillRect(s * 0.2, 0, s * 0.14, s)
      ctx.fillRect(s * 0.66, 0, s * 0.14, s)
    }
    if (kind === 'paved') {
      ctx.fillStyle = '#d9c24a'
      ctx.fillRect(s * 0.485, 0, s * 0.03, s * 0.6)
    }
  })
}
