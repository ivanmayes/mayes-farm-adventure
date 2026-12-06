import { useEffect, useRef } from 'react'
import { PLACES, bearingTo } from '../../world/places'
import { nav, trackedTarget, distTo } from './nav'
import { hud } from './hudStore'
import { drawGoalPin, drawIcon, fitCanvas, fmtDist, INK } from './draw'

/** Degrees of view across the strip. */
const SPAN = 150
/** Found places closer than this show on the strip. */
const NEAR = 450
const LETTERS: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }
const FONT = 'Nunito, ui-rounded, system-ui, sans-serif'

/** Signed difference a - b in degrees, -180..180. */
const angDiff = (a: number, b: number) => ((a - b + 540) % 360) - 180

/**
 * Compass strip, top centre: headings, nearby found places, and the tracked
 * goal as a gold diamond with its distance.
 */
export function Compass() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const c = canvas.current
      if (!c || !nav.ready) return
      const dpr = fitCanvas(c)
      const ctx = c.getContext('2d')!
      const W = c.width / dpr, H = c.height / dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)
      const pxPerDeg = W / SPAN
      const xOf = (deg: number) => W / 2 + angDiff(deg, nav.bearing) * pxPerDeg
      // Fade the ends so the strip has no hard edge.
      const alphaAt = (x: number) => Math.max(0, Math.min(1, Math.min(x, W - x) / (W * 0.16)))
      const baseY = 22

      // Ticks and letters.
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      for (let deg = 0; deg < 360; deg += 5) {
        const x = xOf(deg)
        if (x < -10 || x > W + 10) continue
        const a = alphaAt(x)
        const letter = LETTERS[deg]
        if (letter) {
          const cardinal = deg % 90 === 0
          ctx.font = `${deg === 0 ? 900 : 800} ${deg === 0 ? 17 : cardinal ? 15 : 12}px ${FONT}`
          ctx.fillStyle = `rgba(246, 241, 228, ${a * (cardinal ? 1 : 0.85)})`
          ctx.shadowColor = `rgba(20, 16, 8, ${0.7 * a})`
          ctx.shadowBlur = 3
          ctx.shadowOffsetY = 1
          ctx.fillText(letter, x, baseY)
          ctx.shadowColor = 'transparent'
          continue
        }
        const major = deg % 15 === 0
        ctx.fillStyle = `rgba(246, 241, 228, ${a * (major ? 0.8 : 0.45)})`
        ctx.fillRect(x - 0.75, baseY - (major ? 11 : 7), 1.5, major ? 11 : 7)
      }

      // Nearby found places, small and quiet.
      const h = hud()
      const t = trackedTarget()
      for (const p of PLACES) {
        if (!h.found.includes(p.id)) continue
        const d = distTo(p.at[0], p.at[1])
        if (d > NEAR || d < 12) continue
        if (t && Math.hypot(t[0] - p.at[0], t[1] - p.at[1]) < 1) continue
        const x = xOf(bearingTo(nav.x, nav.z, p.at[0], p.at[1]))
        const a = alphaAt(x)
        if (a <= 0) continue
        ctx.globalAlpha = a * (d < 150 ? 0.95 : 0.6)
        ctx.beginPath()
        ctx.arc(x, 36, 8, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(34, 29, 20, 0.72)'
        ctx.fill()
        drawIcon(ctx, p.icon, x, 36, 10, INK.cream, 2.4)
        ctx.globalAlpha = 1
      }

      // Tracked goal: clamped to the ends when it's behind you.
      if (t) {
        const diff = angDiff(bearingTo(nav.x, nav.z, t[0], t[1]), nav.bearing)
        const edge = SPAN / 2 - 6
        const clamped = Math.max(-edge, Math.min(edge, diff))
        const x = W / 2 + clamped * pxPerDeg
        const off = clamped !== diff
        drawGoalPin(ctx, x, 36, off ? 7 : 8.5, h.tracked?.kind === 'pin' ? 'map-pin' : 'star')
        if (off) {
          // A small chevron telling you which way to turn.
          ctx.fillStyle = INK.gold
          ctx.beginPath()
          const s = Math.sign(diff)
          ctx.moveTo(x + s * 15, 36)
          ctx.lineTo(x + s * 10, 31)
          ctx.lineTo(x + s * 10, 41)
          ctx.closePath()
          ctx.fill()
        }
        ctx.font = `800 12px ${FONT}`
        ctx.fillStyle = INK.cream
        ctx.shadowColor = 'rgba(20, 16, 8, 0.8)'
        ctx.shadowBlur = 3
        ctx.shadowOffsetY = 1
        ctx.fillText(fmtDist(distTo(t[0], t[1])), x, 62)
        ctx.shadowColor = 'transparent'
      }

      // Centre index: a small cream caret above the strip (gold is kept for the goal).
      ctx.fillStyle = INK.cream
      ctx.beginPath()
      ctx.moveTo(W / 2, 6)
      ctx.lineTo(W / 2 - 5, 0)
      ctx.lineTo(W / 2 + 5, 0)
      ctx.closePath()
      ctx.fill()
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [])

  return <canvas ref={canvas} className="compass" aria-hidden />
}
