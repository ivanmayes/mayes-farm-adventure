import { Fragment, useEffect, useRef, useState } from 'react'
import { useWorld, type PlayerStatus } from '../world/store'
import { pushAction } from '../controls/input'
import { CHARACTERS } from '../player/characters'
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
      useWorld.setState({ touchMove: { x, y }, ...(useWorld.getState().mode === 'tour' ? { mode: 'walk' } : {}) })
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

const STATUS_LABEL: Record<PlayerStatus, string> = {
  idle: 'Standing',
  walking: 'Walking',
  jogging: 'Running',
  sprinting: 'Sprinting',
  crouching: 'Crouching',
  jumping: 'Jumping',
  falling: 'Falling',
  wading: 'Wading',
  swimming: 'Swimming',
  flying: 'Flying',
  emote: 'Animation test',
}

const WALK_KEYS: [string, string][] = [
  ['Click', 'look with the mouse (Esc releases it)'],
  ['W A S D', 'move (camera-relative)'],
  ['Shift', 'sprint'],
  ['Z', 'walk / run toggle'],
  ['C', 'crouch'],
  ['Space', 'jump · swim up out of water'],
  ['Space Space / F', 'fly on/off (Minecraft style)'],
  ['Flying', 'Space/E up · Q/C down · Shift fast'],
  ['Scroll', 'camera distance'],
  ['1-9', 'animation tests (dance, roll, sit, ...)'],
  ['P', 'switch character'],
  ['G', 'debug view: skeleton + colliders'],
  ['V', 'free camera · T tour · R respawn'],
]

const PAD_KEYS: [string, string][] = [
  ['Left stick', 'move (tilt a little to walk)'],
  ['Right stick', 'look'],
  ['A', 'jump · double-tap to fly · up while flying'],
  ['B', 'down while flying'],
  ['Y', 'fly on/off'],
  ['X', 'crouch'],
  ['LT / L3', 'sprint · fly fast'],
  ['LB / RB', 'camera in / out'],
  ['D-pad', 'animation tests'],
  ['Start / Select', 'respawn / free camera'],
]

const FREE_KEYS: [string, string][] = [
  ['Click', 'look with the mouse (Esc releases it)'],
  ['W A S D', 'fly'],
  ['E or Space / Q or C', 'up / down'],
  ['Shift', 'fly faster'],
  ['Scroll', 'change speed'],
  ['V', 'back to the character'],
  ['T', 'start or stop the tour'],
]

export function Hud() {
  const mode = useWorld((s) => s.mode)
  const setMode = useWorld((s) => s.setMode)
  const reset = useWorld((s) => s.reset)
  const speed = useWorld((s) => s.speed)
  const status = useWorld((s) => s.status)
  const flying = useWorld((s) => s.flying)
  const debug = useWorld((s) => s.debug)
  const toggleDebug = useWorld((s) => s.toggleDebug)
  const gamepad = useWorld((s) => s.gamepad)
  const character = useWorld((s) => s.character)
  const setCharacter = useWorld((s) => s.setCharacter)
  const [help, setHelp] = useState(true)
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches)

  const keys = mode === 'free' ? FREE_KEYS : gamepad ? PAD_KEYS : WALK_KEYS

  return (
    <div className="hud">
      <header className="hud-top">
        <div className="title">
          <h1>Farm Adventure</h1>
          <p>Character test · real USGS terrain{gamepad ? ` · ${gamepad}` : ''}</p>
        </div>
        <div className="buttons">
          <button className={mode === 'walk' ? 'active' : ''} onClick={() => setMode('walk')}>
            Play
          </button>
          <button className={mode === 'free' ? 'active' : ''} onClick={() => setMode('free')}>
            Free camera
          </button>
          <button className={mode === 'tour' ? 'active' : ''} onClick={() => setMode('tour')}>
            Tour
          </button>
          <label className="character-pick">
            <span>Player</span>
            <select
              value={character}
              onChange={(e) => {
                setCharacter(e.target.value)
                e.currentTarget.blur()
              }}
              aria-label="Character"
            >
              {CHARACTERS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <button onClick={reset}>Respawn</button>
          <button className={debug ? 'active' : ''} onClick={toggleDebug}>
            Debug
          </button>
          <button onClick={() => setHelp((h) => !h)} aria-expanded={help}>
            {help ? 'Hide keys' : 'Keys'}
          </button>
        </div>
      </header>

      {help && !touch && mode !== 'tour' && (
        <section className="help" aria-label="Controls">
          <dl>
            {keys.map(([k, v]) => (
              <Fragment key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </Fragment>
            ))}
          </dl>
        </section>
      )}

      {mode === 'walk' && <div className="status">{STATUS_LABEL[status]}</div>}

      <footer className="hud-bottom">
        <div className="readout" ref={(el) => { hudReadout.el = el }} />
        {mode === 'free' && <div className="speed">{Math.round(speed)} m/s</div>}
      </footer>

      {touch && mode !== 'tour' && (
        <>
          <TouchJoystick />
          <div className="lifts">
            {mode === 'walk' && (
              <>
                <button className="lift" onPointerDown={() => pushAction('jump')}>Jump</button>
                <button className={`lift ${flying ? 'active' : ''}`} onPointerDown={() => pushAction('toggleFly')}>Fly</button>
              </>
            )}
            {(mode === 'free' || flying) && (
              <>
                <LiftButton dir={1} label="Up" />
                <LiftButton dir={-1} label="Down" />
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
