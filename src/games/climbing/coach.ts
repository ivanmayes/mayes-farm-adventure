/**
 * The climbing coach (Ivan, 2026-12-13: the kids couldn't tell what to do at the start, what the
 * holds meant, or how to win). Two parts:
 *
 * - The lesson: a player's first climb stops after Go and walks through it one step at a time
 *   (reach, pick a hold, what holds are, grip, rest ledges, the 3 stars). Each step waits for the
 *   player to DO the thing it shows, and the clock and the grip stand still until the lesson is over.
 *   It plays again until that player has topped out once with it.
 * - Tips: the first time a player meets a rest ledge, low grip, a jump, a loose block, a fossil or a
 *   fall, the game stops (or, for small things, just points) and shows what to do. Once each per player.
 *
 * Pure TypeScript: climber.ts asks `coachFreeze()` / `coachInput()` every frame and passes climb
 * events in; src/ui/ClimbHud.tsx draws `useClimbCoach` (the card) and points at `climbLive.coach*`.
 */
import { create } from 'zustand'
import { playerName } from '../players'
import { reach, resting, type ClimbEvent, type ClimbState } from './climb'
import type { ClimbInput } from './climber'
import { sfx } from '../../audio/sfx'

/** What the card points at: a hold on the wall, the aim ring, the grip ring, the height bar, the star strip. */
export type CoachTarget = { kind: 'hold'; hold: number } | { kind: 'aim' } | { kind: 'grip' } | { kind: 'height' } | { kind: 'stars' } | { kind: 'none' }
/** What finishes a step: a move, a press of reach to go on, chalk, resting, a jump caught, or time. */
export type CoachDo = 'move' | 'ack' | 'chalk' | 'rest' | 'jump' | 'catch' | 'timer'

export interface CoachStep {
  id: string
  title: string
  /** Body text. {reach}, {stick}, {chalk} become the right key for keyboard or pad. */
  text: string
  do: CoachDo
  target: CoachTarget
  /** Stop the clock and the grip while it's up. */
  freeze: boolean
  /** Lesson steps show "2 of 6". */
  n?: number
  of?: number
  /** Seconds a 'timer' step stays up. */
  secs?: number
}

const LESSON: Omit<CoachStep, 'n' | 'of'>[] = [
  { id: 'reach', title: 'Climb up!', text: 'The green ring is the hold you grab next. Press {reach} to reach for it.', do: 'move', target: { kind: 'aim' }, freeze: true },
  { id: 'stick', title: 'Pick a hold', text: 'Push {stick} and the green ring jumps to another glowing hold. Pick one, then press {reach}.', do: 'move', target: { kind: 'aim' }, freeze: true },
  { id: 'holds', title: 'Every hold is different', text: 'The tag says what the green ring is on. Big jugs are easy. Tiny crimps tire your hands fast. Press {reach} to go on.', do: 'ack', target: { kind: 'aim' }, freeze: true },
  { id: 'grip', title: 'This is your grip', text: 'Hanging on uses it up, and small holds use it faster. At zero you slip off. Press {reach} to go on.', do: 'ack', target: { kind: 'grip' }, freeze: true },
  { id: 'height', title: 'Get to the top', text: 'This bar is the whole wall. Blue marks are rest ledges: if you fall, the rope lowers you to the last one. Press {reach} to go on.', do: 'ack', target: { kind: 'height' }, freeze: true },
  { id: 'stars', title: 'Win all 3 stars', text: 'Reach the top. Don\'t fall. Beat the star time. The clock starts when you press {reach}!', do: 'ack', target: { kind: 'stars' }, freeze: true },
]

export const TIPS: Record<string, Omit<CoachStep, 'target'>> = {
  rest: { id: 'rest', title: 'A rest ledge!', text: 'The green ring is on the other half of the ledge. Press {reach} to put your other hand there: both hands on a ledge fills your grip back up.', do: 'rest', freeze: true },
  chalk: { id: 'chalk', title: 'Tired hands!', text: 'Your grip is getting low. Press {chalk} to chalk up and fill it. You have 3 chalks.', do: 'chalk', freeze: true },
  jump: { id: 'jump', title: 'Too far: jump!', text: 'A gold ring means a hold is too far to reach. Press {reach} to jump...', do: 'jump', freeze: true },
  catch: { id: 'catch', title: 'Now catch it!', text: 'Press {reach} again when the ring turns green!', do: 'catch', freeze: false },
  loose: { id: 'loose', title: 'Loose block', text: 'The brown block breaks 2 seconds after you grab it. Grab it and keep moving!', do: 'timer', freeze: false, secs: 4 },
  fossil: { id: 'fossil', title: 'A fossil!', text: 'The tag says fossil! Grab that hold to add it to your fossil hunt.', do: 'timer', freeze: false, secs: 3.5 },
  fall: { id: 'fall', title: 'The rope caught you', text: 'You go back to your last rest ledge. A fall loses the no-fall star, so rest and chalk before you get tired.', do: 'timer', freeze: false, secs: 5 },
}

const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
const KEY = (who: string) => `farm-adventure:climbing:coach:${who}`
interface Saved { lesson: boolean; tips: string[] }
function load(who: string): Saved {
  try {
    const j = JSON.parse(storage()?.getItem(KEY(who)) ?? '{}')
    return { lesson: !!j.lesson, tips: Array.isArray(j.tips) ? j.tips : [] }
  } catch { return { lesson: false, tips: [] } }
}
const save = (who: string, s: Saved) => storage()?.setItem(KEY(who), JSON.stringify(s))

/** Off: no lesson and no tips (the headless bot climbs turn it off for the timed checks). */
export const coachSettings = { enabled: true }

/** The card on screen (React reads it). */
export const useClimbCoach = create<{ step: CoachStep | null; tick: number }>(() => ({ step: null, tick: 0 }))

const coach = {
  on: false,
  who: '',
  saved: { lesson: false, tips: [] } as Saved,
  lesson: [] as CoachStep[],
  step: null as CoachStep | null,
  t: 0,
  /** The lesson ran in this climb (a top then marks it learned). */
  lessonRan: false,
  /** A frame with a press on it that the coach used up (so it doesn't also make a move). */
  ate: false,
}

function show(step: CoachStep | null) {
  coach.step = step
  coach.t = 0
  useClimbCoach.setState((s) => ({ step, tick: s.tick + 1 }))
  if (step) sfx.ding(0.2)
}

/** A climb starts: the lesson if this player hasn't learned yet. `tips` false: no coaching at all. */
export function startCoach(opts: { lesson: boolean; tips?: boolean }) {
  coach.who = playerName()
  coach.saved = load(coach.who)
  coach.on = coachSettings.enabled && opts.tips !== false
  coach.lessonRan = false
  coach.lesson = []
  if (coach.on && opts.lesson && !coach.saved.lesson) {
    coach.lesson = LESSON.map((s, i) => ({ ...s, n: i + 1, of: LESSON.length }))
    coach.lessonRan = true
  }
  show(null)
}

export function stopCoach() {
  coach.on = false
  coach.lesson = []
  show(null)
}

/** Forget what this player has learned (the lesson and tips play again). */
export function resetCoach(who = playerName()) { storage()?.removeItem(KEY(who)) }

const seen = (id: string) => coach.saved.tips.includes(id)
function markSeen(id: string) {
  if (seen(id)) return
  coach.saved.tips.push(id)
  save(coach.who, coach.saved)
}
function tip(id: string, target: CoachTarget) {
  if (seen(id) || coach.step) return false
  markSeen(id)
  show({ ...TIPS[id], target })
  return true
}

function next() {
  const was = coach.step
  if (was?.n && was.n === was.of) sfx.go()
  show(coach.lesson.shift() ?? null)
}

/** Grip, time and the activity clock stand still while this is true. */
export const coachFreeze = () => !!(coach.on && (coach.step ? coach.step.freeze : coach.lesson.length > 0))
/** The lesson isn't over yet (its first step is waiting for the countdown to end). */
export const coachBusy = () => !!(coach.step || coach.lesson.length)

/**
 * Once a frame while on the wall and not locked, before the input is used. Returns the input the
 * climb should see: an 'ack' step eats the reach press, and while a step waits for one thing the
 * other actions are held back (no chalk while it's teaching a move, no jumping off mid-lesson).
 */
export function coachInput(s: ClimbState, inp: ClimbInput, aimAny: number, dt: number): ClimbInput {
  coach.ate = false
  if (!coach.on) return inp
  // The lesson starts as soon as you can move.
  if (!coach.step && coach.lesson.length) next()
  const st = coach.step
  if (!st) { watch(s, aimAny); return inp }
  coach.t += dt
  if (st.do === 'timer') {
    if (coach.t > (st.secs ?? 4)) show(null)
    return inp
  }
  if (st.do === 'ack') {
    // A short beat first, so a press meant for the step before doesn't skip this one.
    if (coach.t > 0.35 && (inp.reach || inp.left || inp.right)) { coach.ate = true; next() }
    return { ...inp, reach: false, left: false, right: false, chalk: false, letGo: false }
  }
  if (st.do === 'chalk') return { ...inp, reach: false, left: false, right: false, letGo: false }
  if (st.do === 'move' || st.do === 'rest' || st.do === 'jump') return { ...inp, chalk: false, letGo: st.do === 'rest' ? inp.letGo : false }
  return inp
}

/** After the input: any climb events this frame. */
export function coachEvents(s: ClimbState, events: ClimbEvent[]) {
  if (!coach.on) return
  for (const e of events) {
    const st = coach.step
    if (e.kind === 'top') {
      if (coach.lessonRan && !coach.saved.lesson) { coach.saved.lesson = true; save(coach.who, coach.saved) }
      show(null)
      return
    }
    if (st?.do === 'move' && e.kind === 'move') { next(); continue }
    if (st?.do === 'chalk' && e.kind === 'chalk') { show(null); continue }
    if (st?.do === 'jump' && e.kind === 'jump') { show({ ...TIPS.catch, target: { kind: 'hold', hold: e.hold } }); continue }
    if (st?.do === 'catch' && (e.kind === 'catch' || e.kind === 'fall')) { show(null); if (e.kind === 'catch') continue }
    if (st?.do === 'rest' && e.kind === 'move' && !resting(s)) {
      // Went somewhere else: let it go, and show it at the next ledge instead.
      coach.saved.tips = coach.saved.tips.filter((t) => t !== 'rest')
      show(null)
    }
    if (e.kind === 'fall' && e.why !== 'letgo' && !coach.lesson.length) tip('fall', { kind: 'grip' })
    if (e.kind === 'move' && e.type === 'ledge' && !resting(s)) {
      const pair = s.route.rests.find(([a, b]) => a === e.hold || b === e.hold)
      if (pair) tip('rest', { kind: 'hold', hold: pair[0] === e.hold ? pair[1] : pair[0] })
    }
  }
  if (coach.step?.do === 'rest' && resting(s)) show(null)
}

/** No step up: look for the first time something new comes up. */
function watch(s: ClimbState, aimAny: number) {
  if (s.falling > 0 || s.dyno || s.busy > 0) return
  if (s.grip < 45 && s.chalk > 0 && !resting(s)) { tip('chalk', { kind: 'grip' }); return }
  if (aimAny < 0) return
  const h = s.route.holds[aimAny]
  const far = reach(s, 'l', aimAny) !== 1 && reach(s, 'r', aimAny) !== 1
  if (far) { tip('jump', { kind: 'aim' }); return }
  if (h.type === 'loose' && s.level === 'climber') { tip('loose', { kind: 'aim' }); return }
  if (h.fossil && !s.fossils.has(aimAny)) tip('fossil', { kind: 'aim' })
}

/** A hold the coach wants the green ring on when the stick is left alone (the other half of a rest ledge), or -1. */
export function coachAimHint() {
  const t = coach.on ? coach.step?.target : undefined
  return coach.step?.do === 'rest' && t?.kind === 'hold' ? t.hold : -1
}

/** For the test hooks. */
export const coachSnapshot = () => ({ on: coach.on, step: coach.step?.id ?? null, left: coach.lesson.length, learned: coach.saved.lesson, tips: [...coach.saved.tips] })
/** The coach used this frame's press. */
export const coachAte = () => coach.ate
