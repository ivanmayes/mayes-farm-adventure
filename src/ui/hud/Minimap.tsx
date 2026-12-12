import { useEffect, useRef } from 'react'
import { useWorld } from '../../world/store'
import { isDaytime, useTime } from '../../world/time'
import { WEATHER_LABEL, useWeather, type WeatherKind } from '../../world/sky'
import { PLACES, GOALS } from '../../world/places'
import { garage } from '../../vehicles/garage'
import { getMapArt } from './mapArt'
import { nav, trackedTarget } from './nav'
import { hud, useHud, toggleMap } from './hudStore'
import { drawCourse, drawGoalPin, drawNextGate, drawPlacePin, drawPlayer, fitCanvas, fmtDist, INK } from './draw'
import { Icon } from './Icon'
import type { IconName } from './icons'
import { distTo } from './nav'
import { settings } from './settings'
import { placePlaysTogether } from '../../games/activities'
import { currentRoute, drawRoute } from './route'

/** Visible radius in metres: wider when you move fast. */
const RANGE = { foot: 120, drive: 230, fly: 320 }

/**
 * Round minimap, top right. Turns with the camera so "up" is where you're looking
 * (or stays north-up, from Settings); the N notch on the rim shows north. Click it for the full map.
 */
export function Minimap() {
  const hm = useWorld((s) => s.heightmap)
  const canvas = useRef<HTMLCanvasElement>(null)
  const range = useRef(RANGE.foot)

  useEffect(() => {
    if (!hm) return
    const art = getMapArt(hm)
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const c = canvas.current
      if (!c || !nav.ready) return
      const dpr = fitCanvas(c)
      const ctx = c.getContext('2d')!
      const W = c.width / dpr
      const R = W / 2
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, W)

      const want = nav.driving ? RANGE.drive : nav.flying ? RANGE.fly : RANGE.foot
      range.current += (want - range.current) * 0.04
      const ppm = (R - 4) / range.current // css px per metre
      const st = settings()
      const look = (nav.bearing * Math.PI) / 180
      // "Turns with you": up = where the camera looks. "North up": the arrow turns instead.
      const b = st.minimapNorthUp ? 0 : look
      const cos = Math.cos(b), sin = Math.sin(b)
      // World offset -> screen, with "up" = camera bearing.
      const toScreen = (x: number, z: number): [number, number] => {
        const dx = (x - nav.x) * ppm, dz = (z - nav.z) * ppm
        return [R + dx * cos + dz * sin, R - dx * sin + dz * cos]
      }

      // Map, rotated under the player.
      ctx.save()
      ctx.beginPath()
      ctx.arc(R, R, R - 3, 0, Math.PI * 2)
      ctx.clip()
      ctx.fillStyle = '#d8ccae'
      ctx.fillRect(0, 0, W, W)
      ctx.translate(R, R)
      ctx.rotate(-b)
      const [px, py] = art.toPx(nav.x, nav.z)
      const k = ppm * art.mpp // css px per map px
      const half = (R * 1.5) / k
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(art.canvas, px - half, py - half, half * 2, half * 2, -half * k, -half * k, half * 2 * k, half * 2 * k)
      ctx.restore()

      ctx.save()
      ctx.beginPath()
      ctx.arc(R, R, R - 3, 0, Math.PI * 2)
      ctx.clip()
      // Inner vignette so the edge reads as a lens.
      const g = ctx.createRadialGradient(R, R, R * 0.62, R, R, R)
      g.addColorStop(0, 'rgba(34, 29, 20, 0)')
      g.addColorStop(1, 'rgba(34, 29, 20, 0.38)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, W)

      // Parked vehicles.
      for (const v of garage.sims) {
        if (v === garage.driving) continue
        const [sx, sy] = toScreen(v.pos.x, v.pos.z)
        if (Math.hypot(sx - R, sy - R) > R - 8) continue
        ctx.beginPath()
        ctx.arc(sx, sy, 3.5, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(43, 36, 24, 0.85)'
        ctx.fill()
        ctx.lineWidth = 1.2
        ctx.strokeStyle = 'rgba(246, 241, 228, 0.8)'
        ctx.stroke()
      }

      // Route to the tracked target.
      const route = st.routeLine ? currentRoute(hm) : null
      if (route) drawRoute(ctx, route, toScreen, 3)

      // Places.
      const h = hud()
      const tracked = h.tracked
      const goalAt = trackedTarget()
      for (const p of PLACES) {
        // The gold marker stands in for the pin it sits on.
        if (goalAt && Math.hypot(goalAt[0] - p.at[0], goalAt[1] - p.at[1]) < 1) continue
        const [sx, sy] = toScreen(p.at[0], p.at[1])
        if (Math.hypot(sx - R, sy - R) > R - 10) continue
        const isTracked = tracked?.kind === 'place' && tracked.id === p.id
        drawPlacePin(ctx, p, sx, sy, 8.5, h.found.includes(p.id), isTracked, placePlaysTogether(p.id))
      }
      // A race or flight: its line and gates, over the pins.
      const nextGate = drawCourse(ctx, toScreen, 0.8)
      ctx.restore()

      // The next gate: on the map, or pinned to the rim pointing at it.
      if (nextGate) {
        let [sx, sy] = nextGate
        const dx = sx - R, dy = sy - R
        const d = Math.hypot(dx, dy)
        const edge = R - 13
        if (d > edge) { sx = R + (dx / d) * edge; sy = R + (dy / d) * edge }
        drawNextGate(ctx, sx, sy, 8)
      }

      // Tracked target: on the map, or pinned to the rim pointing at it.
      const t = trackedTarget()
      if (t) {
        let [sx, sy] = toScreen(t[0], t[1])
        const dx = sx - R, dy = sy - R
        const d = Math.hypot(dx, dy)
        const edge = R - 13
        if (d > edge) { sx = R + (dx / d) * edge; sy = R + (dy / d) * edge }
        drawGoalPin(ctx, sx, sy, d > edge ? 8 : 9.5, tracked?.kind === 'pin' ? 'map-pin' : 'star')
      }

      drawPlayer(ctx, R, R, 9, look - b)

      // North notch on the rim.
      const na = -b
      const nx = R + Math.sin(na) * (R - 1), ny = R - Math.cos(na) * (R - 1)
      ctx.beginPath()
      ctx.arc(nx, ny, 10, 0, Math.PI * 2)
      ctx.fillStyle = INK.umber
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = INK.gold
      ctx.stroke()
      ctx.fillStyle = INK.goldBright
      ctx.font = '800 11px Nunito, ui-rounded, system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('N', nx, ny + 0.5)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [hm])

  return (
    <button className="minimap" onClick={() => toggleMap(true)} aria-label="Open the map (Tab)">
      <canvas ref={canvas} className="minimap-canvas" aria-hidden />
    </button>
  )
}

function fmtHour(h: number) {
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60 / 5) * 5
  const am = hh < 12
  const h12 = ((hh + 11) % 12) + 1
  return `${h12}:${String(mm % 60).padStart(2, '0')} ${am ? 'AM' : 'PM'}`
}

/** Time of day, weather and season, under the minimap. */
export function Clock() {
  const hour = useTime((s) => s.hour)
  const season = useTime((s) => s.season)
  const weather = useWeather((s) => s.kind)
  const day = isDaytime(hour, season)
  const icon: IconName = weather === 'clear' ? (day ? 'sun' : 'moon') : WEATHER_ICON[weather]
  return (
    <div className="clock" title={`${WEATHER_LABEL[weather]} · U changes the weather`}>
      <Icon name={icon} size={15} />
      <span>{fmtHour(hour)}</span>
      <span className="clock-season">{weather === 'clear' ? season : `${WEATHER_LABEL[weather]} · ${season}`}</span>
    </div>
  )
}

const WEATHER_ICON: Record<Exclude<WeatherKind, 'clear'>, IconName> = { cloudy: 'cloud', rain: 'cloud-rain', storm: 'cloud-lightning', fog: 'cloud-fog', snow: 'snowflake' }

/** The current goal, under the minimap: title, step, distance. */
export function GoalTracker() {
  const step = useHud((s) => s.goalStep)
  const tracked = useHud((s) => s.tracked)
  const dist = useRef<HTMLSpanElement>(null)
  const goal = GOALS[0]
  const current = goal.steps[step]

  useEffect(() => {
    let raf = 0
    let last = ''
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const t = trackedTarget()
      const text = t && nav.ready ? fmtDist(distTo(t[0], t[1])) : ''
      if (text !== last && dist.current) { dist.current.textContent = text; last = text }
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [])

  if (!tracked) return null
  let title = goal.title
  let line = current?.text ?? 'All done. Nice exploring!'
  if (tracked.kind === 'place') {
    title = 'Marked place'
    line = PLACES.find((q) => q.id === tracked.id)?.name ?? ''
  } else if (tracked.kind === 'pin') {
    title = 'Map pin'
    line = 'Your map pin'
  }
  return (
    <div className="goal" role="status" aria-live="polite">
      <span className="goal-mark" aria-hidden><Icon name={tracked.kind === 'pin' ? 'map-pin' : 'star'} size={13} /></span>
      <div className="goal-text">
        <span className="goal-line" title={title}>{line}</span>
        <span className="sr-only">{title}</span>
      </div>
      <span className="goal-dist" ref={dist} />
    </div>
  )
}
