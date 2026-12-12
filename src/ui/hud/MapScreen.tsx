import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useWorld } from '../../world/store'
import { GOALS, PLACES, placeById, type Place } from '../../world/places'
import { useSpotted } from '../../wildlife/spotted'
import { garage } from '../../vehicles/garage'
import { getMapArt } from './mapArt'
import { nav, trackedTarget, distTo } from './nav'
import { useHud, toggleMap, hud } from './hudStore'
import { settings } from './settings'
import { currentRoute, drawRoute } from './route'
import { drawCourse, drawGoalPin, drawIcon, drawNextGate, drawPlacePin, drawPlayer, fitCanvas, fmtDist, INK } from './draw'
import { Icon } from './Icon'
import { startTravel } from './travel'
import { BTN, firstPad, heldNow, readPad } from './mapPad'
import { lastInputWasPad } from '../../controls/input'
import { openRecords } from '../RecordsRoom'
import { bestsByLevel, formatValue, lastTab, listActivities, openBriefing, placePlaysTogether, playsTogether, type ActivitySpec } from '../../games/activities'

/** The games that start at a place, one per group (a grouped card has tabs for the rest). */
function gamesAt(placeId: string): ActivitySpec[] {
  const seen = new Set<string>()
  return listActivities()
    .filter((a) => a.place === placeId)
    .filter((a) => (a.group ? !seen.has(a.group.id) && seen.add(a.group.id) : true))
}

/** Travel to a game's spot and open its start card. */
function playAt(p: Place) {
  const games = gamesAt(p.id)
  if (!games.length) return startTravel(p)
  const g = games[0]
  startTravel(p, () => openBriefing(g.group ? lastTab(g.group.id) : g.id))
}

/** "Easy 0:41.20 · Pro –" for a game's card on the map. */
function bestLine(spec: ActivitySpec): string | null {
  if (spec.scoreless) return null
  const rows = bestsByLevel(spec).filter((r) => r.best !== null)
  if (!rows.length) return null
  return rows.map((r) => `${r.name ? `${r.name} ` : ''}${formatValue(spec, r.best!)}`).join('  ·  ')
}

const MIN_ZOOM = 0.4 // css px per metre
const MAX_ZOOM = 4
const PIN_R = 13

const GROUPS: { title: string; test: (p: Place) => boolean }[] = [
  { title: 'Mini games', test: (p) => p.kind === 'game' },
  { title: 'Places', test: (p) => p.kind !== 'game' },
]
/** The side panel's order, which the pad's bumpers and d-pad step through. */
const LIST_ORDER = GROUPS.flatMap((g) => PLACES.filter(g.test))

/** Centre of the map area left uncovered by the side panel (right) or, on phones, the bottom sheet. */
const focusOf = (W: number, H: number): [number, number] => (W > 760 ? [(W - 352) / 2, H / 2] : [W / 2, H * 0.3])

/** A controller button, drawn as a small round cap. */
export function PadGlyph({ b }: { b: string }) {
  return <kbd className={`pad-glyph pad-${b.toLowerCase()}`}>{b}</kbd>
}

/**
 * Full-screen map (Tab). Drag to pan, scroll or +/- to zoom, click a pin for
 * its card, double-click (or right-click) the ground to drop your own pin.
 * Found places can be fast travelled to from their card.
 */
export function MapScreen() {
  const hm = useWorld((s) => s.heightmap)
  const found = useHud((s) => s.found)
  const tracked = useHud((s) => s.tracked)
  const goalStep = useHud((s) => s.goalStep)
  const track = useHud((s) => s.track)
  const unlockAll = useHud((s) => s.unlockAll)
  const dev = useHud((s) => s.dev)
  const driving = useWorld((s) => s.driving)
  const [selected, setSelected] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  // View: world point at the canvas centre, and zoom in css px per metre.
  const view = useRef({ x: nav.x, z: nav.z, zoom: 2.2 })
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null)
  const art = useMemo(() => (hm ? getMapArt(hm) : null), [hm])
  const [legend, setLegend] = useState(false)
  // Controller: show the crosshair and button hints while the pad is what you're using.
  const [padMode, setPadMode] = useState(() => lastInputWasPad() && !!firstPad())
  const [hovered, setHovered] = useState<string | null>(null)
  const padRef = useRef(padMode)
  const hoverRef = useRef<string | null>(null)
  padRef.current = padMode
  hoverRef.current = hovered

  const place = selected ? placeById(selected) : undefined

  // Screen <-> world for the current view. The view centre is the middle of the
  // part of the map the side panel doesn't cover; the pad's crosshair sits there.
  const toScreen = useCallback((x: number, z: number, W: number, H: number): [number, number] => {
    const v = view.current
    const [cx, cy] = focusOf(W, H)
    return [cx + (x - v.x) * v.zoom, cy + (z - v.z) * v.zoom]
  }, [])
  const toWorld = useCallback((sx: number, sy: number, W: number, H: number): [number, number] => {
    const v = view.current
    const [cx, cy] = focusOf(W, H)
    return [v.x + (sx - cx) / v.zoom, v.z + (sy - cy) / v.zoom]
  }, [])

  // Draw loop.
  useEffect(() => {
    if (!art) return
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const c = canvas.current
      if (!c) return
      const dpr = fitCanvas(c)
      const ctx = c.getContext('2d')!
      const W = c.width / dpr, H = c.height / dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = '#d8ccae'
      ctx.fillRect(0, 0, W, H)
      const v = view.current
      // Map image: world (-1200..1200) placed by the view.
      const k = v.zoom * art.mpp
      const [ox, oy] = toScreen(...art.toWorld(0, 0), W, H)
      ctx.imageSmoothingEnabled = v.zoom < 1.6
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(art.canvas, ox, oy, art.canvas.width * k, art.canvas.height * k)

      const h = hud()
      // Route to the tracked target.
      const route = settings().routeLine && hm ? currentRoute(hm) : null
      if (route) drawRoute(ctx, route, (x, z) => toScreen(x, z, W, H), 4)
      // Parked vehicles.
      for (const veh of garage.sims) {
        if (veh === garage.driving) continue
        const [sx, sy] = toScreen(veh.pos.x, veh.pos.z, W, H)
        ctx.beginPath()
        ctx.arc(sx, sy, 3.5 + Math.min(4, view.current.zoom * 1.5), 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(43, 36, 24, 0.85)'
        ctx.fill()
        if (view.current.zoom > 1.8) drawIcon(ctx, veh.spec.kind === 'tractor' ? 'tractor' : 'car-front', sx, sy, 10, INK.cream, 2.4)
      }
      // Places, with names once zoomed in enough to fit them.
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      const tr = h.tracked
      const goalAt = trackedTarget()
      const labels: [string, number, number, boolean][] = []
      for (const p of PLACES) {
        const [sx, sy] = toScreen(p.at[0], p.at[1], W, H)
        if (sx < -30 || sy < -30 || sx > W + 30 || sy > H + 30) continue
        const isFound = h.found.includes(p.id)
        const hi = p.id === selected || p.id === hoverRef.current || (tr?.kind === 'place' && tr.id === p.id)
        if (goalAt && Math.hypot(goalAt[0] - p.at[0], goalAt[1] - p.at[1]) < 1 && !hi) continue
        drawPlacePin(ctx, p, sx, sy, PIN_R, isFound, hi, placePlaysTogether(p.id))
        if (isFound && (v.zoom > 2.4 || hi)) labels.push([p.name, sx, sy + PIN_R + 5, hi])
      }
      // A race or flight: its line, gates and the next one.
      const nextGate = drawCourse(ctx, (x, z) => toScreen(x, z, W, H), 1)
      if (nextGate) drawNextGate(ctx, nextGate[0], nextGate[1], 11)
      // You.
      const [px, py] = toScreen(nav.x, nav.z, W, H)
      ctx.beginPath()
      ctx.arc(px, py, 22, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(246, 241, 228, 0.22)'
      ctx.fill()
      drawPlayer(ctx, px, py, 11, (nav.bearing * Math.PI) / 180)

      // Tracked target, over the player so it never hides; over a place it stands in for that pin.
      if (goalAt) {
        const [sx, sy] = toScreen(goalAt[0], goalAt[1], W, H)
        drawGoalPin(ctx, sx, sy, 13, tr?.kind === 'pin' ? 'map-pin' : 'star')
      }

      // Scale bar, survey-sheet style, left of the side panel.
      const nice = [25, 50, 100, 200, 250, 500, 1000].find((m) => m * v.zoom >= 90) ?? 1000
      const len = nice * v.zoom
      const bx = W > 760 ? W - 372 - len : 16, by = H - (W > 760 ? 76 : 16)
      ctx.fillStyle = 'rgba(246, 241, 228, 0.9)'
      ctx.beginPath()
      ctx.roundRect(bx - 10, by - 22, len + 20, 32, 8)
      ctx.fill()
      ctx.fillStyle = INK.umber
      ctx.fillRect(bx, by, len, 3)
      ctx.fillRect(bx, by - 5, 2, 8)
      ctx.fillRect(bx + len - 2, by - 5, 2, 8)
      ctx.fillRect(bx + len / 2 - 1, by - 3, 2, 6)
      ctx.font = '800 11px Nunito, ui-rounded, system-ui, sans-serif'
      ctx.textAlign = 'right'
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(nice >= 1000 ? '1 km' : `${nice} m`, bx + len, by - 8)
      ctx.textAlign = 'center'

      // Names last, on plates, so no pin covers them; the selected one on top.
      labels.sort((a, b) => Number(a[3]) - Number(b[3]))
      ctx.font = '800 12px Nunito, ui-rounded, system-ui, sans-serif'
      ctx.textBaseline = 'middle'
      for (const [name, lx, ly, hi] of labels) {
        const w = ctx.measureText(name).width + 14
        ctx.beginPath()
        ctx.roundRect(lx - w / 2, ly, w, 20, 10)
        ctx.fillStyle = hi ? INK.umber : 'rgba(246, 241, 228, 0.94)'
        ctx.fill()
        ctx.fillStyle = hi ? INK.cream : INK.umber
        ctx.fillText(name, lx, ly + 10.5)
      }

      // Pad crosshair at the view centre; it closes in when it's over a pin.
      if (padRef.current) {
        const [cx, cy] = focusOf(W, H)
        const r = hoverRef.current ? PIN_R + 7 : 20
        ctx.save()
        ctx.shadowColor = 'rgba(20, 12, 4, 0.55)'
        ctx.shadowBlur = 4
        ctx.shadowOffsetY = 1
        ctx.strokeStyle = INK.cream
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.lineWidth = 3
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          ctx.beginPath()
          ctx.moveTo(cx + dx * (r + 3), cy + dy * (r + 3))
          ctx.lineTo(cx + dx * (r + 10), cy + dy * (r + 10))
          ctx.stroke()
        }
        if (!hoverRef.current) {
          ctx.beginPath()
          ctx.arc(cx, cy, 2.5, 0, Math.PI * 2)
          ctx.fillStyle = INK.cream
          ctx.fill()
        }
        ctx.restore()
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [art, selected, toScreen])

  const zoomAt = (factor: number, sx?: number, sy?: number) => {
    const c = canvas.current
    if (!c) return
    const W = c.clientWidth, H = c.clientHeight
    const [cx, cy] = focusOf(W, H)
    const ax = sx ?? cx, ay = sy ?? cy
    const [wx, wz] = toWorld(ax, ay, W, H)
    const v = view.current
    v.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor))
    // Keep the world point under the cursor still.
    v.x = wx - (ax - cx) / v.zoom
    v.z = wz - (ay - cy) / v.zoom
  }
  const recentre = () => { view.current.x = nav.x; view.current.z = nav.z }

  const pick = (sx: number, sy: number): Place | undefined => {
    const c = canvas.current!
    let best: Place | undefined
    let bd = PIN_R + 6
    for (const p of PLACES) {
      const [px, py] = toScreen(p.at[0], p.at[1], c.clientWidth, c.clientHeight)
      const d = Math.hypot(px - sx, py - sy)
      if (d < bd) { bd = d; best = p }
    }
    return best
  }
  const dropPin = (sx: number, sy: number) => {
    const c = canvas.current!
    const at = toWorld(sx, sy, c.clientWidth, c.clientHeight)
    track({ kind: 'pin', at })
    setSelected(null)
  }

  // Keyboard while the map is open.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      setPadMode(false)
      if (e.code === 'Tab' || e.code === 'Escape') { e.preventDefault(); toggleMap(false); return }
      if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomAt(1.35)
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomAt(1 / 1.35)
      else if (e.code === 'KeyC') recentre()
      else if (e.code === 'KeyK') { toggleMap(false); openRecords(true) }
      else {
        const step = 80 / view.current.zoom
        const v = view.current
        if (e.code === 'KeyW' || e.code === 'ArrowUp') v.z -= step
        else if (e.code === 'KeyS' || e.code === 'ArrowDown') v.z += step
        else if (e.code === 'KeyA' || e.code === 'ArrowLeft') v.x -= step
        else if (e.code === 'KeyD' || e.code === 'ArrowRight') v.x += step
        else return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onPointerDown = (e: React.PointerEvent) => {
    setPadMode(false)
    if (e.button !== 0) return
    ;(e.target as Element).setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    view.current.x -= dx / view.current.zoom
    view.current.z -= dy / view.current.zoom
    d.x = e.clientX
    d.y = e.clientY
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved) return
    const r = canvas.current!.getBoundingClientRect()
    const hit = pick(e.clientX - r.left, e.clientY - r.top)
    setSelected(hit ? hit.id : null)
  }
  const onDouble = (e: React.MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    if (pick(e.clientX - r.left, e.clientY - r.top)) return
    dropPin(e.clientX - r.left, e.clientY - r.top)
  }
  const onContext = (e: React.MouseEvent) => {
    e.preventDefault()
    const r = canvas.current!.getBoundingClientRect()
    dropPin(e.clientX - r.left, e.clientY - r.top)
  }
  const onWheel = (e: React.WheelEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top)
  }

  const select = (p: Place) => {
    setSelected(p.id)
    view.current.x = p.at[0]
    view.current.z = p.at[1]
    view.current.zoom = Math.max(view.current.zoom, 1.4)
  }

  // ---- Controller ----
  // Left stick pans under a fixed crosshair (pins pull it in), triggers zoom,
  // A picks a place and then fast travels, X marks it on the compass, Y drops a pin,
  // LB / RB and the d-pad step through the list, R3 centres on you, B backs out.
  const latest = useRef({ selected, found, tracked, select: (_p: Place) => {}, travel: (_p: Place) => {} })
  latest.current = {
    selected, found, tracked,
    select: (p: Place) => select(p),
    travel: (p: Place) => playAt(p),
  }
  useEffect(() => {
    const prev = heldNow()
    let raf = 0
    let last = performance.now()
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const f = readPad(prev)
      const c = canvas.current
      if (!f || !c) return
      if (f.active && !padRef.current) setPadMode(true)
      const v = view.current
      const W = c.clientWidth, H = c.clientHeight
      const L = latest.current

      // Pan: screen pixels per second at full tilt, with a curve for fine moves.
      const curve = (x: number) => Math.sign(x) * x * x
      const PAN = 620
      v.x += (curve(f.lx) * PAN * dt) / v.zoom
      v.z += (curve(f.ly) * PAN * dt) / v.zoom
      // Zoom: RT in, LT out, or the right stick.
      const zin = f.rt - f.lt - f.ry
      if (Math.abs(zin) > 0.05) zoomAt(Math.exp(zin * 1.8 * dt))

      // Nearest pin to the crosshair; when the stick is easy, the view settles onto it.
      const [cx, cy] = focusOf(W, H)
      let best: Place | null = null
      let bd = 34
      for (const p of PLACES) {
        const [px, py] = toScreen(p.at[0], p.at[1], W, H)
        const d = Math.hypot(px - cx, py - cy)
        if (d < bd) { bd = d; best = p }
      }
      if (best && Math.hypot(f.lx, f.ly) < 0.35) {
        const k = 1 - Math.exp(-dt * 10)
        v.x += (best.at[0] - v.x) * k
        v.z += (best.at[1] - v.z) * k
      }
      const hid = best?.id ?? null
      if (hid !== hoverRef.current) { hoverRef.current = hid; setHovered(hid) }

      const P = f.pressed
      const sel = L.selected ? placeById(L.selected) : undefined
      if (P.has(BTN.START) || P.has(BTN.SELECT)) { toggleMap(false); return }
      if (P.has(BTN.B)) {
        if (sel) setSelected(null)
        else toggleMap(false)
        return
      }
      if (P.has(BTN.A)) {
        if (best && best.id !== L.selected) L.select(best)
        else if (sel && L.found.includes(sel.id)) { L.travel(sel); return }
      }
      if (P.has(BTN.X)) {
        const p = sel ?? best
        if (p) {
          const on = L.tracked?.kind === 'place' && L.tracked.id === p.id
          useHud.getState().track(on ? { kind: 'goal' } : { kind: 'place', id: p.id })
        }
      }
      if (P.has(BTN.Y)) {
        useHud.getState().track({ kind: 'pin', at: toWorld(cx, cy, W, H) })
        setSelected(null)
      }
      if (P.has(BTN.RIGHT)) { toggleMap(false); openRecords(true); return }
      if (P.has(BTN.R3) || P.has(BTN.L3)) recentre()
      const step = (P.has(BTN.RB) || P.has(BTN.DOWN) ? 1 : 0) - (P.has(BTN.LB) || P.has(BTN.UP) ? 1 : 0)
      if (step) {
        const i = LIST_ORDER.findIndex((p) => p.id === (L.selected ?? hoverRef.current))
        const next = LIST_ORDER[(i < 0 ? (step > 0 ? 0 : LIST_ORDER.length - 1) : (i + step + LIST_ORDER.length) % LIST_ORDER.length)]
        L.select(next)
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the chosen row in view when the pad steps through the list.
  useEffect(() => {
    if (!padMode || !selected) return
    document.querySelector(`.map-row[data-id="${selected}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected, padMode])

  const goal = GOALS[0]
  const isFound = place ? found.includes(place.id) : false
  const isTracked = place && tracked?.kind === 'place' && tracked.id === place.id
  const canTravel = place && isFound
  const games = place && isFound ? gamesAt(place.id) : []
  const groupMates = (g: ActivitySpec) => (g.group ? listActivities().filter((a) => a.group?.id === g.group!.id) : [g])

  return (
    <div className="map-screen" role="dialog" aria-modal="true" aria-label="Farm map">
      <canvas
        ref={canvas}
        className="map-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={onDouble}
        onContextMenu={onContext}
        onWheel={onWheel}
        aria-hidden
      />

      <header className="map-head">
        <h2>The farm</h2>
        <div className="map-tools">
          <button onClick={() => zoomAt(1.35)} aria-label="Zoom in"><Icon name="plus" /></button>
          <button onClick={() => zoomAt(1 / 1.35)} aria-label="Zoom out"><Icon name="minus" /></button>
          <button onClick={recentre} aria-label="Centre on you"><Icon name="locate-fixed" /></button>
          <button onClick={() => setLegend((l) => !l)} aria-expanded={legend}>Key</button>
          <button className="map-records" onClick={() => { toggleMap(false); openRecords(true) }} aria-label="Records (K, pad D-pad right)">
            {padMode ? <kbd className="keycap">→</kbd> : null}Records
          </button>
          <button className="map-close" onClick={() => toggleMap(false)} aria-label="Close the map (Tab)"><Icon name="x" /></button>
        </div>
      </header>

      <aside className="map-panel" aria-label="Places">
        <section className="map-goal">
          <h3>{goal.title}</h3>
          <ol>
            {goal.steps.map((s, i) => (
              <li key={s.text} className={i < goalStep ? 'done' : i === goalStep ? 'now' : ''}>{s.text}</li>
            ))}
          </ol>
          {tracked?.kind !== 'goal' && goalStep < goal.steps.length && (
            <button className="link" onClick={() => track({ kind: 'goal' })}>Follow this goal</button>
          )}
        </section>

        <p className="map-hint">{padMode
          ? 'Steer the crosshair onto a pin and press A. LB and RB step through this list.'
          : 'Click a pin or a name for details. Double-click the ground to drop your own pin.'}</p>

        {GROUPS.map((g) => (
          <section key={g.title} className="map-list">
            <h3>{g.title}</h3>
            <ul>
              {PLACES.filter(g.test).map((p) => {
                const f = found.includes(p.id)
                return (
                  <li key={p.id}>
                    <button data-id={p.id} className={`map-row ${selected === p.id ? 'on' : ''} ${f ? '' : 'locked'}`} onClick={() => select(p)}>
                      <span className="map-row-icon"><Icon name={f ? p.icon : 'lock'} size={16} /></span>
                      <span className="map-row-name">{p.name}</span>
                      {placePlaysTogether(p.id) && <span className="map-row-tag map-row-tag--together" title="Play together"><Icon name="users" size={12} />together</span>}
                      {p.game?.status === 'soon' ? <span className="map-row-tag">soon</span>
                        : !f && <span className="map-row-tag map-row-tag--find">find it</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        <SpottedList />
        {dev && <button className="link" onClick={unlockAll}>Builder: unlock every place</button>}
      </aside>

      {place && (
          <section className="map-card" aria-live="polite" aria-label="Selected place">
            <div className="map-card-head">
              <span className={`map-card-icon ${place.kind === 'game' ? 'game' : ''}`}><Icon name={isFound ? place.icon : 'lock'} size={22} /></span>
              <div>
                <h3>{place.name}</h3>
                <p className="map-card-dist">{fmtDist(distTo(place.at[0], place.at[1]))} away</p>
              </div>
            </div>
            <p className="map-card-blurb">{isFound ? place.blurb : 'Not found yet. Go there once, then you can fast travel back any time.'}</p>
            {games.length > 0 && (
              <ul className="map-card-games" aria-label="Games here">
                {games.flatMap(groupMates).map((g) => {
                  const best = bestLine(g)
                  return (
                    <li key={g.id}>
                      <span className="map-game-name">{g.group?.tab ?? g.name}{playsTogether(g) && <span className="map-together-chip" title="Play together"><Icon name="users" size={12} />together</span>}</span>
                      <span className="map-game-best">{best ? <><Icon name="trophy" size={13} /> {best}</> : g.scoreless ? 'just play' : 'not played yet'}</span>
                    </li>
                  )
                })}
              </ul>
            )}
            <div className="map-card-actions">
              {games.length > 0 ? (
                <button className="primary" onClick={() => place && playAt(place)}>
                  {padMode ? <PadGlyph b="A" /> : <Icon name="play" size={16} />} Play
                </button>
              ) : (
                <button className="primary" disabled={!canTravel} onClick={() => place && startTravel(place)}>
                  {padMode ? <PadGlyph b="A" /> : <Icon name="zap" size={16} />} {driving ? 'Hop out and travel' : 'Fast travel'}
                </button>
              )}
              <button onClick={() => track(isTracked ? { kind: 'goal' } : { kind: 'place', id: place.id })}>
                {padMode && <PadGlyph b="X" />}{isTracked ? 'Stop marking' : 'Mark on compass'}
              </button>
            </div>
          </section>
      )}

      {legend && (
        <dl className="map-legend">
          <div><dt className="sw sw-pasture" /><dd>Pasture</dd></div>
          <div><dt className="sw sw-hay" /><dd>Hay field</dd></div>
          <div><dt className="sw sw-woods" /><dd>Woods</dd></div>
          <div><dt className="sw sw-rock" /><dd>Bluff (too steep)</dd></div>
          <div><dt className="sw sw-water" /><dd>Creek and pond</dd></div>
          <div><dt className="sw sw-contour" /><dd>Contour, every 5 m</dd></div>
          <div><dt className="sw sw-line" /><dd>Property line</dd></div>
          <div><dt className="sw sw-together"><Icon name="users" size={11} /></dt><dd>Play together</dd></div>
        </dl>
      )}

      {padMode ? (
        <footer className="map-keys map-keys--pad" aria-hidden>
          <span><kbd className="pad-glyph pad-stick">L</kbd> move</span>
          <span><PadGlyph b="LT" /><PadGlyph b="RT" /> zoom</span>
          <span><PadGlyph b="A" /> {place && found.includes(place.id) && hovered === place.id ? (gamesAt(place.id).length ? 'play' : 'travel') : 'pick'}</span>
          <span><PadGlyph b="X" /> mark</span>
          <span><PadGlyph b="Y" /> pin</span>
          <span><PadGlyph b="LB" /><PadGlyph b="RB" /> places</span>
          <span><PadGlyph b="B" /> {place ? 'back' : 'close'}</span>
        </footer>
      ) : (
        <footer className="map-keys" aria-hidden>
          <span><kbd>Drag</kbd> move</span>
          <span><kbd>Scroll</kbd> zoom</span>
          <span><kbd>C</kbd> centre</span>
          <span><kbd>Tab</kbd> close</span>
        </footer>
      )}
    </div>
  )
}

/** The animals the player has spotted so far, and the ones still to find. */
function SpottedList() {
  const seen = useSpotted((s) => s.seen)
  const all = useSpotted((s) => s.all)
  if (all.length === 0) return null
  const n = all.filter((a) => seen.includes(a.id)).length
  return (
    <section className="map-list" aria-label="Animals spotted">
      <h3>Animals spotted <span className="map-list-count">{n} of {all.length}</span></h3>
      <ul>
        {all.map((a) => {
          const f = seen.includes(a.id)
          return (
            <li key={a.id}>
              <div className={`map-row spotted ${f ? '' : 'locked'}`}>
                <span className="map-row-icon"><Icon name={f ? 'paw-print' : 'lock'} size={16} /></span>
                <span className="map-row-name">{f ? a.name : '???'}</span>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
