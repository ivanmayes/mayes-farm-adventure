/**
 * Climbing rules, with no 3D in them: two hands on holds, grip that drains, rest ledges that
 * catch you on the top rope, jumps you time, loose blocks, chalk, fossils, the top.
 * climber.ts binds this to the character; tools/check-climbing.ts drives it with a bot.
 *
 * Levels (the activity's difficulty, see docs/mini-games.md):
 * - kid: grip drains half as fast, the game picks the hand, a wide jump window, loose blocks hold.
 * - climber: you pick the hand, crossing hands costs grip, a narrow jump window, loose blocks
 *   break after 2 s.
 */
import { canReach, type Hold, type HoldType, type Route } from './routes'

export type ClimbLevel = 'kid' | 'climber'
export type Hand = 'l' | 'r'

/** Grip used per second hanging on a hold type (both hands averaged), and per move onto it. */
export const HANG: Record<HoldType, number> = { jug: 2.5, pocket: 4.5, crimp: 8, loose: 4, ledge: 1, top: 0 }
export const MOVE_COST = 3
export const CROSS_COST = 3
export const DYNO_COST = 12
export const REST_RATE = 18
export const CHALK = 30
export const CHALKS = 3
/** One trip of the jump gauge, seconds. */
export const DYNO_PERIOD = 0.9
export const JUMP_WINDOW: Record<ClimbLevel, [number, number]> = { kid: [0.3, 0.95], climber: [0.5, 0.86] }
/** A press this early (seconds) before the window opens is remembered and catches when it opens. */
export const JUMP_BUFFER = 0.15
/** A hand is busy this long after a move. */
export const MOVE_TIME = 0.55
/** The top rope lowers you back to the ledge in this long. */
export const FALL_TIME = 1.1
export const LOOSE_BREAK = 2

export type ClimbEvent =
  | { kind: 'move'; hand: Hand; hold: number; type: HoldType }
  | { kind: 'rest'; hold: number }
  | { kind: 'fossil'; hold: number; count: number }
  | { kind: 'nest' }
  | { kind: 'jump'; hand: Hand; hold: number }
  | { kind: 'catch'; hold: number }
  | { kind: 'fall'; why: 'grip' | 'jump' | 'loose' | 'letgo' }
  | { kind: 'loose'; hold: number }
  | { kind: 'chalk'; left: number }
  | { kind: 'tooFar' }
  | { kind: 'top' }

export interface Dyno { hand: Hand; hold: number; p: number; buffered?: boolean }

export interface ClimbState {
  route: Route
  level: ClimbLevel
  l: number
  r: number
  grip: number
  chalk: number
  /** The rest pair a fall comes back to. */
  checkpoint: [number, number]
  falls: number
  fossils: Set<number>
  nest: boolean
  dyno: Dyno | null
  /** Seconds left of being lowered on the rope after a fall. */
  falling: number
  /** Seconds before the next move can start. */
  busy: number
  /** Seconds on a loose block (climber level), or -1 after it broke. */
  loose: number
  /** A hand off after a block broke: it hangs, and grip drains twice as fast. */
  lostHand: Hand | null
  /** Seconds since the start (the activity keeps the official clock). */
  time: number
  done: boolean
  /** Moves in a row without a fall or a miss. */
  streak: number
  bestStreak: number
  /** The hand that moved last and when, for the body (reach animation). */
  lastMove: { hand: Hand; at: number; from: number }
  events: ClimbEvent[]
}

export function newClimb(route: Route, level: ClimbLevel): ClimbState {
  return {
    route, level, l: 0, r: 1, grip: 100, chalk: CHALKS, checkpoint: [0, 1], falls: 0, fossils: new Set(), nest: false,
    dyno: null, falling: 0, busy: 0, loose: 0, lostHand: null, time: 0, done: false, streak: 0, bestStreak: 0,
    lastMove: { hand: 'l', at: -10, from: 0 }, events: [],
  }
}

export const other = (h: Hand): Hand => (h === 'l' ? 'r' : 'l')
export const holdOf = (s: ClimbState, h: Hand): Hold => s.route.holds[s[h]]

/** Every hold one hand can go to next: 1 a reach, 2 only with a jump (for the reach glow). */
export function reachable(s: ClimbState, out: Uint8Array) {
  out.fill(0)
  if (s.done || s.falling > 0 || s.busy > 0) return out
  for (let i = 0; i < s.route.holds.length; i++) {
    const a = reach(s, 'l', i), b = reach(s, 'r', i)
    out[i] = a === 1 || b === 1 ? 1 : a || b ? 2 : 0
  }
  return out
}

/** Can `hand` reach hold i from where the other hand is? 0 no, 1 yes, 2 only with a jump. */
export function reach(s: ClimbState, hand: Hand, i: number) {
  if (i === s.l || i === s.r) return 0
  const t = s.route.holds[i]
  if (t.type === 'loose' && s.loose < 0) return 0
  return canReach(holdOf(s, other(hand)), t, true)
}

/** Kid level: the hand that should go for hold i (the lower one when both can). */
export function autoHand(s: ClimbState, i: number): Hand {
  const lo: Hand = holdOf(s, 'l').y <= holdOf(s, 'r').y ? 'l' : 'r'
  if (reach(s, lo, i) === 1) return lo
  if (reach(s, other(lo), i) === 1) return other(lo)
  if (reach(s, lo, i)) return lo
  if (reach(s, other(lo), i)) return other(lo)
  return lo
}

/**
 * The best hold to go for in a direction (dx right, dy up; 0,0 means "up"), for `hand` or for
 * either hand (null). Prefers holds you can reach without a jump, then upward and near.
 */
export function aimHold(s: ClimbState, dx: number, dy: number, hand: Hand | null) {
  const len = Math.hypot(dx, dy)
  if (len < 0.3) { dx = 0; dy = 1 } else { dx /= len; dy /= len }
  const a = holdOf(s, 'l'), b = holdOf(s, 'r')
  const base = { u: (a.u + b.u) / 2, y: Math.max(a.y, b.y) - 0.2 }
  let best = -1, bs = -Infinity
  s.route.holds.forEach((t, i) => {
    const h = hand ?? autoHand(s, i)
    const k = reach(s, h, i)
    if (!k) return
    const vx = t.u - base.u, vy = t.y - base.y, d = Math.hypot(vx, vy) || 1
    const cos = (vx * dx + vy * dy) / d
    if (len >= 0.3 && cos < 0.2) return
    let score = cos * 2 + Math.min(d, 1) * 0.8 - (k === 2 ? 1.6 : 0) + (t.type === 'top' ? 5 : 0)
    // Low on grip with a hand on a rest ledge: match the other hand onto its pair and rest.
    const o = holdOf(s, other(h))
    if (t.type === 'ledge' && o.type === 'ledge' && Math.abs(t.y - o.y) < 0.3) score += s.grip < 75 ? 4 : 0.3
    if (score > bs) { bs = score; best = i }
  })
  return best
}

const crossed = (s: ClimbState, hand: Hand, i: number) => {
  const o = holdOf(s, other(hand)), t = s.route.holds[i]
  return hand === 'l' ? t.u > o.u + 0.2 : t.u < o.u - 0.2
}

/** Reach for hold i with `hand` (null: the game picks). A jump starts the gauge instead. */
export function tryMove(s: ClimbState, i: number, hand: Hand | null) {
  if (s.done || s.falling > 0) return false
  if (s.dyno) { catchDyno(s); return true }
  if (s.busy > 0 || i < 0) return false
  const h = hand ?? autoHand(s, i)
  if (s.lostHand && h !== s.lostHand && s[h] === s[other(h)]) return false
  const k = reach(s, h, i)
  if (!k) { s.events.push({ kind: 'tooFar' }); return false }
  if (k === 2) {
    s.dyno = { hand: h, hold: i, p: 0 }
    s.events.push({ kind: 'jump', hand: h, hold: i })
    return true
  }
  const cost = MOVE_COST + (s.level === 'climber' && crossed(s, h, i) ? CROSS_COST : 0)
  move(s, h, i, cost)
  return true
}

/** Press again during a jump: in the window you catch it with both hands. */
export function catchDyno(s: ClimbState) {
  const d = s.dyno
  if (!d) return
  s.dyno = null
  const [lo, hi] = JUMP_WINDOW[s.level]
  if (d.p < lo && (lo - d.p) * DYNO_PERIOD <= JUMP_BUFFER) {
    // A touch early: keep it, it catches as the window opens.
    d.buffered = true
    s.dyno = d
    return
  }
  if (d.p >= lo && d.p <= hi) {
    s.l = s.r = d.hold
    s.events.push({ kind: 'catch', hold: d.hold })
    move(s, d.hand, d.hold, DYNO_COST)
  } else {
    fall(s, 'jump')
  }
}

function move(s: ClimbState, hand: Hand, i: number, cost: number) {
  s.lastMove = { hand, at: s.time, from: s[hand] }
  s[hand] = i
  s.busy = MOVE_TIME
  s.streak++
  s.bestStreak = Math.max(s.bestStreak, s.streak)
  s.grip = Math.max(0, s.grip - cost * (s.level === 'kid' ? 0.5 : 1))
  if (s.loose > 0) s.loose = 0
  s.lostHand = null
  const t = s.route.holds[i]
  s.events.push({ kind: 'move', hand, hold: i, type: t.type })
  if (t.fossil && !s.fossils.has(i)) { s.fossils.add(i); s.events.push({ kind: 'fossil', hold: i, count: s.fossils.size }) }
  const o = holdOf(s, other(hand))
  // A hand on a rest ledge makes it the checkpoint: a fall comes back to that ledge pair.
  if (t.type === 'ledge') {
    const pair = s.route.rests.find(([a, b]) => a === i || b === i)
    if (pair && s.route.holds[pair[0]].y > s.route.holds[s.checkpoint[0]].y + 0.3) {
      s.checkpoint = [pair[0], pair[1]]
      s.events.push({ kind: 'rest', hold: pair[0] })
    }
  }
  if (t.type === 'ledge' && o.type === 'ledge' && (t.nest || o.nest) && !s.nest) { s.nest = true; s.events.push({ kind: 'nest' }) }
  if (t.type === 'top') { s.done = true; s.dyno = null; s.events.push({ kind: 'top' }) }
}

/** Off the wall: the top rope catches you and lowers you to your last rest ledge. */
export function fall(s: ClimbState, why: 'grip' | 'jump' | 'loose' | 'letgo') {
  s.falls++
  s.streak = 0
  s.dyno = null
  s.falling = FALL_TIME
  s.l = s.checkpoint[0]
  s.r = s.checkpoint[1]
  s.lostHand = null
  s.loose = 0
  // Back on the start holds you're standing on the ground: fresh. On a ledge, a breather.
  s.grip = s.checkpoint[0] === 0 ? 100 : Math.max(s.grip, s.level === 'kid' ? 70 : 50)
  s.events.push({ kind: 'fall', why })
}

export function useChalk(s: ClimbState) {
  if (s.chalk <= 0 || s.done || s.falling > 0) return false
  s.chalk--
  s.grip = Math.min(100, s.grip + CHALK)
  s.events.push({ kind: 'chalk', left: s.chalk })
  return true
}

/** Both hands on ledges: grip comes back. */
export const resting = (s: ClimbState) => holdOf(s, 'l').type === 'ledge' && holdOf(s, 'r').type === 'ledge'

/** Once a frame. `frozen`: the coach has the game stopped (coach.ts): hands finish moving, nothing else. */
export function stepClimb(s: ClimbState, dt: number, frozen = false) {
  if (s.done) return
  if (s.busy > 0) s.busy = Math.max(0, s.busy - dt)
  if (frozen && !s.dyno && s.falling === 0) return
  s.time += dt
  if (s.falling > 0) { s.falling = Math.max(0, s.falling - dt); return }
  if (s.dyno) {
    s.dyno.p += dt / DYNO_PERIOD
    if (s.dyno.buffered && s.dyno.p >= JUMP_WINDOW[s.level][0]) { catchDyno(s); return }
    // Hang too long at the top of the gauge and you're off.
    if (s.dyno.p > 1.15) fall(s, 'jump')
    return
  }
  const a = holdOf(s, 'l'), b = holdOf(s, 'r')
  let rate = resting(s) ? -REST_RATE : 0.6 + (HANG[a.type] + HANG[b.type]) / 2
  if (rate > 0 && s.lostHand) rate *= 2
  if (rate > 0 && s.level === 'kid') rate *= 0.5
  s.grip = Math.min(100, Math.max(0, s.grip - rate * dt))
  if (s.level === 'climber' && (a.type === 'loose' || b.type === 'loose') && s.loose >= 0) {
    s.loose += dt
    if (s.loose > LOOSE_BREAK) {
      const h: Hand = a.type === 'loose' ? 'l' : 'r'
      s.loose = -1
      s.events.push({ kind: 'loose', hold: s[h] })
      // The block's gone: that hand comes off and joins the other.
      s[h] = s[other(h)]
      s.lostHand = h
    }
  }
  if (s.grip <= 0) fall(s, 'grip')
}

/** Stars for a top: one for finishing, one for no falls, one for being quick. */
export function stars(s: ClimbState) {
  const par = s.route.moves * (s.level === 'kid' ? 2.6 : 1.7) + 10
  return 1 + (s.falls === 0 ? 1 : 0) + (s.time <= par ? 1 : 0)
}
export const parTime = (route: Route, level: ClimbLevel) => route.moves * (level === 'kid' ? 2.6 : 1.7) + 10
