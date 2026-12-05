import { ICONS, type IconName } from './icons'
import type { Place } from '../../world/places'

/** Shared canvas drawing for the minimap, compass and full map. */

export const INK = {
  cream: '#f6f1e4',
  umber: '#2b2418',
  umberGlass: 'rgba(34, 29, 20, 0.62)',
  gold: '#d9a441',
  goldBright: '#f0c86a',
  rust: '#96542e',
  water: '#3a6a88',
  muted: 'rgba(246, 241, 228, 0.55)',
}

const paths = new Map<IconName, Path2D[]>()
const iconPaths = (name: IconName) => {
  let p = paths.get(name)
  if (!p) { p = ICONS[name].map((d) => new Path2D(d)); paths.set(name, p) }
  return p
}

/** A Lucide icon centred at (x, y), `size` px across. */
export function drawIcon(ctx: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number, color: string, weight = 2.2) {
  ctx.save()
  ctx.translate(x - size / 2, y - size / 2)
  ctx.scale(size / 24, size / 24)
  ctx.strokeStyle = color
  ctx.lineWidth = weight
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const p of iconPaths(name)) ctx.stroke(p)
  ctx.restore()
}

export type PinStyle = 'place' | 'game' | 'soon' | 'tracked' | 'dim'

/** Colour of a place's pin, by what it is. */
export function pinFill(p: Place, found: boolean): string {
  if (!found) return 'rgba(246, 241, 228, 0.5)'
  if (p.kind === 'game') return p.game?.status === 'ready' ? '#e8b04a' : '#e9dcc0'
  if (p.kind === 'water') return '#cfe3ea'
  if (p.kind === 'home') return '#f6f1e4'
  return '#f6f1e4'
}

/**
 * A round map pin: cream disc with a dark edge and a drawn glyph.
 * Not found yet: a small hollow ring with a question dot, no glyph.
 */
export function drawPlacePin(ctx: CanvasRenderingContext2D, p: Place, x: number, y: number, r: number, found: boolean, highlight = false) {
  ctx.save()
  ctx.shadowColor = 'rgba(30, 20, 8, 0.45)'
  ctx.shadowBlur = 4
  ctx.shadowOffsetY = 1.5
  ctx.beginPath()
  ctx.arc(x, y, found ? r : r * 0.62, 0, Math.PI * 2)
  ctx.fillStyle = found ? pinFill(p, true) : 'rgba(43, 36, 24, 0.55)'
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.lineWidth = highlight ? 2.5 : 1.5
  ctx.strokeStyle = highlight ? INK.gold : found ? 'rgba(43, 36, 24, 0.85)' : 'rgba(246, 241, 228, 0.75)'
  ctx.stroke()
  if (found) {
    drawIcon(ctx, p.icon, x, y, r * 1.15, INK.umber, 2.4)
    if (p.game?.status === 'soon') {
      // "Coming soon": a small clock-dot badge.
      ctx.beginPath()
      ctx.arc(x + r * 0.72, y - r * 0.72, r * 0.32, 0, Math.PI * 2)
      ctx.fillStyle = INK.rust
      ctx.fill()
    }
  } else {
    ctx.beginPath()
    ctx.arc(x, y, r * 0.16, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(246, 241, 228, 0.85)'
    ctx.fill()
  }
  ctx.restore()
}

/** The tracked goal: a gold diamond with a star, the one bright thing on the map. */
export function drawGoalPin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, icon: IconName = 'star') {
  ctx.save()
  ctx.shadowColor = 'rgba(30, 20, 8, 0.5)'
  ctx.shadowBlur = 5
  ctx.shadowOffsetY = 2
  ctx.beginPath()
  ctx.moveTo(x, y - r * 1.25)
  ctx.lineTo(x + r * 1.25, y)
  ctx.lineTo(x, y + r * 1.25)
  ctx.lineTo(x - r * 1.25, y)
  ctx.closePath()
  ctx.fillStyle = INK.gold
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.lineWidth = 1.8
  ctx.strokeStyle = INK.umber
  ctx.stroke()
  drawIcon(ctx, icon, x, y, r * 1.05, INK.umber, 2.6)
  ctx.restore()
}

/** The player: a cream arrowhead with an umber edge, pointing along `angle` (radians, 0 = up). */
export function drawPlayer(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, angle: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.shadowColor = 'rgba(20, 12, 4, 0.55)'
  ctx.shadowBlur = 5
  ctx.shadowOffsetY = 1.5
  ctx.beginPath()
  ctx.moveTo(0, -size * 1.1)
  ctx.lineTo(size * 0.66, size * 0.72)
  ctx.lineTo(0, size * 0.3)
  ctx.lineTo(-size * 0.66, size * 0.72)
  ctx.closePath()
  ctx.fillStyle = INK.cream
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.lineWidth = 2
  ctx.strokeStyle = INK.umber
  ctx.stroke()
  ctx.restore()
}

/** Size a canvas's backing store to its CSS box at the device pixel ratio. */
export function fitCanvas(c: HTMLCanvasElement): number {
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr)
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
  return dpr
}

/** Short distance label: "40 m", "1.2 km". */
export const fmtDist = (m: number) => (m < 950 ? `${Math.round(m / 5) * 5 || Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`)
