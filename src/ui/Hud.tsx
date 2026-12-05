import { useEffect, useRef, useState } from 'react'
import { useWorld } from '../world/store'
import './hud.css'

/** Position/altitude readout, updated from the render loop via a DOM ref. */
export const hudReadout: { el: HTMLDivElement | null } = { el: null }

function TouchJoystick() {
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = base.current!
    let id: number | null = null
    const set = (x: number, y: number) => {
      useWorld.setState({ touchMove: { x, y }, ...(useWorld.getState().mode === 'tour' ? { mode: 'fly' } : {}) })
      knob.current!.style.transform = `translate(${x * 34}px, ${-y * 34}px)`
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      const r = el.getBoundingClientRect()
      let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2)
      let y = -(e.clientY - (r.top + r.height / 2)) / (r.height / 2)
      const l = Math.hypot(x, y)
      if (l > 1) { x /= l; y /= l }
      set(x, y)
    }
    const down = (e: PointerEvent) => { id = e.pointerId; el.setPointerCapture(e.pointerId); move(e); e.stopPropagation() }
    const up = (e: PointerEvent) => { if (e.pointerId === id) { id = null; set(0, 0) } }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
  }, [])
  return (
    <div className="joystick" ref={base} aria-label="Move">
      <div className="joystick-knob" ref={knob} />
    </div>
  )
}

function LiftButton({ dir, label }: { dir: 1 | -1; label: string }) {
  const on = (v: number) => () => useWorld.setState({ touchLift: v })
  return (
    <button className="lift" onPointerDown={on(dir)} onPointerUp={on(0)} onPointerLeave={on(0)} onPointerCancel={on(0)}>
      {label}
    </button>
  )
}

export function Hud() {
  const mode = useWorld((s) => s.mode)
  const setMode = useWorld((s) => s.setMode)
  const reset = useWorld((s) => s.reset)
  const speed = useWorld((s) => s.speed)
  const hm = useWorld((s) => s.heightmap)
  const [help, setHelp] = useState(true)
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches)

  return (
    <div className="hud">
      <header className="hud-top">
        <div className="title">
          <h1>Farm Adventure</h1>
          <p>Phase 1 · fly-through{hm?.meta.source.startsWith('DEM') ? ' · real USGS terrain' : ''}</p>
        </div>
        <div className="buttons">
          <button className={mode === 'tour' ? 'active' : ''} onClick={() => setMode('tour')}>
            Tour
          </button>
          <button className={mode === 'fly' ? 'active' : ''} onClick={() => setMode('fly')}>
            Free fly
          </button>
          <button onClick={reset}>Reset view</button>
          <button onClick={() => setHelp((h) => !h)} aria-expanded={help}>
            {help ? 'Hide keys' : 'Keys'}
          </button>
        </div>
      </header>

      {help && !touch && (
        <section className="help" aria-label="Controls">
          <dl>
            <dt>Click</dt><dd>look with the mouse (Esc to release)</dd>
            <dt>W A S D</dt><dd>fly</dd>
            <dt>E / Space</dt><dd>up</dd>
            <dt>Q / C</dt><dd>down</dd>
            <dt>Shift</dt><dd>fly faster</dd>
            <dt>Scroll</dt><dd>change speed</dd>
            <dt>T</dt><dd>start or stop the tour</dd>
            <dt>R</dt><dd>back to the start view</dd>
          </dl>
        </section>
      )}

      <footer className="hud-bottom">
        <div className="readout" ref={(el) => { hudReadout.el = el }} />
        <div className="speed">{Math.round(speed)} m/s</div>
      </footer>

      {touch && (
        <>
          <TouchJoystick />
          <div className="lifts">
            <LiftButton dir={1} label="Up" />
            <LiftButton dir={-1} label="Down" />
          </div>
        </>
      )}
    </div>
  )
}
