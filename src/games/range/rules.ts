/**
 * Hay Bale Range rules: where everything stands, what it scores, streaks,
 * ribbons and the helper levels. Pure data and maths (no three.js or React),
 * so the game, the scene and the Node check share it.
 *
 * Layout offsets are metres from the firing line; the lane runs north (-z).
 */

/** The firing line: the start ring's centre. The range faces north. */
export const RANGE = { x: -138, z: -610 } as const

/** Round 1 is still targets, round 2 things move; each this long (seconds). */
export const ROUND_SECONDS = 60

export const CAN = { radius: 0.09, height: 0.24 }
export const BOARD = { radius: 0.55, centreY: 0.95 }
/** A bullseye pays out once, then rests this long (seconds) before it scores again. */
export const BOARD_REST = 3
/** The foam blaster holds this many darts and reloads by itself when it runs dry (seconds). */
export const BLASTER = { magazine: 6, reload: 1.5 }
/** Shot speeds at the range, m/s: a slingshot's from a quick tug to a full pull, the blaster's darts. */
export const SHOT_SPEED = { slingshot: { min: 20, max: 44 }, blaster: 40 }
export const BALLOON = { radius: 0.22 }
export const TIN = { radius: 0.25 }

export const LAYOUT = {
  /** Plank on two sawhorses; the cans stand on it. */
  plank: { dx: 0, dz: -10, top: 0.95, halfWidth: 1.1 },
  boards: [
    { id: 'L', dx: -2.3, dz: -13 },
    { id: 'R', dx: 2.6, dz: -20 },
  ],
  /** Balloons tied to T-posts. */
  balloons: { dxs: [-1.2, -0.4, 0.4, 1.2], dz: -17, postTop: 1.25, floatY: 1.85 },
  /** Clothesline between two posts; the tin rides it in round 2. */
  line: { dz: -12, halfSpan: 4.2, y: 2.2, tinY: 1.85, travel: 3.2, speed: 0.9 },
  /** Round bales lying side by side, axis along x. */
  backstop: { dz: -27, count: 7, radius: 0.75, length: 1.25 },
  windSock: { dx: 4.6, dz: -6 },
  sign: { dx: -3.4, dz: 1.4 },
} as const

export const POINTS = { can: 10, goldCan: 30, balloon: 20, tin: 40, pyramid: 50, critter: 25, clay: 40 } as const

/**
 * Plywood critters that flip up somewhere downrange for a moment, then drop (both rounds,
 * after `first` seconds). One at a time; `gap` is the wait between them (seconds, min-max).
 */
export const CRITTER = {
  // Off to the sides, where the can table, balloons and boards don't hide them; each on a stump.
  // Left ones sit wide of board L as seen from the over-the-shoulder camera (0.95 m right).
  spots: [{ dx: -5.5, dz: -15 }, { dx: 3.9, dz: -15 }, { dx: -7, dz: -22.5 }, { dx: 5.0, dz: -24 }, { dx: 6.2, dz: -19 }],
  up: 2.4, gap: [1.2, 3], first: 6, radius: 0.34, height: 0.85, stump: 0.5,
} as const

/**
 * The clay finale: the last `finale` seconds of round 2, a trap off to the west throws clays
 * across the lane every `every` seconds. Each flies `flight` seconds from `from` to `to`
 * (offsets from the firing line), peaking `peak` metres above the trap.
 */
export const CLAY = { finale: 20, every: 2.2, flight: 2.6, peak: 3, radius: 0.2, from: { dx: -9, dz: -19 }, to: { dx: 8, dz: -22 } } as const

/** Where a clay is `t` seconds into its flight (offsets from the firing line, metres above the trap's ground). */
export function clayAt(t: number): { dx: number; dz: number; up: number } {
  const k = Math.min(1, Math.max(0, t / CLAY.flight))
  return {
    dx: CLAY.from.dx + (CLAY.to.dx - CLAY.from.dx) * k,
    dz: CLAY.from.dz + (CLAY.to.dz - CLAY.from.dz) * k,
    up: 1 + 4 * CLAY.peak * k * (1 - k),
  }
}

/**
 * The can pyramid, 3-2-1 on the plank: each can's offset along the plank, its
 * row (0 = bottom) and the cans it stands on.
 */
export const PYRAMID: { x: number; row: number; restsOn: number[] }[] = [
  { x: -0.2, row: 0, restsOn: [] },
  { x: 0, row: 0, restsOn: [] },
  { x: 0.2, row: 0, restsOn: [] },
  { x: -0.1, row: 1, restsOn: [0, 1] },
  { x: 0.1, row: 1, restsOn: [1, 2] },
  { x: 0, row: 2, restsOn: [3, 4] },
]

/** The cans that lose their footing when can `down` goes (each falls if any can under it goes). */
export function fallsWith(down: number, up: boolean[]): number[] {
  const standing = [...up]
  standing[down] = false
  const out: number[] = []
  let changed = true
  while (changed) {
    changed = false
    PYRAMID.forEach((c, i) => {
      if (standing[i] && c.restsOn.some((j) => !standing[j])) {
        standing[i] = false
        out.push(i)
        changed = true
      }
    })
  }
  return out
}

/** Bullseye points by how far from the middle the shot hit (metres). */
export function ringPoints(dist: number): number {
  if (dist <= 0.14) return 50
  if (dist <= 0.32) return 30
  return 10
}

/** Hits in a row. From the 5th, every point counts double until a shot misses. */
/** Hits in a row that fill the streak meter, and how long the "Hot shot" it gives lasts (seconds). */
export const HOT = { fill: 5, time: 6 }

/**
 * Hits in a row fill the meter; full, it turns into a few seconds of "Hot shot" where every
 * point counts double and a miss can't break it. When it runs out the meter starts again.
 */
export class Streak {
  count = 0
  /** Seconds of Hot shot left (0: not hot). */
  hot = 0
  /** Counts a hit; true when this hit fills the meter and starts a Hot shot. */
  hit(): boolean {
    this.count++
    if (this.hot <= 0 && this.count >= HOT.fill) { this.hot = HOT.time; return true }
    return false
  }
  miss() { if (this.hot <= 0) this.count = 0 }
  /** Runs the Hot shot down; true on the frame it ends. */
  tick(dt: number): boolean {
    if (this.hot <= 0) return false
    this.hot -= dt
    if (this.hot > 0) return false
    this.hot = 0
    this.count = 0
    return true
  }
  get multiplier() { return this.hot > 0 ? 2 : 1 }
  /** The meter: filling toward a Hot shot, then draining while it runs. */
  get fill() { return this.hot > 0 ? this.hot / HOT.time : Math.min(1, this.count / HOT.fill) }
}

/**
 * One goal per round for the mission chip; done gives a bonus. `kind` is what counts toward it.
 */
export interface Mission { kind: 'bullseye' | 'can' | 'balloon' | 'critter' | 'tin' | 'clay' | 'pyramid'; text: string; total: number }
export const MISSIONS: Record<1 | 2, Mission[]> = {
  1: [
    { kind: 'bullseye', text: 'Hit 2 bullseyes', total: 2 },
    { kind: 'can', text: 'Knock 6 cans', total: 6 },
    { kind: 'balloon', text: 'Pop 4 balloons', total: 4 },
    { kind: 'critter', text: 'Hit 2 critters', total: 2 },
  ],
  2: [
    { kind: 'tin', text: 'Ding the tin twice', total: 2 },
    { kind: 'balloon', text: 'Pop 5 drifting balloons', total: 5 },
    { kind: 'pyramid', text: 'Clear a whole pyramid', total: 1 },
    { kind: 'critter', text: 'Hit 3 critters', total: 3 },
  ],
}
export const MISSION_BONUS = 60

export interface Ribbon { name: string; at: number; colour: string }
export const RIBBONS: Ribbon[] = [
  { name: 'White ribbon', at: 300, colour: '#efeae0' },
  { name: 'Red ribbon', at: 800, colour: '#c0392b' },
  { name: 'Blue ribbon', at: 1500, colour: '#2e6fd0' },
  { name: 'Grand Champion', at: 2500, colour: '#7d3c98' },
]
export function ribbonFor(score: number): Ribbon | null {
  let best: Ribbon | null = null
  for (const r of RIBBONS) if (score >= r.at) best = r
  return best
}
export function nextRibbon(score: number): (Ribbon & { need: number }) | null {
  const r = RIBBONS.find((x) => score < x.at)
  return r ? { ...r, need: r.at - score } : null
}

export type HelperLevel = 'little' | 'big' | 'grown'
export const HELPER_ORDER: HelperLevel[] = ['little', 'big', 'grown']
/**
 * How much the game helps; never the points. pad: extra hit radius (a near miss
 * still hits). rangefinder: the scope reads the distance under the crosshair;
 * nearest: it also lights the distance line to use. sway: how far the scope drifts
 * (radians; Shift / L3 steadies it). assist: a controller's look slows over targets.
 * wind: strongest sideways push on slingshot pellets in round 2 (m/s²).
 */
export const HELPERS: Record<HelperLevel, { name: string; pad: number; rangefinder: boolean; nearest: boolean; sway: number; assist: boolean; wind: number }> = {
  little: { name: 'Little', pad: 0.35, rangefinder: true, nearest: true, sway: 0, assist: true, wind: 0 },
  big: { name: 'Big kid', pad: 0.15, rangefinder: true, nearest: false, sway: 0.005, assist: true, wind: 0.6 },
  grown: { name: 'Grown-up', pad: 0, rangefinder: false, nearest: false, sway: 0.01, assist: false, wind: 1.4 },
}

/**
 * The scope while aiming (Ivan 2026-12-06: a reticle with lines for each distance instead of the
 * arc). The targets stand 10-20 m out; the backstop is at 27 m.
 */
export const SCOPE = { zoom: 1.3, marks: [10, 15, 20, 25] }
