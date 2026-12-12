/**
 * The hay bales Egg Raid lays against the coop's nest boxes, as boxes in the world:
 * the colliders the snake climbs to reach the eggs, and the bales the scene draws.
 * No React, so Node checks share it.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { BALES, BALE_TOP_X, COOP, NEST_TOP_GAP, coopToWorld } from './rules'
import { eggSpots } from './spots'

export interface BaleBox { x: number; y: number; z: number; hx: number; hy: number; hz: number; q: THREE.Quaternion; name: 'bales'; top: number }

/** How far the boxes reach down into the ground, so a slope never leaves a gap under them. */
const SINK = 0.25

/**
 * The bale row against the nest boxes: one bale high on the ground there, but never higher
 * than just under the nest boxes' lip (so a snake on top looks straight into the straw).
 */
export function eggBales(hm: Heightmap): BaleBox[] {
  const { floorY, boxes } = eggSpots(hm)
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), COOP.rot)
  const [x, z] = coopToWorld(BALE_TOP_X, BALES.z)
  // The lowest ground under the bale's corners.
  let low = Infinity
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const [cx, cz] = coopToWorld(BALE_TOP_X + (dx * BALES.w) / 2, BALES.z + (dz * BALES.l) / 2)
    low = Math.min(low, sampleHeight(hm, cx, cz))
  }
  const lip = Math.min(...boxes.map((b) => b.y)) - NEST_TOP_GAP
  const top = Math.min(sampleHeight(hm, x, z) + BALES.h, lip)
  const bottom = Math.min(low, floorY) - SINK
  return [{ name: 'bales', x, y: (top + bottom) / 2, z, hx: BALES.w / 2, hy: (top - bottom) / 2, hz: BALES.l / 2, q, top }]
}

/** The colliders Egg Raid adds (physics/colliders.ts). */
export function eggColliderBoxes(hm: Heightmap): BaleBox[] {
  return eggBales(hm)
}
