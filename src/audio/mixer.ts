/**
 * The sound mix: one AudioContext for the whole game and a bus for each kind of
 * sound, so the pause menu's sliders, the M mute and ducking reach everything.
 *
 *   music ─┐                         (ducked under big moments and in menus)
 *   ambience ─┤ (ducked a little in menus)
 *   effects ──┼─> master (volume × mute) ─> limiter ─> speakers
 *   engines ──┤ (vehicles, the drone)
 *   animals ──┘ (farm animals and wildlife calls)
 *
 *   const c = audioCtx(); if (c) node.connect(bus('engines'))
 *   duck('stinger')        // music dips for a fanfare, then comes back
 *
 * Silent in ?test mode (audioCtx() is null), but mixState still tracks what the
 * mix would do, so tests can read it.
 */
import { TEST_MODE } from '../debug/testHooks'
import { settings, useSettings } from '../ui/hud/settings'

export type BusName = 'music' | 'ambience' | 'effects' | 'engines' | 'animals'

export const MUTE_KEY = 'farm-adventure:muted'

/**
 * Fixed trims under the sliders, so a slider at full is a sensible level. Engines sit
 * well under the effects (Ivan: the drone and boost were too loud), music under everything.
 */
export const TRIM: Record<BusName, number> = { music: 0.26, ambience: 0.8, effects: 0.9, engines: 0.75, animals: 0.5 }

/** Ducks: how far each pulls the music (and ambience) down, as a gain multiplier, and for how long. */
const DUCKS = {
  /** A fanfare, a cheer, a medal jingle: music dips under it. */
  stinger: { music: 0.35, ambience: 0.8, hold: 1.8 },
  /** A short alert (a countdown beep, "spotted!"). */
  blip: { music: 0.7, ambience: 1, hold: 0.5 },
} as const
export type DuckKind = keyof typeof DUCKS

/** What the mix is doing (tests and the console read it; it updates in ?test mode too). */
export const mixState = {
  muted: false,
  /** Current duck multipliers. */
  duck: { music: 1, ambience: 1 },
  /** A menu or the map is open: music and ambience sit lower. */
  menu: false,
  ducks: 0,
}

let ctx: AudioContext | null = null
let master: GainNode | null = null
const buses = new Map<BusName, GainNode>()
const duckers = new Map<'music' | 'ambience', GainNode>()
let duckUntil = 0
let duckKind: DuckKind | null = null

const readMuted = () => typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1'
mixState.muted = readMuted()

/** The shared AudioContext, made on first use; null in ?test mode or without Web Audio. */
export function audioCtx(): AudioContext | null {
  if (TEST_MODE || typeof AudioContext === 'undefined') return null
  if (!ctx) {
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' })
    } catch {
      return null
    }
    build(ctx)
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

/** The input of a bus (connect sounds here instead of ctx.destination). */
export function bus(name: BusName): AudioNode {
  const c = audioCtx()
  if (!c) throw new Error('bus() without an AudioContext')
  return buses.get(name)!
}

export const isMuted = () => mixState.muted

function build(c: AudioContext) {
  // A gentle limiter so a pile-up of sounds never clips or blasts.
  const limiter = c.createDynamicsCompressor()
  limiter.threshold.value = -10
  limiter.knee.value = 8
  limiter.ratio.value = 8
  limiter.attack.value = 0.004
  limiter.release.value = 0.25
  limiter.connect(c.destination)
  master = c.createGain()
  master.connect(limiter)
  for (const name of ['music', 'ambience', 'effects', 'engines', 'animals'] as BusName[]) {
    const g = c.createGain()
    if (name === 'music' || name === 'ambience') {
      const d = c.createGain()
      g.connect(d).connect(master)
      duckers.set(name, d)
    } else g.connect(master)
    buses.set(name, g)
  }
  applyLevels()
  useSettings.subscribe(applyLevels)
}

/** Slider value for each bus. */
function slider(name: BusName) {
  const s = settings()
  return name === 'music' ? s.music : name === 'ambience' ? s.ambience : name === 'engines' ? s.engines : name === 'animals' ? s.animals : s.effects
}

function applyLevels() {
  if (!ctx || !master) return
  const t = ctx.currentTime
  master.gain.setTargetAtTime(mixState.muted ? 0 : settings().volume, t, 0.05)
  for (const [name, g] of buses) g.gain.setTargetAtTime(TRIM[name] * slider(name), t, 0.05)
}

/** Mute or unmute everything (M), remembered between visits. */
export function setMuted(m: boolean) {
  mixState.muted = m
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0') } catch { /* private mode */ }
  applyLevels()
}

/** Dip the music (and a little of the ambience) under a big moment. */
export function duck(kind: DuckKind = 'stinger') {
  const now = performance.now() / 1000
  const d = DUCKS[kind]
  // A smaller duck doesn't cut a bigger one short.
  if (duckKind && now < duckUntil && DUCKS[duckKind].music < d.music) return
  duckKind = kind
  duckUntil = now + d.hold
  mixState.ducks++
  updateDucks()
}

/** Menus (pause, map, records) hold the music and outdoors lower. */
export function setMenu(open: boolean) {
  if (mixState.menu === open) return
  mixState.menu = open
  updateDucks()
}

/** Called a few times a second by the music director, to let ducks recover. */
export function updateDucks() {
  const now = performance.now() / 1000
  const d = duckKind && now < duckUntil ? DUCKS[duckKind] : null
  if (!d) duckKind = null
  const menu = mixState.menu ? 0.55 : 1
  const m = (d?.music ?? 1) * menu, a = (d?.ambience ?? 1) * (mixState.menu ? 0.7 : 1)
  if (m === mixState.duck.music && a === mixState.duck.ambience) return
  const down = m < mixState.duck.music
  mixState.duck.music = m
  mixState.duck.ambience = a
  if (!ctx) return
  const t = ctx.currentTime
  // Dip fast, come back slowly.
  duckers.get('music')?.gain.setTargetAtTime(m, t, down ? 0.06 : 0.6)
  duckers.get('ambience')?.gain.setTargetAtTime(a, t, down ? 0.08 : 0.8)
}

// M mutes and unmutes everything; the first click or key starts the audio (browsers need a gesture).
if (typeof window !== 'undefined' && !TEST_MODE) {
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat && !(e.target instanceof HTMLInputElement)) setMuted(!mixState.muted)
  })
  const wake = () => { audioCtx() }
  window.addEventListener('pointerdown', wake)
  window.addEventListener('keydown', wake)
  window.addEventListener('gamepadconnected', wake)
}
