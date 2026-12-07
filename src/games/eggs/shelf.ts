/**
 * The nest-box shelf and its ramp as boxes in the world: the colliders the snake
 * climbs, and the shapes the scene draws its boards on. No React, so Node checks share it.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { COOP, SHELF, SHELF_MID, coopToWorld } from './rules'
import { eggSpots } from './spots'

export interface ShelfBox { x: number; y: number; z: number; hx: number; hy: number; hz: number; q: THREE.Quaternion; name: 'shelf' | 'ramp' }

/** Slope of the ramp board, radians. */
export const RAMP_ANGLE = Math.atan2(SHELF.top, SHELF.rampLen)

export function eggShelfBoxes(hm: Heightmap): ShelfBox[] {
  const { floorY } = eggSpots(hm)
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), COOP.rot)
  const t = SHELF.thick
  const [sx, sz] = coopToWorld(SHELF_MID, (SHELF.z0 + SHELF.z1) / 2)
  const shelf: ShelfBox = { name: 'shelf', x: sx, y: floorY + SHELF.top - t / 2, z: sz, hx: SHELF.depth / 2, hy: t / 2, hz: (SHELF.z1 - SHELF.z0) / 2, q: yaw.clone() }
  // The ramp: top edge on the shelf's +z end, foot on the ground rampLen further on.
  const a = RAMP_ANGLE
  const hyp = Math.hypot(SHELF.rampLen, SHELF.top)
  const lz = SHELF.z1 + SHELF.rampLen / 2 - (t / 2) * Math.sin(a)
  const [rx, rz] = coopToWorld(SHELF_MID, lz)
  const q = yaw.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a))
  const ramp: ShelfBox = { name: 'ramp', x: rx, y: floorY + SHELF.top / 2 - (t / 2) * Math.cos(a), z: rz, hx: SHELF.rampWidth / 2, hy: t / 2, hz: hyp / 2 + 0.06, q }
  return [shelf, ramp]
}
