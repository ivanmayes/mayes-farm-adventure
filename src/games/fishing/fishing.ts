/**
 * Pond fishing in the open world: the rod as a held tool (aim.ts), the line
 * (session.ts), the journal, Helper / Normal / Pro, and what the HUD and the
 * scene read. Ticked once a frame from <Games/> (tickFishing), so it runs
 * before the player moves.
 *
 *   takeRod()        give the player the rod (the rack, the derby)
 *   putRodBack()     take it away (ends any line)
 *
 * With the rod: hold left click / RT and let go to cast, Space / A (or a fresh
 * click / RT) to hook on the dunk, hold left click / RT to reel, Q / B to reel
 * in early. While the line is out the player stands still facing the bobber.
 */
import { create } from 'zustand'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { pondAt } from '../../world/water'
import { useTime } from '../../world/time'
import { equipTool, heldTool, type Tool } from '../aim'
import { launch, removeProjectile, type Projectile } from '../projectiles'
import { emitGameEvent } from '../events'
import { fx } from '../fx'
import { freezePlayer, playerRequests } from '../playerApi'
import { activeRun, type Difficulty, type GameControl } from '../activities'
import { frameInput } from '../../controls/frameInput'
import { sfx } from '../../audio/sfx'
import { rumble } from '../../controls/rumble'
import { MODES, MODE_ORDER, weightLb, type ModeId, type Species } from './species'
import { JUMP_TIME, LEAP_TIME, LineSession, OUTCOME_TEXT, type LineState, type Outcome, type SessionEvent, type SessionInput } from './session'
import { loadJournal, recordCatch, type Journal } from './journal'
import { feelBite, feelCast, feelCatch, feelEnd, feelReel } from './feel'

/** The rod's keys: the derby's controls strip, and the strip while you fish freely. */
export const FISHING_CONTROLS: GameControl[] = [
  { key: 'Hold click', pad: 'Hold RT', label: 'cast · reel' },
  { key: 'Space', pad: 'A', label: 'hook' },
  { key: 'Q', pad: 'B', label: 'reel in' },
  { key: 'Right mouse', pad: 'LT', label: 'aim' },
]

// ---- Mode (Helper / Normal / Pro), kept in the browser ----
const MODE_KEY = 'farm-adventure:fishing:mode'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
function loadMode(): ModeId {
  const v = storage()?.getItem(MODE_KEY)
  return v === 'helper' || v === 'normal' || v === 'pro' ? v : 'normal'
}

/** What the fishing panel shows. Updated on changes and ~10 times a second while a fish fights. */
export interface FishingHud {
  rod: boolean
  state: LineState
  mode: ModeId
  tension: number
  /** A message under the prompt ("Bluegill! 7.5 in · New best!", "The line snapped") and when it goes. */
  message: string
  messageUntil: number
  journal: Journal
  /** The fish is making a run (ease off!). */
  running: boolean
  /** Metres of line out while a fish fights. */
  distance: number
  /** The catch being shown off, for the big card. */
  caught: Caught | null
}

export interface Caught {
  species: Species
  length: number
  weight: number
  newBest: boolean
  /** Counts in the derby (not a boot or a turtle). */
  scores: boolean
}

export const useFishingHud = create<FishingHud>(() => ({
  rod: false, state: 'idle', mode: loadMode(), tension: 0, message: '', messageUntil: 0, journal: loadJournal(loadMode()),
  running: false, distance: 0, caught: null,
}))

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export const DERBY_ID = 'fishing-derby'

/** Helper / Normal / Pro as the derby's levels: one best per mode, the card and the sign change the same setting. */
export const FISHING_DIFFICULTY: Difficulty = {
  label: 'Fishing mode',
  levels: MODE_ORDER.map((id) => ({ id, name: MODES[id].name })),
  current: () => fishingMode(),
  set: (id) => setFishingMode(id as ModeId),
}

export const fishingMode = () => useFishingHud.getState().mode
export function setFishingMode(mode: ModeId) {
  storage()?.setItem(MODE_KEY, mode)
  useFishingHud.setState({ mode, journal: loadJournal(mode) })
}
export function cycleFishingMode(): ModeId {
  const next = MODE_ORDER[(MODE_ORDER.indexOf(fishingMode()) + 1) % MODE_ORDER.length]
  setFishingMode(next)
  return next
}

// ---- The game's state ----
export const fishing = {
  hm: null as Heightmap | null,
  session: null as unknown as LineSession,
  /** The bobber while it flies (a projectile); null once it floats. */
  lure: null as Projectile | null,
  /** The fish held up after landing it. */
  held: null as { species: Species; length: number } | null,
  /** Where the player stands. */
  at: { x: 0, z: 0 },
  rng: Math.random as () => number,
  /** ?test only: hold the reel without a mouse (headless browsers have no pointer lock). */
  testReel: false,
  reelClick: 0,
  hudClock: 0,
  /** Where the player stood when casting: a respawn or fast travel away from it ends the line. */
  castFrom: { x: 0, z: 0 },
  /** The pond whose rack the rod came from (its rack shows empty). */
  rackFrom: 'house-pond',
  /** The catch jingle, played once the fish is in your hands. */
  jingle: null as { at: number; big: boolean; species: Species; weight: number } | null,
  /** The camera framing while the line is out (reused each frame). */
  focus: { at: new THREE.Vector3(), pitch: -0.5, dist: 5.5 },
  /** Seconds into a jump during the fight, or -1 (FishingView draws the leap). */
  jump: -1,
  /** The fish going back in the pond after you hold it up, or null (FishingView draws it). */
  release: null as { species: Species; length: number; from: THREE.Vector3; to: THREE.Vector3; t: number } | null,
  /** Where the caught fish is held up (FishingView draws it there; the camera looks at it). */
  hold: new THREE.Vector3(),
}

/** The pose you hold a catch up in: both hands together out in front of your chest. */
export const HOLD_CLIP = 'Pistol_Idle_Loop'

/** Where you hold the caught fish up: in your hands (the hold pose brings them up in front of your chest). */
export function holdPoint(out: THREE.Vector3): THREE.Vector3 {
  const h = fishing.session.heading
  const hand = playerRequests.hand
  return out.set(hand.x + Math.sin(h) * 0.12, hand.y + 0.04, hand.z + Math.cos(h) * 0.12)
}

function message(text: string, secs: number) {
  useFishingHud.setState({ message: text, messageUntil: now() + secs * 1000 })
}

function onSessionEvent(e: SessionEvent) {
  const b = fishing.session.bobber
  switch (e.type) {
    case 'plop':
      fx.ripple(b.x, b.y, b.z, 0.5)
      feelCast(b, Math.hypot(b.x - fishing.castFrom.x, b.z - fishing.castFrom.z))
      break
    case 'nibble':
      fx.ripple(b.x, b.y, b.z, 0.25)
      sfx.nibble()
      rumble(0, 0.25, 70)
      break
    case 'bite':
      fx.splash(b.x, b.y, b.z, 0.35)
      sfx.splash(0.4)
      rumble(0.7, 0.3, 220)
      feelBite(b)
      break
    case 'hooked':
      sfx.whoosh(0.4)
      sfx.splash(0.5)
      break
    case 'run':
      sfx.drag()
      fx.splash(b.x, b.y, b.z, 0.4)
      rumble(0.5, 0.8, 600)
      break
    case 'jump':
      fishing.jump = 0
      fx.splash(b.x, b.y, b.z, 0.7)
      sfx.splash(0.7)
      rumble(0.9, 0.4, 250)
      break
    case 'landed': {
      const weight = weightLb(e.species, e.length)
      const shown = useFishingHud.getState()
      const journal = shown.mode === e.mode ? { ...shown.journal } : loadJournal(e.mode)
      const newBest = recordCatch(journal, e.mode, e.species.id, e.length)
      if (shown.mode === e.mode) useFishingHud.setState({ journal })
      fishing.held = { species: e.species, length: e.length }
      // It leaps out of the water into your hands (FishingView), then you hold it up for the card.
      fx.splash(b.x, b.y, b.z, 0.8)
      sfx.splash(0.9)
      fishing.jingle = { at: LEAP_TIME, big: newBest, species: e.species, weight }
      fishing.jump = -1
      rumble(0.6, 0.6, 300)
      useFishingHud.setState({ caught: { species: e.species, length: e.length, weight, newBest, scores: e.species.scores } })
      emitGameEvent('fishing:catch', { species: e.species.id, length: e.length, weight, newBest })
      break
    }
    case 'end':
      fishing.held = null
      fishing.jingle = null
      if (useFishingHud.getState().caught) useFishingHud.setState({ caught: null })
      feelEnd(e.outcome)
      if (e.outcome === 'snapped') sfx.snap()
      else if (e.outcome !== 'reeledIn') sfx.fail()
      if (e.outcome !== 'reeledIn') message(OUTCOME_TEXT[e.outcome], 1.5)
      if (fishing.lure) { removeProjectile(fishing.lure); fishing.lure = null }
      break
  }
}

/** Seconds the released fish flies from your hands back to the water. */
export const RELEASE_TIME = 0.6

/** Putting the fish away: it flips out of your hands back into the pond, a couple of metres out. */
function letItGo() {
  const held = fishing.held
  if (!held) return
  const s = fishing.session
  const from = holdPoint(new THREE.Vector3())
  const h = s.heading
  let to: THREE.Vector3 | null = null
  for (const d of [3, 2, 4, 1.5, 5]) {
    const x = fishing.at.x + Math.sin(h) * d, z = fishing.at.z + Math.cos(h) * d
    const pond = pondAt(x, z)
    if (pond) { to = new THREE.Vector3(x, pond.level, z); break }
  }
  if (!to) to = new THREE.Vector3(s.bobber.x, s.bobber.y, s.bobber.z)
  fishing.release = { species: held.species, length: held.length, from, to, t: 0 }
  sfx.whoosh(0.3)
}

/** Pond water depth under (x, z): 0 on land and in creeks. */
export function depthAt(x: number, z: number): number {
  const p = pondAt(x, z)
  if (!p || !fishing.hm) return 0
  return Math.max(0, p.level - sampleHeight(fishing.hm, x, z))
}

fishing.session = new LineSession({
  rng: () => fishing.rng(),
  mode: fishingMode,
  hour: () => useTime.getState().hour,
  depthAt,
  emit: onSessionEvent,
})

/** Sends the bobber out from `origin` at `velocity` (the rod tool's fire, and the test hook). */
export function castLine(origin: { x: number; y: number; z: number }, velocity: { x: number; y: number; z: number }) {
  const s = fishing.session
  if (!s.cast()) return
  fishing.held = null
  sfx.whoosh(0.5)
  const from = { ...fishing.at }
  fishing.castFrom = from
  fishing.lure = launch({
    kind: 'lure', pos: new THREE.Vector3(origin.x, origin.y, origin.z), vel: new THREE.Vector3(velocity.x, velocity.y, velocity.z),
    floats: true, bounce: 0, life: 12,
    onEvent: (ev, p) => {
      if (fishing.lure !== p) return
      if (ev.type === 'water') {
        fishing.lure = null
        removeProjectile(p)
        s.splashdown(ev.point.x, ev.point.y, ev.point.z, from.x, from.z)
      } else if (ev.type === 'ground' || ev.type === 'solid' || ev.type === 'rest' || ev.type === 'gone') {
        fishing.lure = null
        removeProjectile(p)
        s.missed()
      }
    },
  })
}

/** Lobs the bobber from `origin` so it comes down at (x, z) (test hook: headless browsers have no pointer lock to click with). */
export function castAt(x: number, z: number, origin: { x: number; y: number; z: number }) {
  const T = 0.9, g = 9.81
  const y = pondAt(x, z)?.level ?? (fishing.hm ? sampleHeight(fishing.hm, x, z) : origin.y)
  castLine(origin, { x: (x - origin.x) / T, y: (y - origin.y + 0.5 * g * T * T) / T, z: (z - origin.z) / T })
}

export const rodTool: Tool = {
  id: 'rod', name: 'Fishing rod', speed: 15, minSpeed: 5, chargeTime: 0.85, gravity: 9.81, arc: true, loft: 14, cooldown: 0.5,
  clip: { aim: 'Pistol_Aim_Neutral', fire: 'OverhandThrow' },
  fire: (shot) => castLine(shot.origin, shot.velocity),
}

export const rodHeld = () => heldTool() === rodTool

export function takeRod(from = 'house-pond') {
  if (rodHeld()) return
  fishing.rackFrom = from
  equipTool(rodTool)
  sfx.pickup()
  useFishingHud.setState({ rod: true })
}

/** Ends the line (quietly without an outcome) and takes the bobber out of the air. */
export function endLine(outcome?: Outcome) {
  fishing.session.end(outcome)
  fishing.held = null
  if (fishing.lure) { removeProjectile(fishing.lure); fishing.lure = null }
}

export function putRodBack() {
  endLine()
  if (rodHeld()) equipTool(null)
  useFishingHud.setState({ rod: false, state: 'idle', tension: 0 })
}

/** This frame's fishing buttons from the shared input. */
export function readFishingInput(): SessionInput {
  const a = frameInput.actions
  return { hook: a.has('jump') || a.has('fire'), reel: frameInput.fireHeld || fishing.testReel, reelIn: a.has('seatDrop') }
}

/**
 * Once a frame. `at` is where the player stands (the motor; tests pass their own),
 * `input` this frame's buttons (default: the shared input).
 */
export function tickFishing(dt: number, at?: { x: number; z: number }, input?: SessionInput) {
  const s = fishing.session
  const held = rodHeld()
  if (useFishingHud.getState().rod !== held) useFishingHud.setState({ rod: held })
  if (!held && s.lineOut) putRodBack()
  if (at) { fishing.at.x = at.x; fishing.at.z = at.z }
  if (s.lineOut && Math.hypot(fishing.at.x - fishing.castFrom.x, fishing.at.z - fishing.castFrom.z) > 3) endLine('reeledIn')
  if (fishing.release) {
    const r = fishing.release
    r.t += dt
    if (r.t >= RELEASE_TIME) {
      fx.splash(r.to.x, r.to.y, r.to.z, 0.6)
      fx.ripple(r.to.x, r.to.y, r.to.z, 0.6)
      sfx.splash(0.6)
      fishing.release = null
    }
  }
  if (fishing.jump >= 0) {
    fishing.jump += dt
    if (fishing.jump >= JUMP_TIME || s.state !== 'fight') {
      if (s.state === 'fight') { fx.splash(s.bobber.x, s.bobber.y, s.bobber.z, 0.6); sfx.splash(0.5) }
      fishing.jump = -1
    }
  }
  if (!s.lineOut) {
    fishing.held = null
    fishing.jingle = null
    if (useFishingHud.getState().caught) useFishingHud.setState({ caught: null })
    return syncHud(dt, true)
  }

  // Line out: stand still, face the bobber, and don't take off on a double Space.
  freezePlayer(0.2)
  const a = frameInput.actions
  a.delete('toggleFly')
  a.delete('doubleTap')
  const target = s.state === 'flying' && fishing.lure ? fishing.lure.pos : s.bobber
  if (s.state !== 'landed') playerRequests.face = Math.atan2(target.x - fishing.at.x, target.z - fishing.at.z)

  const inp = input ?? readFishingInput()
  const wasLanded = s.state === 'landed' && fishing.held
  s.step(dt, inp)
  if (wasLanded && s.state === 'idle') letItGo()
  if (s.state === 'fight' && inp.reel) {
    fishing.reelClick -= dt
    if (fishing.reelClick <= 0) { fishing.reelClick = 0.09; sfx.reel(s.fight?.tension ?? 0.5) }
  }
  if (s.state === 'fight') feelReel(dt, s.bobber, inp.reel, s.fight!.tension, s.fight!.runLeft > 0)
  if (s.state === 'fight' && fishing.rng() < dt * (s.fight!.runLeft > 0 ? 8 : 2)) fx.ripple(s.bobber.x, s.bobber.y, s.bobber.z, 0.3)
  if (s.state === 'floating' || s.state === 'bite' || s.state === 'fight') {
    // Frame the action: look out over the water toward the bobber from a bit higher up.
    fishing.focus.at.set(s.bobber.x, s.bobber.y, s.bobber.z)
    playerRequests.focus = fishing.focus
  }
  if (s.state === 'landed') {
    // Show it off: hold still facing the water, the camera comes round in front.
    playerRequests.face = s.heading
    // Hold it up, and the camera swings round in front (aimed between the fish and your face).
    playerRequests.pose = HOLD_CLIP
    playerRequests.showcase = holdPoint(fishing.hold).setY(fishing.hold.y + 0.15)
    if (fishing.jingle && s.t >= fishing.jingle.at) {
      const j = fishing.jingle
      const hold = holdPoint(new THREE.Vector3())
      const pitch = feelCatch(hold, { x: fishing.at.x, y: hold.y - 1.3, z: fishing.at.z }, j.species, j.weight, j.big)
      if (j.big) sfx.fanfare()
      else sfx.caught(pitch)
      fishing.jingle = null
    }
  }
  syncHud(dt, false)
}

function syncHud(dt: number, idle: boolean) {
  const s = fishing.session
  const h = useFishingHud.getState()
  const tension = s.fight?.tension ?? 0
  const running = s.state === 'fight' && s.fight!.runLeft > 0
  const distance = s.state === 'fight' ? Math.round(s.fight!.distance) : 0
  fishing.hudClock += dt
  if (h.state !== s.state || h.running !== running || (!idle && fishing.hudClock >= 0.1 && (Math.abs(h.tension - tension) > 0.005 || h.distance !== distance))) {
    fishing.hudClock = 0
    useFishingHud.setState({ state: s.state, tension, running, distance })
  }
}

/** The prompt for where you are in the cast (keys for keyboard or pad). */
export function fishingPrompt(state: LineState, pad: boolean, mode: ModeId): string {
  const fire = pad ? 'RT' : 'click'
  switch (state) {
    case 'idle': return `Hold ${fire} and let go to cast`
    case 'flying': return 'Casting...'
    case 'floating': return MODES[mode].autoHook > 0 ? 'Wait for a bite' : `Wait for the dunk, then ${pad ? 'A' : 'Space'}`
    case 'bite': return MODES[mode].autoHook > 0 ? 'A bite!' : `Hook it! ${pad ? 'A' : 'Space'}`
    case 'fight': return `Hold ${fire} to reel, ease off in the stripes`
    case 'landed': return 'Got it!'
  }
}

/** For test hooks and render_game_to_text. */
export function fishingState() {
  const s = fishing.session
  const h = useFishingHud.getState()
  const r2 = (n: number) => Math.round(n * 100) / 100
  return {
    rod: rodHeld(), state: s.state, mode: h.mode,
    bobber: s.lineOut ? { x: r2(s.bobber.x), z: r2(s.bobber.z) } : null,
    depth: r2(s.depth), species: s.species?.id ?? null, length: s.species ? s.length : null,
    tension: r2(s.fight?.tension ?? 0), distance: r2(s.fight?.distance ?? 0),
    held: fishing.held ? { species: fishing.held.species.id, length: fishing.held.length } : null,
    message: h.messageUntil > now() ? h.message : '',
    journal: Object.fromEntries(Object.entries(h.journal).map(([k, v]) => [k, v.count])),
    derby: activeRun()?.spec.id === DERBY_ID,
    jumping: fishing.jump >= 0,
    releasing: !!fishing.release,
  }
}
