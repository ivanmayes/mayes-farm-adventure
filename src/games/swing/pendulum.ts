/**
 * The swing as a damped pendulum: angle theta (radians, 0 hanging straight down,
 * positive = forward) and turn rate omega (rad/s). Uses the game's gravity, so
 * the swing and the flight after letting go agree. Pure maths, no three.js.
 *
 * Pumping is timed: a press near the end of a swing (the turnaround) adds energy,
 * one pump per half swing. Easy takes any press in the outer half and caps the
 * swing at 75 degrees; Pro grades a narrow window and lets you go higher, but
 * past SLACK the rope goes slack at the top and drops you.
 */
import { GRAVITY } from '../../world/trampolines'
import { SWING } from '../../world/swings'

export type SwingLevel = 'easy' | 'pro'
export type PumpGrade = 'perfect' | 'good' | 'early' | 'weak' | 'spent'

const deg = (d: number) => (d * Math.PI) / 180

export const SWING_TUNING = {
  /** g / L: sets the period (2.3 s on a 3 m rope at the game's gravity). */
  k: GRAVITY / SWING.rope,
  /** Air and rope friction, 1/s on omega: 70 degrees dies below 30 in about 30 s. */
  damping: 0.06,
  /** Dragging your feet, 1/s on omega. */
  drag: 1.4,
  /** Energy a pump adds (units of k * (1 - cos theta)). */
  pump: { perfect: 0.95, good: 0.66, weak: 0.15 },
  /** A press from (almost) standing still: a push off with your feet. */
  pushOff: 0.5,
  /** Below this amplitude any press is a push-off. */
  pushOffBelow: deg(8),
  /** Where in the swing (|theta| / amplitude) a press counts. */
  window: {
    easy: { good: 0.5, perfect: 0.85 },
    pro: { good: 0.8, perfect: 0.92 },
  },
  cap: { easy: deg(75), pro: deg(95) },
  /** Pro: swinging this high, the rope goes slack at the top and you drop off. */
  slack: deg(86),
  /** The best moment to let go: this far past the bottom on the forward swing. */
  release: { from: deg(25), to: deg(40) },
}

export interface SwingState {
  theta: number
  omega: number
  /** Which side the last counted pump was on (one pump per half swing). */
  pumpedSide: -1 | 0 | 1
}

export const newSwing = (): SwingState => ({ theta: 0, omega: 0, pumpedSide: 0 })

const potential = (theta: number) => SWING_TUNING.k * (1 - Math.cos(theta))
export const energy = (s: SwingState) => 0.5 * s.omega * s.omega + potential(s.theta)

/** How high the swing goes this swing, radians (the turnaround angle). */
export function amplitude(s: SwingState) {
  const c = 1 - energy(s) / SWING_TUNING.k
  return c <= -1 ? Math.PI : Math.acos(Math.min(1, c))
}

/** Set the swing's energy, keeping where it is and which way it's going. */
function setEnergy(s: SwingState, e: number, towardBottom: number) {
  const ke = Math.max(0, e - potential(s.theta))
  const sign = Math.abs(s.omega) > 0.05 ? Math.sign(s.omega) : towardBottom
  s.omega = sign * Math.sqrt(2 * ke)
}

/** Advance one frame. `drag`: feet down, slowing fast. */
export function stepSwing(s: SwingState, dt: number, opts: { drag?: boolean } = {}) {
  const T = SWING_TUNING
  const c = T.damping + (opts.drag ? T.drag : 0)
  // Semi-implicit Euler in small steps: stable and repeatable.
  const n = Math.max(1, Math.ceil(dt / (1 / 240)))
  const h = dt / n
  const before = Math.sign(s.theta)
  for (let i = 0; i < n; i++) {
    s.omega += (-T.k * Math.sin(s.theta) - c * s.omega) * h
    s.theta += s.omega * h
  }
  if (opts.drag && amplitude(s) < deg(2)) { s.theta *= 0.9; s.omega = 0 }
  // Crossing the bottom: the next half swing can be pumped again.
  if (before !== 0 && Math.sign(s.theta) !== before) s.pumpedSide = 0
}

/** A pump press now. Returns how it was timed; only perfect and good use up the half swing. */
export function pumpSwing(s: SwingState, level: SwingLevel): PumpGrade {
  const T = SWING_TUNING
  const amp = amplitude(s)
  const toward = s.theta > 0 ? -1 : 1
  if (amp < T.pushOffBelow) {
    setEnergy(s, energy(s) + T.pushOff, s.theta === 0 ? 1 : toward)
    s.pumpedSide = (Math.sign(s.theta) || 1) as 1 | -1
    return 'good'
  }
  const side = Math.sign(s.theta) as -1 | 0 | 1
  if (side !== 0 && side === s.pumpedSide) return 'spent'
  const k = Math.abs(s.theta) / amp
  const w = T.window[level]
  const grade: PumpGrade = k >= w.perfect ? 'perfect' : k >= w.good ? 'good' : level === 'easy' ? 'weak' : 'early'
  if (grade === 'early') return grade
  // Pro: near the top each pump adds less, so a careful Pro rider can creep up to the slack line.
  const taper = level === 'pro' ? Math.min(1, Math.max(0.25, (T.cap.pro - amp) / deg(25))) : 1
  const add = (grade === 'perfect' ? T.pump.perfect : grade === 'good' ? T.pump.good : T.pump.weak) * taper
  const e = Math.min(energy(s) + add, potential(T.cap[level]))
  setEnergy(s, Math.max(e, energy(s)), toward)
  if (grade !== 'weak') s.pumpedSide = side
  return grade
}

/** Pro only: swinging so high the rope goes slack at the top of the swing. */
export function ropeSlack(s: SwingState, level: SwingLevel) {
  return level === 'pro' && Math.abs(s.theta) > SWING_TUNING.slack && Math.abs(s.omega) < 0.5
}

export type ReleaseGrade = 'perfect' | 'good' | 'early' | 'late'
/**
 * How well-timed a let-go was, by the seat angle (radians, forward positive). The
 * farthest jumps leave at 35-40 degrees whatever the height, so that's the perfect
 * window; 25-48 is fine.
 */
export function gradeRelease(theta: number): ReleaseGrade {
  const d = (theta * 180) / Math.PI
  return d >= 32 && d <= 42 ? 'perfect' : d < 25 ? 'early' : d > 48 ? 'late' : 'good'
}
/** A perfect let-go flies a little farther: you push off the seat as well. */
export const PERFECT_PUSH = 1.025

/** Moving forward, 25-40 degrees past the bottom: the best moment to let go. */
export function inReleaseWindow(s: SwingState) {
  const r = SWING_TUNING.release
  return s.omega > 0 && s.theta >= r.from && s.theta <= r.to
}
