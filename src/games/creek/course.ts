/**
 * Where Cross the Creek is and its stones, per level. The pool just upstream of the west ford
 * (layout.ts 'west-ford'), where the creek is ~16 m of water and up to 1.3 m deep (Ivan,
 * 2026-12-13: "the west side where we have that creek crossing"). The ford stays for the
 * vehicles, 22 m downstream.
 *
 * The line crosses square to the creek: `u` points from the far (south-west) bank to the start
 * (north-east) bank, `f` points downstream. A stone sits at (t along u, s along f) from the
 * centre. Between big rocks (checkpoints) a level has one or two lines of stones: the safe line
 * of short hops and, on the older levels, a quick line of slippery stones and long jumps.
 */
import type { CreekLevel, StoneKind } from './balance'
import { mulberry32 } from '../../world/geometry'

/** The middle of the crossing, game metres. */
export const CENTRE = { x: -421, z: -439 }
const S2 = Math.SQRT1_2
/** Toward the start bank (north-east), and downstream (south-east). */
export const U = { x: S2, z: -S2 }
export const F = { x: S2, z: S2 }
/** The start ring on the north-east bank, the launch rock at the water's edge, the far rock and the bell. */
export const START_T = 13
export const LAUNCH_T = 9.4
export const FAR_T = -9.4
export const BELL_T = -11
export const RING_RADIUS = 2
/** Walk further than this from the ring and the game cancels. */
export const LEAVE_RADIUS = 45

/**
 * Racing side by side (src/net/lobby.ts): each racer gets a lane of stones of their own, LANE_GAP
 * m apart. Lane 0 is the usual line; 1, 2, 3 go downstream, upstream, further downstream.
 */
export const LANE_GAP = 3.8
export const MAX_LANES = 4
export const laneOffset = (lane: number) => (lane % 2 ? 1 : -1) * Math.ceil(lane / 2) * LANE_GAP

export const at = (t: number, s = 0) => ({ x: CENTRE.x + U.x * t + F.x * s, z: CENTRE.z + U.z * t + F.z * s })
export const START = at(START_T)
export const BELL = at(BELL_T, 1.4)

export interface Stone {
  i: number
  kind: StoneKind
  /** Along the crossing (t, + toward the start bank) and downstream (s), metres from CENTRE. */
  t: number
  s: number
  x: number
  z: number
  /** Top of the stone (game y), before it sinks. */
  y: number
  /** Radius of its flat top, metres. */
  r: number
  /** Stones you can hop on to, going across (toward FAR_T). The first is the safe line. */
  next: number[]
  /** And coming back (Shale Master's return). */
  prev: number[]
  /** Crawdad Catch: stones on the other line close enough to hop sideways to. */
  across: number[]
  crawdad: boolean
  /** A big rock: a fall brings you back to the last one of these. */
  checkpoint: boolean
  /** Its name on the stone line ("Turtle Rock"). */
  name?: string
}

export interface Course {
  level: CreekLevel
  /** Side-by-side racing: which lane (0 = the usual line). */
  lane: number
  stones: Stone[]
  /** The launch rock (start) and the far rock (finish, or the turn on Shale Master). */
  first: number
  last: number
  /** Shale Master: ring the bell on the far bank, then cross home. */
  thereAndBack: boolean
  /** The water surface here. */
  water: number
}

interface Seg { /** Big rocks along t. */ rocks: number[]; safe: { gap: number; s: number; kinds: StoneKind[] }; quick?: { gap: number; s: number; kinds: StoneKind[] }; crawdads: number }

const PLAN: Record<CreekLevel, Seg> = {
  // Big, dry, close stones in one line, and a rock in the middle to rest on.
  little: { rocks: [LAUNCH_T, 0.3, FAR_T], safe: { gap: 1.05, s: 0, kinds: ['dry'] }, crawdads: 3 },
  // A safe line of short hops on dry and wet stones, and a quick line of mossy and tippy ones.
  walker: { rocks: [LAUNCH_T, 3.1, -3.2, FAR_T], safe: { gap: 1.15, s: -0.85, kinds: ['dry', 'wet', 'dry', 'tippy'] }, quick: { gap: 1.6, s: 0.95, kinds: ['moss', 'wet', 'moss'] }, crawdads: 4 },
  // Slippery all the way, sinking stones; the quick line is long jumps only.
  master: { rocks: [LAUNCH_T, 0.2, FAR_T], safe: { gap: 1.4, s: -0.95, kinds: ['wet', 'moss', 'sink', 'tippy', 'moss'] }, quick: { gap: 2.55, s: 1.05, kinds: ['moss', 'sink'] }, crawdads: 5 },
}
const ROCK_NAMES = ['Launch Rock', 'Turtle Rock', 'Frog Rock', 'Far Rock']

/** The stones for one level. `ground(x, z)` is the terrain height; `water` the creek's surface here. */
export function buildCourse(level: CreekLevel, water: number, ground: (x: number, z: number) => number, lane = 0): Course {
  const plan = PLAN[level]
  const off = laneOffset(lane)
  const rand = mulberry32(level === 'little' ? 11 : level === 'walker' ? 23 : 37)
  const stones: Stone[] = []
  const add = (kind: StoneKind, t: number, s: number, r: number, lift: number) => {
    const p = at(t, s + off)
    // Tops sit just clear of the water; the launch and far rocks on the bank edge sit on the ground.
    const y = Math.max(water + lift, ground(p.x, p.z) + lift * 0.6)
    const st: Stone = { i: stones.length, kind, t, s: s + off, x: p.x, z: p.z, y, r, next: [], prev: [], across: [], crawdad: false, checkpoint: kind === 'rock' }
    stones.push(st)
    return st
  }
  const link = (a: Stone, b: Stone) => { if (!a.next.includes(b.i)) a.next.push(b.i); if (!b.prev.includes(a.i)) b.prev.push(a.i) }
  const rocks = plan.rocks.map((t, k) => {
    const r = add('rock', t, k === 0 || k === plan.rocks.length - 1 ? 0 : (k % 2 ? 0.2 : -0.2), 0.78, 0.3)
    r.name = k === 0 ? ROCK_NAMES[0] : k === plan.rocks.length - 1 ? ROCK_NAMES[3] : ROCK_NAMES[k]
    return r
  })
  const line = (a: Stone, b: Stone, spec: { gap: number; s: number; kinds: StoneKind[] }, kindAt: number): number => {
    // Evenly spaced between the two rocks, leaving room for each rock's top.
    const span = a.t - b.t - a.r - b.r + 0.6
    const n = Math.max(1, Math.round(span / spec.gap))
    const step = (a.t - b.t) / (n + 1)
    let prev = a
    for (let k = 1; k <= n; k++) {
      const t = a.t - step * k
      // Lines bow out to their side in the middle and meet at the rocks, with a little zigzag.
      const bow = Math.sin((Math.PI * k) / (n + 1))
      const s = spec.s * bow + (k % 2 ? 0.22 : -0.22) * (0.5 + rand() * 0.5)
      const kind = spec.kinds[kindAt++ % spec.kinds.length]
      const st = add(kind, t, s, kind === 'tippy' ? 0.34 : 0.3 + rand() * 0.06, 0.13)
      link(prev, st)
      prev = st
    }
    link(prev, b)
    return kindAt
  }
  let ks = 0, kq = 0
  for (let k = 0; k < rocks.length - 1; k++) {
    ks = line(rocks[k], rocks[k + 1], plan.safe, ks)
    if (plan.quick) kq = line(rocks[k], rocks[k + 1], plan.quick, kq)
  }
  // Sideways neighbours on the other line (Crawdad Catch hops between lines with the stick).
  for (const a of stones) for (const b of stones) {
    if (a === b || a.checkpoint || b.checkpoint || a.next.includes(b.i) || a.prev.includes(b.i)) continue
    if (Math.abs(a.t - b.t) < 1.1 && gap(a, b) <= 2.1) a.across.push(b.i)
  }
  // Crawdads on stones spread along the way (never on the rocks), a few on the quick line.
  const small = stones.filter((s) => !s.checkpoint)
  for (let k = 0; k < plan.crawdads && small.length; k++) {
    const st = small[Math.floor(((k + 0.5) / plan.crawdads) * small.length + rand() * 2) % small.length]
    st.crawdad = true
  }
  return { level, lane, stones, first: rocks[0].i, last: rocks[rocks.length - 1].i, thereAndBack: level === 'master', water }
}

/** Flat distance between two stones' centres. */
export const gap = (a: Stone, b: Stone) => Math.hypot(a.x - b.x, a.z - b.z)

/**
 * Where a hop goes: the stones reachable from `from` going `dir` (1 across, -1 home), within
 * `range` metres. A long jump also looks one stone further. The stick (`side`, -1 left .. 1 right
 * of the way you face) picks between lines; with no stick, the safe line (or the furthest a long
 * jump reaches along it).
 */
export function hopTarget(c: Course, from: Stone, dir: 1 | -1, side: number, range: number, long: boolean, across = false): Stone | null {
  const nextOf = (s: Stone) => (dir === 1 ? s.next : s.prev).map((i) => c.stones[i])
  let cands = nextOf(from)
  if (long) cands = [...cands, ...cands.flatMap(nextOf)]
  // Crawdad Catch: push the stick and you can hop over to the other line.
  if (across && Math.abs(side) > 0.35) cands = [...cands, ...from.across.map((i) => c.stones[i])]
  cands = cands.filter((s, k, all) => all.indexOf(s) === k && gap(from, s) <= range)
  if (!cands.length) return null
  // The kid's right, going this way: across is -U (home is +U), so right = (-fz, fx) of the facing.
  const fx = -U.x * dir, fz = -U.z * dir
  const rx = -fz, rz = fx
  const lateral = (s: Stone) => ((s.x - from.x) * rx + (s.z - from.z) * rz) / Math.max(0.3, gap(from, s))
  const progress = (s: Stone) => (from.t - s.t) * dir
  if (across && Math.abs(side) > 0.35) {
    // The stone most that way; between equals, the one furthest along.
    const want = cands.filter((s) => lateral(s) * side > 0.3 && progress(s) > -0.4)
    if (want.length) return want.reduce((best, s) => (lateral(s) * side + progress(s) * 0.3 > lateral(best) * side + progress(best) * 0.3 ? s : best))
  }
  if (Math.abs(side) > 0.35) {
    // Push the stick: the stone most that way, then the furthest.
    return cands.reduce((best, s) => (lateral(s) * side > lateral(best) * side + 0.15 || (Math.abs(lateral(s) * side - lateral(best) * side) <= 0.15 && progress(s) > progress(best)) ? s : best))
  }
  const safeLine = (s: Stone) => (dir === 1 ? from.next[0] : from.prev[0]) === s.i
  if (!long) return cands.find(safeLine) ?? cands[0]
  // A long jump with no stick: as far along as it goes, staying on the line you're on.
  return cands.reduce((best, s) => (progress(s) > progress(best) + 0.1 ? s : best))
}
