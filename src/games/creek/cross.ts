/**
 * One crossing of the creek, with no 3D in it: where you are on the stones, your balance,
 * hops, falls, the swim back and the finish. crosser.ts binds it to the character; the
 * headless check (tools/check-creek.ts) drives it with a bot.
 *
 * Phases:
 *   stand     on a stone, balancing; hop with Space / A (hold Shift / LT for a long jump)
 *   hop       in the air to the next stone (a fixed arc, so landings repeat exactly)
 *   windmill  past the tipping point: hold the other bumper to save it
 *   topple    falling in, arms windmilling (the splash comes part way)
 *   under     under the water for a moment, bubbles coming up
 *   surface   bobbing up, spitting out creek water
 *   boing     Little Splasher: springs you out of the water and back onto the rock
 *   swim      paddling back to the last big rock
 *   climb     hauling out onto the rock
 *   shake     shaking the water off like a dog; then you stand again
 *   turn      turning round: Shale Master after the bell, Crawdad Catch whenever you like
 *   done      across
 *
 * Modes: 'cross' gets to the far bank (and back on Shale Master) against the clock; 'catch'
 * (Crawdad Catch) hops back and forth catching crawdads that keep turning up on the stones.
 */
import { LEVELS, FLOP_AT, landOn, newBalance, steady, stepBalance, tippyTilt, type Balance, type CreekLevel } from './balance'
import { F, U, gap, hopTarget, type Course, type Stone } from './course'
import { mulberry32, smoothstep } from '../../world/geometry'

export type FallReason = 'tip' | 'flop' | 'sank' | 'miss'
export type CrossPhase = 'stand' | 'hop' | 'windmill' | 'topple' | 'under' | 'surface' | 'boing' | 'swim' | 'climb' | 'shake' | 'turn' | 'done'
export type CrossMode = 'cross' | 'catch'

export interface CrossInput {
  /** -1 (Q / LB held) .. 1 (E / RB held). */
  lean: number
  /** Held: crouch low (C, pad X). */
  crouch: boolean
  /** Pressed this frame: hop (Space, pad A). */
  hop: boolean
  /** Held: a long jump (Shift, pad LT). */
  long: boolean
  /** Stick / WASD sideways: pick a line, -1 left .. 1 right. */
  side: number
  /** Pressed this frame: turn round (S / stick back; Crawdad Catch only). */
  turn: boolean
}
export const NO_CROSS_INPUT: CrossInput = { lean: 0, crouch: false, hop: false, long: false, side: 0, turn: false }

export type CrossEvent =
  | { kind: 'hop'; from: number; to: number; long: boolean }
  | { kind: 'land'; stone: number; off: number; stuck: boolean; streak: number }
  | { kind: 'windmill' }
  | { kind: 'saved' }
  | { kind: 'fall'; why: FallReason }
  | { kind: 'splash'; x: number; y: number; z: number }
  | { kind: 'surface'; x: number; y: number; z: number }
  | { kind: 'boing' }
  | { kind: 'out'; stone: number }
  | { kind: 'checkpoint'; stone: number }
  | { kind: 'crawdad'; stone: number; count: number; value: number }
  | { kind: 'spawn'; stone: number; value: number }
  | { kind: 'gust'; side: number }
  | { kind: 'turn'; why: 'bell' | 'end' | 'back' }
  | { kind: 'finish' }

/** Seconds: toppling in (and when the splash comes), under, bobbing up, the Little Splasher spring, climbing out, shaking off, turning round. */
export const TOPPLE = 0.55
export const SPLASH_AT = 0.32
export const UNDER = 0.42
export const SURFACE = 0.55
export const BOING = 0.75
export const CLIMB = 0.95
export const SHAKE = 0.8
export const TURN = 0.9
/** Crawdad Catch turns round quicker. */
export const QUICK_TURN = 0.4
export const SWIM_SPEED = 1.7
/** Head under: how far below the surface the feet go, and the depth of the plunge. */
const FLOAT = 1.15
const PLUNGE = 1.75
/** Crawdad Catch: this many on the stones at once, and how often one is a big golden one (worth 3). */
export const CATCH_LIVE = 3
export const GOLDEN = 0.2
/** Sinking stones go under this far (metres) and you're in. */
export const SINK_DEPTH = 0.3
export const SINK_RATE = 0.12

export interface CrossState {
  course: Course
  level: CreekLevel
  mode: CrossMode
  phase: CrossPhase
  phaseT: number
  /** Going across (1) or home (-1, Shale Master's return). */
  dir: 1 | -1
  /** The stone you're on (or hopping from). */
  at: number
  /** The last big rock you stood on: a fall comes back here. */
  checkpoint: number
  bal: Balance
  hop: { from: number; to: number; dur: number; h: number; long: boolean; err: number } | null
  /** Where your feet are, sideways from the stone's centre (a landing off-centre), metres. */
  foot: number
  /** How far each stone has sunk. */
  sink: number[]
  /** Crawdads on the stones: stone -> worth (1, or 3 for a golden one). */
  crawdads: Map<number, number>
  caught: number
  /** Crawdad Catch: points from crawdads. */
  points: number
  falls: number
  saves: number
  /** "Stuck it!" landings, and in a row. */
  stuck: number
  streak: number
  bestStreak: number
  hops: number
  /** Shale Master: the bell has rung. */
  turned: boolean
  /** The current: seconds to the next gust, the gust now (-1..1), and its side. */
  gustIn: number
  gust: number
  gustSide: number
  /** Body, world: feet position, which way you face (radians, 0 = +z), lean for the pose, in the water. */
  body: { x: number; y: number; z: number; facing: number; lean: number; tilt: number; wet: boolean; swim: boolean; windmill: number }
  /** Where the fall went in, and where the swim ends. */
  swimFrom: { x: number; z: number }
  swimTo: { x: number; z: number }
  swimDur: number
  t: number
  /** Before Go: on the rock but nothing moves. */
  locked: boolean
  rand: () => number
  onEvent: ((e: CrossEvent) => void) | null
}

export function newCross(course: Course, seed = 1, mode: CrossMode = 'cross'): CrossState {
  const s: CrossState = {
    course, level: course.level, mode, phase: 'stand', phaseT: 0, dir: 1, at: course.first, checkpoint: course.first,
    bal: newBalance(), hop: null, foot: 0, sink: course.stones.map(() => 0),
    crawdads: new Map(mode === 'cross' ? course.stones.filter((st) => st.crawdad).map((st) => [st.i, 1]) : []), caught: 0, points: 0,
    falls: 0, saves: 0, stuck: 0, streak: 0, bestStreak: 0, hops: 0, turned: false,
    gustIn: 4, gust: 0, gustSide: 0,
    body: { x: 0, y: 0, z: 0, facing: 0, lean: 0, tilt: 0, wet: false, swim: false, windmill: 0 },
    swimFrom: { x: 0, z: 0 }, swimTo: { x: 0, z: 0 }, swimDur: 1,
    t: 0, locked: true, rand: mulberry32(seed), onEvent: null,
  }
  if (mode === 'catch') for (let k = 0; k < CATCH_LIVE; k++) spawnCrawdad(s, false)
  placeBody(s)
  return s
}

/** Crawdad Catch: a new crawdad on a small stone away from you that hasn't got one. */
function spawnCrawdad(s: CrossState, tell = true) {
  const near = (st: Stone) => Math.abs(st.t - s.course.stones[s.at].t) < 1.6
  const free = s.course.stones.filter((st) => !st.checkpoint && !s.crawdads.has(st.i) && !near(st))
  if (!free.length) return
  const st = free[Math.floor(s.rand() * free.length)]
  const value = s.rand() < GOLDEN ? 3 : 1
  s.crawdads.set(st.i, value)
  if (tell) emit(s, { kind: 'spawn', stone: st.i, value })
}

const emit = (s: CrossState, e: CrossEvent) => s.onEvent?.(e)
const stone = (s: CrossState, i = s.at) => s.course.stones[i]
const topOf = (s: CrossState, st: Stone) => st.y - s.sink[st.i]

/** The way you face (unit, flat) and your right hand. */
export function facingDir(dir: 1 | -1) {
  const fx = -U.x * dir, fz = -U.z * dir
  return { fx, fz, rx: -fz, rz: fx }
}

/** How a hop flies: higher and longer for longer hops. */
function hopShape(d: number, long: boolean) {
  return { dur: 0.34 + 0.06 * d + (long ? 0.08 : 0), h: 0.32 + 0.14 * d + (long ? 0.12 : 0) }
}

export function stepCross(s: CrossState, dt: number, inp: CrossInput) {
  s.t += dt
  s.phaseT += dt
  const L = LEVELS[s.level]
  // Sinking stones come back up when nobody's on them.
  for (let i = 0; i < s.sink.length; i++) if (s.sink[i] > 0 && !(i === s.at && (s.phase === 'stand' || s.phase === 'windmill'))) s.sink[i] = Math.max(0, s.sink[i] - dt * 0.25)
  if (s.locked) { placeBody(s); return }

  // The current gusts across the creek (Shale Master), with a moment's warning.
  if (L.current && s.phase !== 'done') {
    s.gustIn -= dt
    if (s.gustIn <= 0 && s.gust === 0 && s.gustSide === 0) {
      const { rx, rz } = facingDir(s.dir)
      s.gustSide = Math.sign(F.x * rx + F.z * rz) || 1
      emit(s, { kind: 'gust', side: s.gustSide })
    }
    if (s.gustSide !== 0) {
      // 0.5 s of warning ripples, then 0.9 s of push.
      const k = -s.gustIn - 0.5
      s.gust = k > 0 && k < 0.9 ? Math.sin((Math.PI * k) / 0.9) * s.gustSide : 0
      if (k >= 0.9) { s.gust = 0; s.gustSide = 0; s.gustIn = 3.5 + s.rand() * 2.5 }
    }
  }

  switch (s.phase) {
    case 'stand':
    case 'windmill': {
      const st = stone(s)
      if (st.kind === 'sink') {
        s.sink[st.i] += dt * SINK_RATE
        if (s.sink[st.i] >= SINK_DEPTH) { fall(s, 'sank'); break }
      }
      // Crawdad Catch: turn round on the spot (from a steady stance).
      if (inp.turn && s.mode === 'catch' && s.phase === 'stand') { turnRound(s, 'back'); break }
      // Hop: from a steady stance only; from a big wobble (or mid windmill) it's a belly flop.
      if (inp.hop) {
        if (s.phase === 'windmill' || Math.abs(s.bal.th) > FLOP_AT) { fall(s, 'flop'); break }
        const range = inp.long ? L.longJump : L.hop
        const to = hopTarget(s.course, st, s.dir, inp.side, range, inp.long, s.mode === 'catch')
        if (to) { startHop(s, st, to, inp.long); break }
      }
      const r = stepBalance(s.bal, dt, { lean: inp.lean, crouch: inp.crouch }, { kind: st.kind, level: s.level, t: s.t, gust: s.gust, rand: s.rand })
      if (r === 'windmill' && s.phase === 'stand') { s.phase = 'windmill'; s.phaseT = 0; emit(s, { kind: 'windmill' }) }
      else if (r === 'saved') { s.phase = 'stand'; s.phaseT = 0; s.saves++; emit(s, { kind: 'saved' }) }
      else if (r === 'fall') fall(s, 'tip')
      break
    }
    case 'hop': {
      const h = s.hop!
      if (s.phaseT >= h.dur) land(s)
      break
    }
    case 'topple':
      if (s.phaseT - dt < SPLASH_AT && s.phaseT >= SPLASH_AT) {
        const b = s.body
        s.body.wet = true
        emit(s, { kind: 'splash', x: b.x, y: s.course.water, z: b.z })
      }
      if (s.phaseT >= TOPPLE) { s.phase = 'under'; s.phaseT = 0 }
      break
    case 'under':
      if (s.phaseT >= UNDER) {
        s.phaseT = 0
        if (L.pop) { s.phase = 'boing'; emit(s, { kind: 'boing' }) }
        else {
          s.phase = 'surface'
          emit(s, { kind: 'surface', x: s.body.x, y: s.course.water, z: s.body.z })
        }
      }
      break
    case 'surface':
      if (s.phaseT >= SURFACE) startSwim(s)
      break
    case 'boing':
      if (s.phaseT >= BOING) toShake(s)
      break
    case 'swim':
      if (s.phaseT >= s.swimDur) { s.phase = 'climb'; s.phaseT = 0 }
      break
    case 'climb':
      if (s.phaseT >= CLIMB) toShake(s)
      break
    case 'shake':
      if (s.phaseT >= SHAKE) { s.phase = 'stand'; s.phaseT = 0 }
      break
    case 'turn':
      if (s.phaseT >= turnTime(s)) { s.phase = 'stand'; s.phaseT = 0 }
      break
    case 'done':
      break
  }
  placeBody(s)
}

function startHop(s: CrossState, from: Stone, to: Stone, long: boolean) {
  const d = gap(from, to)
  const { dur, h } = hopShape(d, long)
  // Where you come down: off by your lean at take-off, a little luck, more on a long jump.
  const err = s.bal.th * 0.32 + (s.rand() - 0.5) * (long ? 0.26 : 0.14)
  s.hop = { from: from.i, to: to.i, dur, h, long, err }
  s.phase = 'hop'
  s.phaseT = 0
  s.hops++
  emit(s, { kind: 'hop', from: from.i, to: to.i, long })
}

function land(s: CrossState) {
  const h = s.hop!
  const to = stone(s, h.to)
  const takeOffLean = s.bal.th
  s.at = to.i
  s.foot = h.err
  s.hop = null
  s.phase = 'stand'
  s.phaseT = 0
  // Right off the edge: straight in.
  if (Math.abs(h.err) > to.r + 0.08) { s.streak = 0; fall(s, 'miss'); return }
  const off = landOn(s.bal, h.err, Math.sign(h.err) || 1, to.r, to.kind, s.level)
  const stuck = off < 0.28 && Math.abs(takeOffLean) < 0.35
  if (stuck) { s.stuck++; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak) } else s.streak = 0
  emit(s, { kind: 'land', stone: to.i, off, stuck, streak: s.streak })
  const value = s.crawdads.get(to.i)
  if (value) {
    s.crawdads.delete(to.i)
    s.caught++
    s.points += value
    emit(s, { kind: 'crawdad', stone: to.i, count: s.caught, value })
    if (s.mode === 'catch') spawnCrawdad(s)
  }
  if (to.checkpoint && to.i !== s.checkpoint) { s.checkpoint = to.i; emit(s, { kind: 'checkpoint', stone: to.i }) }
  // The end of the line.
  const end = s.dir === 1 ? s.course.last : s.course.first
  if (to.i === end) {
    if (s.mode === 'catch') turnRound(s, 'end')
    else if (s.course.thereAndBack && !s.turned) {
      s.turned = true
      turnRound(s, 'bell')
    } else {
      s.phase = 'done'
      steady(s.bal)
      emit(s, { kind: 'finish' })
    }
  }
}

function turnTime(s: CrossState) {
  return s.mode === 'catch' ? QUICK_TURN : TURN
}

function turnRound(s: CrossState, why: 'bell' | 'end' | 'back') {
  s.dir = s.dir === 1 ? -1 : 1
  s.phase = 'turn'
  s.phaseT = 0
  steady(s.bal)
  emit(s, { kind: 'turn', why })
}

function fall(s: CrossState, why: FallReason) {
  s.falls++
  s.streak = 0
  s.phase = 'topple'
  s.phaseT = 0
  // Which way you go in: the way you were leaning (a flop or a miss goes forward).
  s.body.lean = Math.sign(s.bal.th) || (s.rand() < 0.5 ? -1 : 1)
  s.swimFrom = { x: s.body.x, z: s.body.z }
  emit(s, { kind: 'fall', why })
}

function startSwim(s: CrossState) {
  const cp = stone(s, s.checkpoint)
  // To the near side of the rock, then out.
  const dx = s.body.x - cp.x, dz = s.body.z - cp.z
  const d = Math.hypot(dx, dz) || 1
  s.swimFrom = { x: s.body.x, z: s.body.z }
  s.swimTo = { x: cp.x + (dx / d) * (cp.r + 0.35), z: cp.z + (dz / d) * (cp.r + 0.35) }
  s.swimDur = Math.max(0.8, Math.hypot(s.swimTo.x - s.swimFrom.x, s.swimTo.z - s.swimFrom.z) / SWIM_SPEED)
  s.phase = 'swim'
  s.phaseT = 0
}

function toShake(s: CrossState) {
  s.at = s.checkpoint
  s.foot = 0
  steady(s.bal)
  s.phase = 'shake'
  s.phaseT = 0
  s.sink.fill(0)
  emit(s, { kind: 'out', stone: s.checkpoint })
}

const ease = (k: number) => smoothstep(0, 1, k)
const lerp = (a: number, b: number, k: number) => a + (b - a) * k

/** Where the body is this frame (crosser.ts copies it onto the character). */
export function placeBody(s: CrossState) {
  const b = s.body
  const { fx, fz, rx, rz } = facingDir(s.dir)
  const turnK = s.phase === 'turn' ? ease(Math.min(1, s.phaseT / turnTime(s))) : 1
  // Facing: across, or swinging round on the far rock.
  const base = Math.atan2(fx, fz)
  b.facing = s.phase === 'turn' ? base + Math.PI * (1 - turnK) : base
  b.swim = false
  b.windmill = s.phase === 'windmill' ? Math.min(1, 0.4 + s.phaseT * 2) : Math.max(0, (Math.abs(s.bal.th) - 0.7) / 0.3)
  const water = s.course.water
  const st = stone(s)
  b.tilt = st.kind === 'tippy' && (s.phase === 'stand' || s.phase === 'windmill') ? tippyTilt(s.t) : 0
  switch (s.phase) {
    case 'hop': {
      const h = s.hop!
      const a = stone(s, h.from), c = stone(s, h.to)
      const k = Math.min(1, s.phaseT / h.dur)
      const ax = a.x + rx * s.foot, az = a.z + rz * s.foot
      const cx = c.x + rx * h.err, cz = c.z + rz * h.err
      b.x = lerp(ax, cx, k)
      b.z = lerp(az, cz, k)
      b.y = lerp(topOf(s, a), topOf(s, c), k) + Math.sin(Math.PI * k) * h.h
      b.lean = s.bal.th
      break
    }
    case 'topple': {
      const k = ease(Math.min(1, s.phaseT / TOPPLE))
      const side = b.lean
      const top = topOf(s, st)
      // Off the launch or far rock (half on the bank), you go in forwards, into the water.
      const ahead = st.i === s.course.first || st.i === s.course.last ? (st.r + 0.8) * k : 0
      b.x = st.x + rx * (s.foot + side * 0.7 * k) + fx * ahead
      b.z = st.z + rz * (s.foot + side * 0.7 * k) + fz * ahead
      b.y = lerp(top, water - FLOAT, k)
      s.swimFrom = { x: b.x, z: b.z }
      break
    }
    case 'under': {
      // Down under, then starting back up.
      const k = Math.min(1, s.phaseT / UNDER)
      b.x = s.swimFrom.x
      b.z = s.swimFrom.z
      const deep = k < 0.5 ? ease(k / 0.5) : 1 - 0.6 * ease((k - 0.5) / 0.5)
      b.y = water - FLOAT - (PLUNGE - FLOAT) * deep
      b.swim = true
      break
    }
    case 'surface': {
      // Bob up through the surface, overshoot a little, settle treading water.
      const k = Math.min(1, s.phaseT / SURFACE)
      b.x = s.swimFrom.x
      b.z = s.swimFrom.z
      const from = water - FLOAT - (PLUNGE - FLOAT) * 0.4
      b.y = k < 0.4 ? lerp(from, water - FLOAT + 0.18, ease(k / 0.4)) : water - FLOAT + 0.18 * Math.cos(((k - 0.4) / 0.6) * Math.PI * 1.5) * (1 - (k - 0.4) / 0.6)
      b.swim = true
      break
    }
    case 'boing': {
      // Little Splasher: sprung out of the water in a big arc, landing back on the rock.
      const cp = stone(s, s.checkpoint)
      const k = Math.min(1, s.phaseT / BOING)
      const e = ease(k)
      b.x = lerp(s.swimFrom.x, cp.x, e)
      b.z = lerp(s.swimFrom.z, cp.z, e)
      b.y = lerp(water - FLOAT, topOf(s, cp), k) + Math.sin(Math.PI * k) * 1.6
      b.lean = 0
      break
    }
    case 'swim': {
      b.swim = true
      const k = Math.min(1, s.phaseT / s.swimDur)
      b.x = lerp(s.swimFrom.x, s.swimTo.x, k)
      b.z = lerp(s.swimFrom.z, s.swimTo.z, k)
      b.y = water - FLOAT + Math.sin(s.t * 5) * 0.04
      // Paddle the way you're going.
      b.facing = Math.atan2(s.swimTo.x - s.swimFrom.x, s.swimTo.z - s.swimFrom.z)
      break
    }
    case 'climb': {
      const cp = stone(s, s.checkpoint)
      const k = ease(Math.min(1, s.phaseT / CLIMB))
      b.x = lerp(s.swimTo.x, cp.x, k)
      b.z = lerp(s.swimTo.z, cp.z, k)
      b.y = lerp(water - FLOAT, topOf(s, cp), Math.min(1, k * 1.3))
      b.facing = Math.atan2(cp.x - s.swimTo.x, cp.z - s.swimTo.z)
      break
    }
    default: {
      const top = topOf(s, st)
      b.x = st.x + rx * s.foot
      b.z = st.z + rz * s.foot
      b.y = top
      b.lean = s.phase === 'shake' ? 0 : s.bal.th
    }
  }
}

/** The stone a hop would go to now (the HUD rings it), or null. */
export function aimedStone(s: CrossState, inp: CrossInput): Stone | null {
  if (s.phase !== 'stand' && s.phase !== 'windmill') return null
  const L = LEVELS[s.level]
  return hopTarget(s.course, stone(s), s.dir, inp.side, inp.long ? L.longJump : L.hop, inp.long, s.mode === 'catch')
}

/** How far along you are, 0..1 (both ways on Shale Master). */
export function progress(s: CrossState) {
  const c = s.course
  const a = c.stones[c.first].t, z = c.stones[c.last].t
  const t = s.phase === 'hop' && s.hop ? stone(s, s.hop.to).t : stone(s).t
  const k = (a - t) / (a - z)
  if (!c.thereAndBack) return Math.max(0, Math.min(1, k))
  return Math.max(0, Math.min(1, s.turned ? 0.5 + (1 - k) / 2 : k / 2))
}
