import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useWorld } from '../../world/store'
import { GOALS, PLACES, placeById, type Place } from '../../world/places'
import { garage } from '../../vehicles/garage'
import { getMapArt } from './mapArt'
import { nav, trackedTarget, distTo } from './nav'
import { useHud, toggleMap, hud } from './hudStore'
import { drawGoalPin, drawIcon, drawPlacePin, drawPlayer, fitCanvas, fmtDist, INK } from './draw'
import { Icon } from './Icon'
import { startTravel } from './travel'

const MIN_ZOOM = 0.4 // css px per metre
const MAX_ZOOM = 4
const PIN_R = 13

const GROUPS: { title: string; test: (p: Place) => boolean }[] = [
  { title: 'Mini games', test: (p) => p.kind === 'game' },
  { title: 'Places', test: (p) => p.kind !== 'game' },
]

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

  const place = selected ? placeById(selected) : undefined

  // Screen <-> world for the current view.
  const toScreen = useCallback((x: number, z: number, W: number, H: number): [number, number] => {
    const v = view.current
    return [W / 2 + (x - v.x) * v.zoom, H / 2 + (z - v.z) * v.zoom]
  }, [])
  const toWorld = useCallback((sx: number, sy: number, W: number, H: number): [number, number] => {
    const v = view.current
    return [v.x + (sx - W / 2) / v.zoom, v.z + (sy - H / 2) / v.zoom]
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
        const hi = p.id === selected || (tr?.kind === 'place' && tr.id === p.id)
        if (goalAt && Math.hypot(goalAt[0] - p.at[0], goalAt[1] - p.at[1]) < 1 && !hi) continue
        drawPlacePin(ctx, p, sx, sy, PIN_R, isFound, hi)
        if (isFound && (v.zoom > 2.4 || hi)) labels.push([p.name, sx, sy + PIN_R + 5, hi])
      }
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
      const bx = W > 760 ? W - 372 - len : 16, by = H - (W > 760 ? 34 : 16)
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
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [art, selected, toScreen])

  const zoomAt = (factor: number, sx?: number, sy?: number) => {
    const c = canvas.current
    if (!c) return
    const W = c.clientWidth, H = c.clientHeight
    const ax = sx ?? W / 2, ay = sy ?? H / 2
    const [wx, wz] = toWorld(ax, ay, W, H)
    const v = view.current
    v.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor))
    // Keep the world point under the cursor still.
    v.x = wx - (ax - W / 2) / v.zoom
    v.z = wz - (ay - H / 2) / v.zoom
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
      if (e.code === 'Tab' || e.code === 'Escape') { e.preventDefault(); toggleMap(false); return }
      if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomAt(1.35)
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomAt(1 / 1.35)
      else if (e.code === 'KeyC') recentre()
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

  const goal = GOALS[0]
  const isFound = place ? found.includes(place.id) : false
  const isTracked = place && tracked?.kind === 'place' && tracked.id === place.id
  const canTravel = place && isFound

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

        <p className="map-hint">Click a pin or a name for details. Double-click the ground to drop your own pin.</p>

        {GROUPS.map((g) => (
          <section key={g.title} className="map-list">
            <h3>{g.title}</h3>
            <ul>
              {PLACES.filter(g.test).map((p) => {
                const f = found.includes(p.id)
                return (
                  <li key={p.id}>
                    <button className={`map-row ${selected === p.id ? 'on' : ''} ${f ? '' : 'locked'}`} onClick={() => select(p)}>
                      <span className="map-row-icon"><Icon name={f ? p.icon : 'lock'} size={16} /></span>
                      <span className="map-row-name">{p.name}</span>
                      {p.game?.status === 'soon' ? <span className="map-row-tag">soon</span>
                        : !f && <span className="map-row-tag map-row-tag--find">find it</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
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
            <div className="map-card-actions">
              <button className="primary" disabled={!canTravel} onClick={() => place && startTravel(place)}>
                <Icon name="zap" size={16} /> {driving ? 'Hop out and travel' : 'Fast travel'}
              </button>
              <button onClick={() => track(isTracked ? { kind: 'goal' } : { kind: 'place', id: place.id })}>
                {isTracked ? 'Stop marking' : 'Mark on compass'}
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
        </dl>
      )}

      <footer className="map-keys" aria-hidden>
        <span><kbd>Drag</kbd> move</span>
        <span><kbd>Scroll</kbd> zoom</span>
        <span><kbd>C</kbd> centre</span>
        <span><kbd>Tab</kbd> close</span>
      </footer>
    </div>
  )
}
