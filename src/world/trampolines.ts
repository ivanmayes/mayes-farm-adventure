/**
 * Backyard trampolines: where they stand and how they bounce.
 * Pure data and maths, no three.js scene code, so the motor, the colliders
 * and Node tests can all use it.
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'

export interface Trampoline {
  id: string
  name: string
  x: number
  z: number
  /** Radius of the jumping mat, metres. A 14 ft trampoline is ~4.3 m across. */
  radius: number
  /** Mat height above the ground at the centre. */
  height: number
}

/**
 * Amirah's trampoline, on the porch-side lawn east of the farmhouse (house at -129, -521, porch on its east wall),
 * ~10 m off the porch and 11 m clear of the yard trees (from trees.bin), between the house and the woods. Ivan picked this side of the house (2026-12-05).
 */
export const TRAMPOLINES: Trampoline[] = [
  { id: 'amirah', name: "Amirah's trampoline", x: -111, z: -525, radius: 2.15, height: 0.9 },
]

/** The motor's gravity (MOVE.gravity in src/player/motor.ts), m/s². */
export const GRAVITY = 22

/** Seconds until something at `h` m above the mat, moving up at `vy` m/s, lands on it. */
export function timeToLand(vy: number, h: number) {
  return (vy + Math.sqrt(vy * vy + 2 * GRAVITY * Math.max(0, h))) / GRAVITY
}

/** Bounce tuning, m/s. Height = v² / (2 × GRAVITY). */
export const BOUNCE = {
  /** Every landing bounces at least this much (~0.7 m), even standing still. */
  min: 5.5,
  /** Share of the landing speed the mat gives back. */
  keep: 0.92,
  /** Extra speed for a jump pressed just before landing ("pumping"). */
  kick: 3.4,
  /** How early before touching the mat a jump press still counts, seconds. */
  window: 0.3,
  /**
   * How late after leaving the mat a jump press still counts as the pump (it adds the
   * kick then), seconds. In that moment a press never starts a flip: playtest kids
   * pressing a hair late got an unwanted front flip and flopped.
   */
  late: 0.12,
  /** Top speed (~5.5 m high). */
  max: 15.5,
  /** Horizontal speed kept through a bounce, so you stay over the mat. */
  carry: 0.55,
}

export const matTop = (hm: Heightmap, t: Trampoline) => sampleHeight(hm, t.x, t.z) + t.height

/** The trampoline whose mat the feet are on (within a few cm), or null. */
export function trampolineUnder(hm: Heightmap, x: number, y: number, z: number): Trampoline | null {
  for (const t of TRAMPOLINES) {
    if (Math.hypot(x - t.x, z - t.z) > t.radius - 0.1) continue
    if (Math.abs(y - matTop(hm, t)) < 0.2) return t
  }
  return null
}

/** Speed off the mat for a landing at `fall` m/s down. */
export function bounceSpeed(fall: number, pumped: boolean): number {
  return Math.min(BOUNCE.max, Math.max(BOUNCE.min, fall * BOUNCE.keep + (pumped ? BOUNCE.kick : 0)))
}

/** The last bounce, for the mat's dip, the sound and the HUD. */
export const trampolineFx = { id: '', at: -10, impact: 0, count: 0, /** Where on the mat, from its centre. */ x: 0, z: 0 }

/** How far the mat centre is pushed down `t` seconds after a landing at `impact` m/s: a quick damped wobble. */
export function matDip(impact: number, t: number): number {
  if (t < 0 || t > 1.2) return 0
  const a = Math.min(0.55, 0.1 + impact * 0.03)
  return a * Math.exp(-t * 7) * Math.cos(t * 16)
}
