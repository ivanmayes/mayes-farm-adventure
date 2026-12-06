/**
 * Things to hit: tin cans on a rail, bullseyes, balloons, moles, drone targets.
 * Pure data with simple shapes (an upright cylinder or a sphere), tested against
 * projectiles and hitscan rays in JS, so they need no physics colliders.
 *
 *   const off = registerTarget({ id: 'can-1', kind: 'can', x, y, z, radius: 0.04, height: 0.12, points: 10,
 *                                onHit: (t, hit) => addPoints(t.points) })
 *
 * <Targets/> draws every registered target by kind; a 'custom' target is drawn by its game.
 */
import * as THREE from 'three'
import { emitGameEvent } from './events'

export type TargetKind = 'can' | 'bullseye' | 'balloon' | 'mole' | 'bottle' | 'custom'

export interface Target {
  id: string
  kind: TargetKind
  /** Bottom centre for cylinders, centre for spheres. */
  x: number
  y: number
  z: number
  radius: number
  /** Cylinder height; omit for a sphere. */
  height?: number
  points: number
  /** Bullseye: which way the face looks (radians, 0 = north). */
  facing?: number
  colour?: string
  /** Extra hit radius (metres) that doesn't change how it looks: a near miss still hits. Helper levels set it. */
  hitPad?: number
  /** Up and hittable. Hit targets go down until the game resets them. */
  up: boolean
  /** Seconds since it was hit (for the knock-over animation). */
  downFor: number
  /** Velocity it was knocked with (cans fly off). */
  knock: THREE.Vector3
  onHit?: (t: Target, hit: TargetHit) => void
}

export interface TargetHit {
  point: THREE.Vector3
  /** Direction and speed of what hit it. */
  velocity: THREE.Vector3
  /** 'projectile' or 'ray'. */
  by: string
}

const targets = new Map<string, Target>()
/** Bumped on every add/remove so <Targets/> knows to rebuild. */
export const targetsVersion = { n: 0 }

export function registerTarget(t: Omit<Target, 'up' | 'downFor' | 'knock'> & { up?: boolean }): () => void {
  const full: Target = { up: true, downFor: 0, knock: new THREE.Vector3(), ...t }
  targets.set(t.id, full)
  targetsVersion.n++
  return () => {
    if (targets.get(t.id) === full) { targets.delete(t.id); targetsVersion.n++ }
  }
}

export const listTargets = () => [...targets.values()]
export const getTarget = (id: string) => targets.get(id)

/** Stand a target back up (a new round). */
export function resetTarget(id: string) {
  const t = targets.get(id)
  if (t) { t.up = true; t.downFor = 0; t.knock.set(0, 0, 0) }
}

/** Knock a target down: plays its hit, tells the game, and the event bus. */
export function hitTarget(t: Target, hit: TargetHit) {
  if (!t.up) return
  t.up = false
  t.downFor = 0
  t.knock.copy(hit.velocity).multiplyScalar(0.35).add(new THREE.Vector3(0, 2.5, 0))
  t.onHit?.(t, hit)
  emitGameEvent('target:hit', { id: t.id, kind: t.kind, points: t.points })
}

const tmp = { a: new THREE.Vector3(), d: new THREE.Vector3(), c: new THREE.Vector3() }

/**
 * First standing target the segment p0 -> p1 passes through (thickened by `radius`),
 * with the fraction along the segment, or null.
 */
export function segmentHitsTarget(p0: THREE.Vector3, p1: THREE.Vector3, radius = 0): { target: Target; t: number } | null {
  let best: { target: Target; t: number } | null = null
  const d = tmp.d.subVectors(p1, p0)
  const len2 = d.lengthSq()
  if (len2 < 1e-12) return null
  for (const t of targets.values()) {
    if (!t.up) continue
    const r = t.radius + (t.hitPad ?? 0) + radius
    let f: number | null = null
    if (t.height === undefined) {
      // Sphere.
      tmp.c.set(t.x, t.y, t.z)
      f = raySphere(p0, d, tmp.c, r)
    } else {
      // Upright cylinder: closest approach in the horizontal plane, then check the height.
      const ox = p0.x - t.x, oz = p0.z - t.z
      const a = d.x * d.x + d.z * d.z, b = 2 * (ox * d.x + oz * d.z), c = ox * ox + oz * oz - r * r
      if (c <= 0) f = 0
      else if (a > 1e-12) {
        const disc = b * b - 4 * a * c
        if (disc >= 0) f = (-b - Math.sqrt(disc)) / (2 * a)
      }
      if (f !== null) {
        const y = p0.y + d.y * Math.max(0, f)
        const pad = radius + (t.hitPad ?? 0)
        if (y < t.y - pad || y > t.y + t.height + pad) f = null
      }
    }
    if (f !== null && f >= 0 && f <= 1 && (!best || f < best.t)) best = { target: t, t: f }
  }
  return best
}

function raySphere(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, r: number): number | null {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z
  const a = d.lengthSq(), b = 2 * (ox * d.x + oy * d.y + oz * d.z), cc = ox * ox + oy * oy + oz * oz - r * r
  if (cc <= 0) return 0
  const disc = b * b - 4 * a * cc
  if (disc < 0) return null
  return (-b - Math.sqrt(disc)) / (2 * a)
}

/** Advance knock-down animations. Called by <Games/>. */
export function tickTargets(dt: number) {
  for (const t of targets.values()) {
    if (t.up) continue
    t.downFor += dt
    if (t.kind === 'can' || t.kind === 'bottle') {
      // Fly off and fall to the ground (a rough arc; the game decides when to stand it back up).
      t.knock.y -= 15 * dt
      t.x += t.knock.x * dt; t.y += t.knock.y * dt; t.z += t.knock.z * dt
      if (t.downFor > 1.5) t.knock.set(0, 0, 0)
    }
  }
}
