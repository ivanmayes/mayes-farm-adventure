/**
 * The tree swing: where it hangs and which way it swings. Pure data and maths,
 * no three.js scene code, so the player, the swing games, the scene and Node
 * checks all agree on where the seat is.
 *
 * Bearings are compass degrees: 0 = north (-z), 90 = east (+x), 180 = south (+z).
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'

export interface TreeSwing {
  id: string
  /** The broadleaf it hangs from (treeSpots CommonTree_5, scale 1.67, from trees.bin). */
  trunk: { x: number; z: number }
  /** The limb grows out of the trunk this way, this far, to where the ropes are tied. */
  limbBearing: number
  limbLength: number
  /** The seat swings forward this way (and back the opposite way). */
  launchBearing: number
  /** Rope length, metres (no real swing info yet: a plank on 3 m of rope). */
  rope: number
  /** Seat height above the ground at rest. */
  seatHeight: number
  /** The start ring: this far from the seat along the limb (out of the swing's path). */
  ringOut: number
  ringRadius: number
}

/**
 * Ivan (2026-12-06): swing the opposite way from the trampoline (-111, -525), where there is room.
 * The scan of main 6e3cda2 found bearing 130 (south-east) clear for over 22 m, gently downhill,
 * no fence or road within 6 m. The limb grows north-east, so the seat clears the trunk and the
 * cedar at (-105.6, -512.3) at every angle.
 */
export const SWING: TreeSwing = {
  id: 'tree-swing',
  trunk: { x: -101.0, z: -517.3 },
  limbBearing: 40,
  limbLength: 2.5,
  launchBearing: 130,
  rope: 3,
  seatHeight: 0.55,
  ringOut: 3,
  ringRadius: 1.4,
}

/** Unit vector on the ground for a compass bearing. */
export function bearingDir(deg: number) {
  const r = (deg * Math.PI) / 180
  return { x: Math.sin(r), z: -Math.cos(r) }
}

/** Where the seat hangs at rest (under the rope tie), on the ground plane. */
export function restPoint(s: TreeSwing = SWING) {
  const l = bearingDir(s.limbBearing)
  return { x: s.trunk.x + l.x * s.limbLength, z: s.trunk.z + l.z * s.limbLength }
}

/** The rope tie on the limb (the pendulum's pivot). */
export function pivotOf(hm: Heightmap, s: TreeSwing = SWING) {
  const r = restPoint(s)
  return { x: r.x, y: sampleHeight(hm, r.x, r.z) + s.seatHeight + s.rope, z: r.z }
}

/** The seat at swing angle theta (radians, positive = forward along the launch bearing). */
export function seatAt(hm: Heightmap, theta: number, s: TreeSwing = SWING) {
  const p = pivotOf(hm, s)
  const d = bearingDir(s.launchBearing)
  const out = s.rope * Math.sin(theta)
  return { x: p.x + d.x * out, y: p.y - s.rope * Math.cos(theta), z: p.z + d.z * out }
}

/** The seat's velocity, m/s, at angle theta turning at omega rad/s. */
export function seatVelocity(theta: number, omega: number, s: TreeSwing = SWING) {
  const d = bearingDir(s.launchBearing)
  const v = s.rope * omega
  return { x: d.x * v * Math.cos(theta), y: v * Math.sin(theta), z: d.z * v * Math.cos(theta) }
}

/** Signed metres from the seat's rest point along the launch line (forward is positive). */
export function alongLaunch(x: number, z: number, s: TreeSwing = SWING) {
  const r = restPoint(s)
  const d = bearingDir(s.launchBearing)
  return (x - r.x) * d.x + (z - r.z) * d.z
}

/** A point on the launch line `dist` metres out from the rest point. */
export function launchPoint(dist: number, s: TreeSwing = SWING) {
  const r = restPoint(s)
  const d = bearingDir(s.launchBearing)
  return { x: r.x + d.x * dist, z: r.z + d.z * dist }
}

/** The start ring: beside the seat on the limb side, out of the swing's path. */
export function ringOf(s: TreeSwing = SWING) {
  const r = restPoint(s)
  const l = bearingDir(s.limbBearing)
  return { x: r.x + l.x * s.ringOut, z: r.z + l.z * s.ringOut, radius: s.ringRadius }
}
