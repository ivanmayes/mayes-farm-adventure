import { useTakenCharacters } from '../net/roster'
import { PlayersHere } from './hud/PlayersHere'
import { LobbyHud } from './hud/LobbyHud'
import { Fragment, useEffect, useRef, useState } from 'react'
import { ActivityPanel } from './ActivityPanel'
import { ClimbHud } from './ClimbHud'
import { RaceHud } from './RaceHud'
import { DroneHud } from '../games/drone/DroneCockpit'
import { RecordsRoom, openRecords, useRecords } from './RecordsRoom'
import { useActivityHud, activeRun } from '../games/activities'
import { Wardrobe, openWardrobe, useWardrobe } from './Wardrobe'
import { AnimalPicker } from './AnimalPicker'
import { useWorld, type PlayerStatus } from '../world/store'
import type { StuckReason } from '../vehicles/sim'
import { pushAction } from '../controls/input'
import { CHARACTERS } from '../player/characters'
import { useHud, toggleMap, usePause, openPause, useTitle } from './hud/hudStore'
import { StartScreen } from './hud/StartScreen'
import { prewarmMapArt } from './hud/mapArt'
import { prewarmRoutes } from './hud/route'
import { useSettings } from './hud/settings'
import { PauseMenu } from './hud/PauseMenu'
import { MapScreen, PadGlyph } from './hud/MapScreen'
import { Minimap, Clock, GoalTracker } from './hud/Minimap'
import { Compass } from './hud/Compass'
import { useFade } from './hud/travel'
import { Icon } from './hud/Icon'
import './hud.css'
import './hud/hud-nav.css'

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
  swinging: 'Swinging',
  climbing: 'Climbing',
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
  driving: 'Driving',
  burrowing: 'Burrowing',
  scurrying: 'Scurrying',
  digging: 'Digging deep',
}

export const WALK_KEYS: [string, string][] = [
  ['Click', 'look with the mouse (Esc releases it)'],
  ['W A S D', 'move (camera-relative)'],
  ['Shift', 'sprint'],
  ['Z', 'walk / run toggle'],
  ['C', 'crouch'],
  ['Space', 'jump · swim up out of water'],
  ['Space Space / F', 'fly on/off (Minecraft style)'],
  ['Flying', 'Space/E up · Q/C down · Shift fast'],
  ['Trampoline', 'Space up = flip, hold = tuck · A/D twist · Q seat drop · C stop'],
  ['Scroll', 'camera distance'],
  ['1-9', 'animation tests (dance, roll, sit, ...)'],
  ['P', 'switch character'],
  ['G', 'debug view: skeleton + colliders'],
  ['E', 'get in / out of a vehicle · ride a horse or the bull'],
  ['B', 'be an animal (fox, eagle, horse, bull, bear, snake) · F back to you'],
  ['V', 'free camera · T tour · R respawn'],
  ['[ ]  ·  Y  ·  U', 'time of day · season · weather'],
  ['M  ·  `', 'sound on/off · performance readout'],
  ['Tab', 'map · fast travel'],
  ['K', 'records (every game\'s top scores)'],
  ['H  ·  F3  ·  Esc', 'this list · builder tools · menu'],
]

export const PAD_KEYS: [string, string][] = [
  ['Left stick', 'move (tilt a little to walk)'],
  ['Right stick', 'look'],
  ['A', 'jump · double-tap to fly · up while flying'],
  ['B', 'down while flying · seat drop on the trampoline'],
  ['Y', 'get in / out of a vehicle · fly on/off'],
  ['X', 'crouch'],
  ['LT / L3', 'sprint · fly fast'],
  ['LB / RB', 'camera in / out'],
  ['D-pad ↓', 'be an animal · Y back to you'],
  ['D-pad', 'animation tests'],
  ['Start / Select', 'menu (respawn is in it) / map'],
  ['Select, then →', 'records (every game\'s top scores)'],
]

export const DRIVE_KEYS: [string, string][] = [
  ['W / S', 'gas · brake, then reverse'],
  ['A / D', 'steer'],
  ['Space', 'handbrake'],
  ['X', '2WD / 4WD (truck, tractor)'],
  ['Z', 'low / high range (tractor)'],
  ['L', 'headlights'],
  ['N', 'horn'],
  ['R', 'recover: flip back over, or tow out'],
  ['Mouse · scroll', 'look around · camera distance'],
  ['E', 'get out'],
  ['Tab', 'map'],
]

export const DRIVE_PAD_KEYS: [string, string][] = [
  ['RT / LT', 'gas · brake, then reverse'],
  ['Left stick', 'steer'],
  ['A', 'handbrake'],
  ['X', '2WD / 4WD'],
  ['R3', 'low / high range (tractor)'],
  ['B', 'headlights'],
  ['L3', 'horn'],
  ['Start', 'recover: flip back over, or tow out'],
  ['Y', 'get out'],
]

/** What to tell the driver when the vehicle is stuck. */
const STUCK_HINT: Record<Exclude<StuckReason, ''>, string> = {
  flipped: "You've rolled it. Press R to put it back on its wheels.",
  flooded: 'The engine drowned in deep water. Press R to tow it out.',
  'high-centered': "High-centred: the wheels can't reach the ground. Rock it with W and S, or press R to tow it out.",
  'too-steep': "Too steep to get any grip. Back down (S), or press R to tow it to the last flat spot.",
  'deep-water': "Deep water: keep going! The engine is spluttering and will drown if you stay in too long.",
  mud: 'Stuck in the mud. Try 4WD (X), low range (Z), rocking it back and forth, or R to tow it out.',
  spinning: "Wheels are spinning without getting anywhere. Try 4WD (X), back up and take another line, or press R.",
}

/** The stuck hint in controller buttons: R is Start, Z is R3, W / S are the triggers. */
function padHint(hint: string) {
  return hint.replace(/\bR\b/g, 'Start').replace('(Z)', '(R3)').replace('with W and S', 'with RT and LT').replace('(S)', '(LT)')
}

function Dashboard() {
  const dash = useWorld((s) => s.dash)
  const driving = useWorld((s) => s.driving)
  const pad = useWorld((s) => s.gamepad)
  if (!driving) return null
  const hint = dash.stuck ? STUCK_HINT[dash.stuck] : ''
  return (
    <>
      <div className="dash" aria-label="Dashboard">
        <span className="dash-tach" aria-hidden="true">
          <i className={dash.tach > 0.88 ? 'red' : ''} style={{ width: `${Math.round(dash.tach * 100)}%` }} />
        </span>
        <span className="dash-gear" aria-label="Gear">{dash.gear}</span>
        <span className="dash-speed">{dash.speed}</span>
        <span className="dash-unit">mph</span>
        <span className={`dash-tag ${dash.fourWD ? 'on' : ''}`}>{dash.fourWD ? '4WD' : '2WD'}</span>
        {dash.hasRange && <span className={`dash-tag ${dash.lowRange ? 'on' : ''}`}>{dash.lowRange ? 'LOW' : 'HIGH'}</span>}
        {dash.lights && <span className="dash-tag on">LIGHTS</span>}
        <span className="dash-surface">{dash.surface}</span>
      </div>
      {hint && <div className="dash-hint" role="status">{pad ? padHint(hint) : hint}</div>}
    </>
  )
}

const FREE_KEYS: [string, string][] = [
  ['Click', 'look with the mouse (Esc releases it)'],
  ['W A S D', 'fly'],
  ['E or Space / Q or C', 'up / down'],
  ['Shift', 'fly faster'],
  ['Scroll', 'change speed'],
  ['V', 'back to the character'],
  ['T', 'start or stop the tour'],
  ['[ ]  ·  Y  ·  U', 'time of day · season · weather'],
  ['M  ·  `', 'sound on/off · performance readout'],
  ['Tab', 'map'],
]

/** "E · drive the four-wheeler" -> a keycap and the words. */
function Prompt({ text }: { text: string }) {
  const [key, ...rest] = text.split(' · ')
  // Pad buttons (the player swaps E for Y etc.) get the coloured controller cap.
  const padKey = /^(A|B|X|Y|LB|RB|LT|RT|Start|Select)$/.test(key)
  return (
    <div className="prompt" role="status">
      {rest.length ? <>{padKey ? <PadGlyph b={key} /> : <kbd className="keycap">{key}</kbd>}<span>{rest.join(' · ')}</span></> : <span>{text}</span>}
    </div>
  )
}

/** Found a place, finished a step, arrived: short notes that slide in and leave. */
function Toasts() {
  const toasts = useHud((s) => s.toasts)
  return (
    <ol className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <li key={t.id} className={`toast toast-${t.tone}`}>
          <span className="toast-icon" aria-hidden><Icon name={t.tone === 'goal' ? 'star' : t.tone === 'found' ? 'map-pin' : t.tone === 'spotted' ? 'paw-print' : 'zap'} size={16} /></span>
          <span className="toast-text">
            <strong>{t.title}</strong>
            {t.detail && <span>{t.detail}</span>}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** "The farmstead" in big letters for a few seconds when you walk into a named area. */
function AreaBanner() {
  const area = useHud((s) => s.area)
  if (!area) return null
  return <div key={area} className="area-banner" aria-live="polite">{area}</div>
}

/** Builder tools (F3): the old header, the status pill and the position readout. */
function DevLayer() {
  const mode = useWorld((s) => s.mode)
  const setMode = useWorld((s) => s.setMode)
  const reset = useWorld((s) => s.reset)
  const speed = useWorld((s) => s.speed)
  const status = useWorld((s) => s.status)
  const debug = useWorld((s) => s.debug)
  const toggleDebug = useWorld((s) => s.toggleDebug)
  const gamepad = useWorld((s) => s.gamepad)
  const character = useWorld((s) => s.character)
  const setCharacter = useWorld((s) => s.setCharacter)
  const taken = useTakenCharacters()
  const unlockAll = useHud((s) => s.unlockAll)
  return (
    <>
      <header className="hud-top">
        <div className="title">
          <h1>Farm Adventure</h1>
          <p>Builder tools · F3 hides{gamepad ? ` · ${gamepad}` : ''}</p>
        </div>
        {/* Drop focus after a click, so Enter or Space in the game doesn't press the button again */}
        <div className="buttons" onClick={(e) => (e.target as HTMLElement).closest('button')?.blur()}>
          <button className={mode === 'walk' ? 'active' : ''} onClick={() => setMode('walk')}>Play</button>
          <button className={mode === 'free' ? 'active' : ''} onClick={() => setMode('free')}>Free camera</button>
          <button className={mode === 'tour' ? 'active' : ''} onClick={() => setMode('tour')}>Tour</button>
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
                <option key={c.id} value={c.id} disabled={taken.has(c.id)}>
                  {c.name}{taken.has(c.id) ? ' (taken)' : ''}
                </option>
              ))}
            </select>
          </label>
          <button onClick={reset}>Respawn</button>
          <button className={debug ? 'active' : ''} onClick={toggleDebug}>Debug</button>
          <button onClick={unlockAll}>Unlock places</button>
        </div>
      </header>
      {mode === 'walk' && <div className="status">{STATUS_LABEL[status]}</div>}
      <footer className="hud-bottom">
        <div className="readout" ref={(el) => { hudReadout.el = el }} />
        {mode === 'free' && <div className="speed">{Math.round(speed)} m/s</div>}
      </footer>
    </>
  )
}

export function Hud() {
  const mode = useWorld((s) => s.mode)
  const flying = useWorld((s) => s.flying)
  const gamepad = useWorld((s) => s.gamepad)
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches)
  const driving = useWorld((s) => s.driving)
  const prompt = useWorld((s) => s.prompt)
  const mapOpen = useHud((s) => s.mapOpen)
  const dev = useHud((s) => s.dev)
  const help = useHud((s) => s.help)
  const helpSeen = useHud((s) => s.helpSeen)
  const fade = useFade((s) => s.on)
  const paused = usePause((s) => s.open)
  // Paint the map and build the route grid in the background while the farm loads and the start
  // screen is up, so pressing Play (or the first Tab) doesn't stall on them.
  const hmReady = useWorld((s) => s.heightmap)
  useEffect(() => { if (hmReady) prewarmMapArt(hmReady, () => prewarmRoutes(hmReady)) }, [hmReady])
  const title = useTitle((s) => s.open)
  const hudScale = useSettings((s) => s.hudScale)
  const showCompass = useSettings((s) => s.compass)
  const padHints = !!gamepad
  // A results card has the buttons (and the spot the prompt sits in): no ring prompt under it.
  const resultUp = useActivityHud((s) => !!s.result)

  // HUD keys: Tab map, K records, H controls, F3 builder tools, Esc menu. The map, menu and Records room handle their own keys while open.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || (e.target as HTMLElement)?.tagName === 'INPUT' || useHud.getState().mapOpen || useRecords.getState().open || useWardrobe.getState().open || usePause.getState().open || useTitle.getState().open) return
      if (e.code === 'Tab') { e.preventDefault(); toggleMap(true) }
      else if (e.code === 'KeyK' && !useActivityHud.getState().briefing && !activeRun()) openRecords(true)
      else if (e.code === 'KeyO' && !useActivityHud.getState().briefing && !activeRun()) openWardrobe(true)
      // Esc: the first press releases the mouse (the browser does that); the next opens the menu.
      // A start card or results card closes on Esc itself (ActivityPanel), so leave those alone.
      else if (e.code === 'Escape' && !document.pointerLockElement && !useActivityHud.getState().briefing && !useActivityHud.getState().result) { e.preventDefault(); openPause() }
      else if (e.code === 'F3') { e.preventDefault(); useHud.getState().toggleDev() }
      else if (e.code === 'KeyH') useHud.getState().toggleHelp()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const keys = mode === 'free' ? FREE_KEYS : driving ? (gamepad ? DRIVE_PAD_KEYS : DRIVE_KEYS) : gamepad ? PAD_KEYS : WALK_KEYS
  const play = mode !== 'tour'

  if (title) return <div className="hud"><StartScreen /></div>

  return (
    <div className={`hud ${dev ? 'hud--dev' : ''}`} style={{ '--hud-scale': hudScale } as React.CSSProperties}>
      {play && (
        <>
          {showCompass && <div className="nav-top"><Compass /></div>}
          <div className="nav-right">
            <Minimap />
            <Clock />
            <PlayersHere />
            {mode === 'walk' && <GoalTracker />}
          </div>
          <AreaBanner />
          <Toasts />
          <ActivityPanel />
          <RaceHud />
          <ClimbHud />
          <DroneHud />
          <LobbyHud />
          {mode === 'walk' && <AnimalPicker />}
        </>
      )}

      {dev && <DevLayer />}

      {help && !touch && play && (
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
      {!helpSeen && !touch && play && !help && (
        <div className="first-hint" aria-hidden>
          {padHints ? (
            <>
              <span><PadGlyph b="Select" /> map</span>
              <span><PadGlyph b="Start" /> menu</span>
            </>
          ) : (
            <>
              <span><kbd className="keycap">Tab</kbd> map</span>
              <span><kbd className="keycap">Esc</kbd> menu</span>
              <span><kbd className="keycap">H</kbd> controls</span>
            </>
          )}
        </div>
      )}

      {mode === 'walk' && prompt && !driving && !resultUp && <Prompt text={prompt} />}
      {mode === 'walk' && <Dashboard />}

      {touch && play && (
        <>
          <TouchJoystick />
          <div className="lifts">
            <button className="lift" onPointerDown={() => toggleMap(true)} aria-label="Map"><Icon name="map" /></button>
            {mode === 'walk' && (prompt || driving) && (
              <button className="lift" onPointerDown={() => pushAction('interact')}>{driving ? 'Get out' : 'Get in'}</button>
            )}
            {mode === 'walk' && driving && (
              <button className="lift" onPointerDown={() => pushAction('reset')}>Recover</button>
            )}
            {mode === 'walk' && !driving && (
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

      {mapOpen && <MapScreen />}
      <RecordsRoom />
      <Wardrobe />
      {paused && <PauseMenu />}
      <div className={`travel-fade ${fade ? 'on' : ''}`} aria-hidden />
    </div>
  )
}
