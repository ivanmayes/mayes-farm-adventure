/**
 * Boost pickups on the drone courses: glowing blue orbs a little off the racing
 * line (Ivan, 2026-12-06: "speed boosts that you can get that are slightly off
 * course"). Fly through one for DRONE.turbo.time seconds of full boost, which
 * pushes forward on its own but turns stiffly (sim.ts boostTurn). Grabbing one
 * costs a small detour, so it's a choice, not a freebie. Each comes back after
 * BOOST.respawn seconds.
 *
 * Pure data and logic (headless checks use it); Drone.tsx draws them.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { CORRIDOR_HALF_WIDTH, courseLegs, type DroneCourseSpec } from './courses'
import { DRONE, type DroneSim } from './sim'

export const BOOST = {
  /** Only legs at least this long (m) get one. */
  minLeg: 45,
  /** How far along the leg. */
  along: 0.45,
  /** Sideways off the line, metres: off the racing line but inside the tree-free corridor. */
  side: CORRIDOR_HALF_WIDTH - 0.7,
  /** Grab radius around the orb (the drone's own radius is added). */
  radius: 1.4,
  respawn: 10,
}

export interface BoostPickup {
  x: number
  y: number
  z: number
  /** Seconds until it's back (0 = there). */
  away: number
}

/** The boost spots of a course: on every other long leg, alternating sides. */
export function boostSpots(hm: Heightmap, spec: DroneCourseSpec): THREE.Vector3[] {
  const out: THREE.Vector3[] = []
  let flip = 1, n = 0
  for (const l of courseLegs(hm, spec)) {
    const dx = l.bx - l.ax, dz = l.bz - l.az, len = Math.hypot(dx, dz)
    if (len < BOOST.minLeg || n++ % 2 === 1) continue
    const t = BOOST.along
    const sx = -dz / len, sz = dx / len
    out.push(new THREE.Vector3(l.ax + dx * t + sx * BOOST.side * flip, l.ay + (l.by - l.ay) * t, l.az + dz * t + sz * BOOST.side * flip))
    flip = -flip
  }
  return out
}

/** The pickups of the running course (null when no time trial runs). Drone.tsx draws these. */
export const droneBoosts: { list: BoostPickup[]; taken: number } = { list: [], taken: 0 }

export function resetBoosts(spots: THREE.Vector3[]) {
  droneBoosts.list = spots.map((p) => ({ x: p.x, y: p.y, z: p.z, away: 0 }))
  droneBoosts.taken = 0
}

export function clearBoosts() {
  droneBoosts.list = []
}

const seg = { d: new THREE.Vector3(), p: new THREE.Vector3() }

/** Ticks the pickups; returns the one the drone grabbed this step (and starts its boost), or null. */
export function tickBoosts(sim: DroneSim, dt: number): BoostPickup | null {
  let got: BoostPickup | null = null
  for (const b of droneBoosts.list) {
    if (b.away > 0) { b.away = Math.max(0, b.away - dt); continue }
    // Closest point of this step's move to the orb, so a fast pass can't skip it.
    const d = seg.d.subVectors(sim.pos, sim.prev)
    const l2 = d.lengthSq()
    const t = l2 > 1e-8 ? THREE.MathUtils.clamp(((b.x - sim.prev.x) * d.x + (b.y - sim.prev.y) * d.y + (b.z - sim.prev.z) * d.z) / l2, 0, 1) : 0
    const p = seg.p.copy(sim.prev).addScaledVector(d, t)
    if (Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z) > BOOST.radius + DRONE.radius) continue
    b.away = BOOST.respawn
    sim.turboT = DRONE.turbo.time
    sim.battery = 1
    droneBoosts.taken++
    got = b
  }
  return got
}
