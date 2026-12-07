/**
 * Trampoline tricks: somersaults, twists and seat drops, how a landing is graded,
 * what a trick is called and what it scores. Pure maths, no three.js scene code,
 * so the player, the mini games and Node checks share it.
 *
 * A somersault spins fast while tucked (jump held) and slower once you open out
 * (jump let go). An open body "spots the landing": it stops turning when it
 * comes round to upright, so letting go early is safe if there's time to come
 * round, and holding the tuck too long over-rotates.
 */
import { BOUNCE, GRAVITY } from '../../world/trampolines'

export type AssistLevel = 'little' | 'normal' | 'pro'
export type Grade = 'clean' | 'wobbly' | 'flop'

export interface Assist {
  name: string
  /** How early before landing a jump press still pumps you higher, seconds. */
  pumpWindow: number
  /** Degrees from upright at touchdown that still count as clean / wobbly. */
  clean: number
  wobbly: number
  /** Flips come round on their own, on a timer (the original trampoline). */
  autoFlip: boolean
  /** Show the green "press now" ring on the mat. */
  pumpRing: boolean
}

export const ASSIST: Record<AssistLevel, Assist> = {
  little: { name: 'Little bouncer', pumpWindow: 0.45, clean: Infinity, wobbly: Infinity, autoFlip: true, pumpRing: true },
  normal: { name: 'Normal', pumpWindow: 0.3, clean: 30, wobbly: 70, autoFlip: false, pumpRing: true },
  pro: { name: 'Pro', pumpWindow: 0.2, clean: 18, wobbly: 60, autoFlip: false, pumpRing: false },
}
export const ASSIST_ORDER: AssistLevel[] = ['little', 'normal', 'pro']

const TAU = Math.PI * 2
/** Spin rates, rad/s: a tucked flip takes 0.5 s, opening out slows it ~2.5x, a full twist takes 0.6 s. */
export const SPIN = { tuck: 12.6, open: 5, twist: TAU / 0.6 }
/** A flip can only start on a bounce at least this fast (m/s) and while still rising. */
export const FLIP_MIN_SPEED = 6.5
/** Bounce speed after a wobbly landing (share of normal) and after a flop (m/s). */
export const LANDING = { wobblyScale: 0.75, flopSpeed: 4 }

/** What the body is doing in the air during one bounce. */
export interface TrickAir {
  /** Somersault direction: 1 front, -1 back, 0 none. */
  dir: -1 | 0 | 1
  /** How far it has turned, radians (always positive; `dir` gives the sense). */
  spin: number
  /** Twist about the body's long axis, radians (positive). */
  twist: number
  twistDir: -1 | 1
  seat: boolean
  tucked: boolean
  /** Seconds since the flip started, and its duration on the auto-flip timer. */
  t: number
  autoDur: number
}

export const newAir = (): TrickAir => ({ dir: 0, spin: 0, twist: 0, twistDir: 1, seat: false, tucked: false, t: 0, autoDur: 0.6 })

/**
 * `sinceBounce`: seconds since leaving the mat; `pumped`: that landing already got its pump.
 * A press in the first BOUNCE.late after an unpumped landing is a late pump, not a flip
 * (playtest: kids pressing the pump a hair late flipped and flopped). After a pumped landing
 * the same press is a quick flip, as before.
 */
export function canStartFlip(air: TrickAir, vy: number, bounceSpeed: number, sinceBounce = Infinity, pumped = true) {
  return air.dir === 0 && !air.seat && vy > 2 && bounceSpeed >= FLIP_MIN_SPEED && (pumped || sinceBounce >= BOUNCE.late)
}

export function startFlip(air: TrickAir, dir: 1 | -1, vy: number) {
  air.dir = dir
  air.spin = 0
  air.t = 0
  air.tucked = true
  // The original timing: about three quarters of the time left in the air.
  air.autoDur = Math.min(0.9, Math.max(0.42, ((2 * vy) / GRAVITY) * 0.75))
}

export function startSeatDrop(air: TrickAir) {
  if (air.dir !== 0) return false
  air.seat = true
  air.twist = 0
  return true
}

const easeInOut = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2)
/** The next upright at or past `a`, for a body turning in steps of `step`. */
const nextStop = (a: number, step: number) => Math.ceil(a / step - 1e-6) * step

export interface TrickInput {
  /** Jump held: stay tucked. */
  tuck: boolean
  /** Stick sideways: -1, 0 or 1. */
  twist: number
}

/** Advance the body one frame. */
export function stepTrick(air: TrickAir, dt: number, inp: TrickInput, level: AssistLevel) {
  if (air.dir !== 0) {
    air.t += dt
    if (ASSIST[level].autoFlip) {
      air.tucked = air.t < air.autoDur
      air.spin = TAU * easeInOut(Math.min(1, air.t / air.autoDur))
    } else {
      air.tucked = inp.tuck
      if (air.tucked) air.spin += SPIN.tuck * dt
      else air.spin = Math.min(nextStop(air.spin, TAU), air.spin + SPIN.open * dt)
    }
  }
  if (air.seat) return
  if (inp.twist !== 0) {
    if (air.twist === 0) air.twistDir = inp.twist > 0 ? 1 : -1
    air.twist += SPIN.twist * dt
  } else if (air.twist > 0) {
    // Let go mid-twist: finish the half turn you're in.
    air.twist = Math.min(nextStop(air.twist, Math.PI), air.twist + SPIN.twist * dt)
  }
}

export interface Landing {
  grade: Grade
  /** Whole somersaults landed (0 when none came round). */
  flips: number
  halfTwists: number
  /** How far from upright the body was at touchdown, degrees. */
  errDeg: number
}

/** Grade the body as it touches the mat now. */
export function gradeLanding(air: TrickAir, level: AssistLevel): Landing {
  const a = ASSIST[level]
  if (air.seat) return { grade: 'clean', flips: 0, halfTwists: 0, errDeg: 0 }
  const halfTwists = Math.round(air.twist / Math.PI)
  const twistErr = Math.abs(air.twist / Math.PI - halfTwists) * 180
  if (air.dir === 0) return { grade: grade(twistErr, a), flips: 0, halfTwists, errDeg: twistErr }
  if (a.autoFlip) return { grade: 'clean', flips: 1, halfTwists, errDeg: 0 }
  const turns = air.spin / TAU
  const flips = Math.round(turns)
  const errDeg = Math.max(Math.abs(turns - flips) * 360, twistErr)
  // Nobody lands a triple: past two and a half turns it's a heap on the mat.
  if (flips > 2) return { grade: 'flop', flips: 2, halfTwists, errDeg }
  return { grade: grade(errDeg, a), flips, halfTwists, errDeg }
}
const grade = (err: number, a: Assist): Grade => (err <= a.clean ? 'clean' : err <= a.wobbly ? 'wobbly' : 'flop')

/** How the next landing should bounce, for the motor: a speed share, or a fixed speed. */
export function landingBounce(g: Grade): { scale: number; speed: number | null } {
  return g === 'flop' ? { scale: 1, speed: LANDING.flopSpeed } : { scale: g === 'wobbly' ? LANDING.wobblyScale : 1, speed: null }
}

const twistWords = (half: number) => (half % 2 === 0 ? `${half / 2}` : half === 1 ? '½' : `${(half - 1) / 2}½`)

/** The trick's name, or '' for a plain bounce. Backyard names, gym names in brackets. */
export function trickName(dir: -1 | 0 | 1, flips: number, halfTwists: number, seat: boolean): string {
  if (seat) return 'Seat drop'
  if (flips === 0) {
    if (halfTwists === 0) return ''
    if (halfTwists === 1) return 'Half turn'
    if (halfTwists === 2) return 'Full turn'
    return `${twistWords(halfTwists)} turns`
  }
  if (flips === 1 && dir > 0 && halfTwists === 1) return 'Twisty flip (Barani)'
  if (flips === 1 && dir < 0 && halfTwists === 2) return 'Full'
  const base = flips === 1 ? (dir > 0 ? 'Front flip' : 'Back flip') : dir > 0 ? 'Double front' : 'Double back'
  return halfTwists ? `${base} + ${twistWords(halfTwists)} twist` : base
}

/** Points for a landed trick (before height bonus and streak). */
export function trickPoints(dir: -1 | 0 | 1, flips: number, halfTwists: number, seat: boolean): number {
  if (seat) return 30
  if (flips === 0) return 30 * halfTwists
  const flipPts = flips === 1 ? (dir > 0 ? 100 : 120) : dir > 0 ? 400 : 450
  return flipPts + 70 * halfTwists
}

/** A trick as it landed, for the HUD, the event bus and the games. */
export interface LandedTrick {
  name: string
  grade: Grade
  dir: -1 | 0 | 1
  flips: number
  halfTwists: number
  seat: boolean
  /** Base points (0 for a plain bounce). */
  points: number
  /** For a somersault: landed past upright ('over') or short of it ('under'). Drives the hint after a miss. */
  rot: 'over' | 'under' | null
}

export function landTrick(air: TrickAir, level: AssistLevel): LandedTrick {
  const l = gradeLanding(air, level)
  const name = trickName(air.dir, l.flips, l.halfTwists, air.seat)
  return {
    name, grade: l.grade, dir: air.dir, flips: l.flips, halfTwists: l.halfTwists, seat: air.seat,
    points: name ? trickPoints(air.dir, l.flips, l.halfTwists, air.seat) : 0,
    rot: air.dir === 0 || ASSIST[level].autoFlip ? null : air.spin / TAU > Math.round(air.spin / TAU) ? 'over' : 'under',
  }
}

/**
 * Trick streak scoring: clean tricks score points x height bonus x multiplier;
 * the multiplier grows a quarter per clean trick up to x3. The same trick twice
 * in a row scores half, three times nothing. A wobbly or a flop ends the streak.
 */
export class Streak {
  mult = 1
  recent: string[] = []

  /** Points for this landing (0 if it scores nothing). `height` is the bounce's apex above the mat, metres. */
  land(t: LandedTrick, height: number): number {
    if (t.grade !== 'clean') {
      this.reset()
      return 0
    }
    if (!t.name) return 0
    let repeats = 0
    for (let i = this.recent.length - 1; i >= 0 && this.recent[i] === t.name; i--) repeats++
    const factor = repeats === 0 ? 1 : repeats === 1 ? 0.5 : 0
    const pts = Math.round(t.points * factor * (1 + height / 6) * this.mult)
    this.mult = Math.min(3, this.mult + 0.25)
    this.recent.push(t.name)
    if (this.recent.length > 3) this.recent.shift()
    return pts
  }

  reset() {
    this.mult = 1
    this.recent = []
  }
}
