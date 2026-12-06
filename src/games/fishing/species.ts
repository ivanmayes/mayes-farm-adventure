/**
 * What lives in the farm ponds and when it bites. Pure data and maths, no
 * three.js or React, so tools/check-fishing.ts can roll thousands of catches.
 *
 * The fish are the ones Arkansas farm ponds are stocked with (UAPB pond
 * stocking guide): bluegill, redear sunfish, largemouth bass, channel catfish.
 * Plus a snapping turtle, an old boot and the pond legend, Old Whiskers
 * (a placeholder name until the family picks one).
 *
 * Odds depend on the depth under the bobber (the carved pond bowl) and the
 * hour of the day (src/world/time.ts): each species prefers a depth (a bell
 * curve around `depth`) and a time of day (`time` weights).
 */

export type TimeBucket = 'dawn' | 'day' | 'dusk' | 'night'
export type ModeId = 'helper' | 'normal' | 'pro'
export type Rng = () => number

export interface Species {
  id: string
  name: string
  /** Length range, inches. */
  len: [number, number]
  /** Weight in pounds = length^3 / k. */
  k: number
  /** Body colour for the procedural fish (fishMesh.ts). */
  colour: string
  /** Favourite depth under the bobber, metres, and how picky it is about it. */
  depth: number
  spread: number
  /** Never bites in water shallower than this. */
  minDepth?: number
  /** How common it is overall. */
  base: number
  time: Record<TimeBucket, number>
  /** How hard it pulls, 0..1. */
  pull: number
  /** Seconds of fighting before it tires. */
  stamina: number
  /** Counts for derby inches (fish do; the boot and the turtle don't). */
  scores: boolean
  /** Shown in the journal: when it bites best. */
  best: string
}

export const SPECIES: Species[] = [
  { id: 'bluegill', name: 'Bluegill', len: [4, 9], k: 1000, colour: '#5d7f8c', depth: 0.7, spread: 0.8, base: 1,
    time: { dawn: 1, day: 1.4, dusk: 0.8, night: 0.2 }, pull: 0.32, stamina: 6, scores: true, best: 'Daytime, shallow' },
  { id: 'redear', name: 'Redear sunfish', len: [6, 11], k: 1100, colour: '#7f8a4a', depth: 1.9, spread: 0.8, base: 0.6,
    time: { dawn: 0.6, day: 1, dusk: 0.6, night: 0.1 }, pull: 0.42, stamina: 7, scores: true, best: 'Daytime, deeper' },
  { id: 'bass', name: 'Largemouth bass', len: [10, 21], k: 1900, colour: '#5f7a3a', depth: 1.4, spread: 0.9, base: 0.55,
    time: { dawn: 1.3, day: 0.35, dusk: 1.3, night: 0.3 }, pull: 0.7, stamina: 9, scores: true, best: 'Dawn and dusk' },
  { id: 'catfish', name: 'Channel catfish', len: [12, 28], k: 2300, colour: '#6f6a5e', depth: 2.8, spread: 0.9, base: 0.6,
    time: { dawn: 0.4, day: 0.15, dusk: 0.7, night: 1.6 }, pull: 0.85, stamina: 11, scores: true, best: 'Night, deep water' },
  { id: 'whiskers', name: 'Old Whiskers', len: [34, 40], k: 2300, colour: '#4a4238', depth: 3.1, spread: 0.6, minDepth: 2.5, base: 0.06,
    time: { dawn: 0, day: 0, dusk: 0, night: 1 }, pull: 0.97, stamina: 16, scores: true, best: 'Only at night, deepest water' },
  { id: 'turtle', name: 'Snapping turtle', len: [8, 14], k: 900, colour: '#4d4a32', depth: 0.5, spread: 1.2, base: 0.15,
    time: { dawn: 1, day: 1, dusk: 1, night: 1 }, pull: 0.5, stamina: 6, scores: false, best: 'Any time' },
  { id: 'boot', name: 'Old boot', len: [10, 11], k: 3000, colour: '#3b2e22', depth: 1.6, spread: 2, base: 0.08,
    time: { dawn: 1, day: 1, dusk: 1, night: 1 }, pull: 0.12, stamina: 1, scores: false, best: 'Any time (sadly)' },
]

const byId = new Map(SPECIES.map((s) => [s.id, s]))
export function speciesById(id: string): Species {
  const s = byId.get(id)
  if (!s) throw new Error(`no species ${id}`)
  return s
}

export interface Mode {
  name: string
  /** Seconds from the bobber settling to the bite. */
  wait: [number, number]
  /** Up to this many fake nibbles before the bite. */
  nibbles: number
  /** Seconds to hook after the dunk. */
  hookWindow: number
  /** Hooks by itself this long after the dunk (Helper), else 0. */
  autoHook: number
  /** Striking during a nibble scares the fish off. */
  earlyScares: boolean
  /** Seconds at full tension before the line snaps (Infinity: never). */
  snapTime: number
  /** Tension can't go over this (Helper keeps it under the snap line). */
  tensionCap: number
  /** Scales how hard fish pull. */
  pullScale: number
}

export const MODES: Record<ModeId, Mode> = {
  helper: { name: 'Helper', wait: [1.5, 3], nibbles: 0, hookWindow: 2, autoHook: 0.3, earlyScares: false, snapTime: Infinity, tensionCap: 0.92, pullScale: 0.75 },
  normal: { name: 'Normal', wait: [2, 6], nibbles: 2, hookWindow: 0.6, autoHook: 0, earlyScares: true, snapTime: 0.8, tensionCap: 1.3, pullScale: 1 },
  pro: { name: 'Pro', wait: [3, 9], nibbles: 4, hookWindow: 0.35, autoHook: 0, earlyScares: true, snapTime: 0.45, tensionCap: 1.3, pullScale: 1.1 },
}
export const MODE_ORDER: ModeId[] = ['helper', 'normal', 'pro']

/** Dawn and dusk are the hours around sunrise (7.1) and sunset (17.1). */
export function timeBucket(hour: number): TimeBucket {
  const h = ((hour % 24) + 24) % 24
  if (h >= 5.5 && h < 8.5) return 'dawn'
  if (h >= 8.5 && h < 16.5) return 'day'
  if (h >= 16.5 && h < 19.5) return 'dusk'
  return 'night'
}

/** How likely each species is to take the bait at this depth and hour (relative weights). */
export function catchWeights(depth: number, hour: number): number[] {
  const b = timeBucket(hour)
  return SPECIES.map((s) => {
    if (s.minDepth !== undefined && depth < s.minDepth) return 0
    const d = (depth - s.depth) / s.spread
    return s.base * s.time[b] * Math.exp(-0.5 * d * d)
  })
}

/** What bites. */
export function rollCatch(depth: number, hour: number, rng: Rng): Species {
  const w = catchWeights(depth, hour)
  let r = rng() * w.reduce((a, b) => a + b, 0)
  for (let i = 0; i < SPECIES.length; i++) {
    r -= w[i]
    if (r <= 0 && w[i] > 0) return SPECIES[i]
  }
  return SPECIES[0]
}

/** A length in inches, small ones more common, rounded to the half inch. */
export function lengthFor(s: Species, rng: Rng): number {
  const [a, b] = s.len
  return Math.round((a + (b - a) * Math.pow(rng(), 1.6)) * 2) / 2
}

export const weightLb = (s: Species, length: number) => Math.round((length ** 3 / s.k) * 10) / 10

/** Inches counted in the derby. */
export const derbyInches = (s: Species, length: number) => (s.scores ? Math.round(length) : 0)
