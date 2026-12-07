/**
 * Egg Raid on this farm's ground: where the coop's nest boxes and the yard nests
 * sit in the world, from the heightmap. Used by the game, the scene, the colliders and Node checks.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { coopBaseY, nestBoxesWorld } from '../../world/chickens/coop'
import { GROUND_NESTS, type EggSpots } from './rules'

/** An egg sits this far above the nest centre the coop gives (on the straw). */
export const STRAW = 0

let cache: { hm: Heightmap; spots: EggSpots } | null = null

export function eggSpots(hm: Heightmap): EggSpots {
  if (cache?.hm === hm) return cache.spots
  const floorY = coopBaseY(hm)
  const boxes = nestBoxesWorld(hm).map(([x, y, z]) => ({ x, y: y + STRAW, z }))
  const ground = GROUND_NESTS.map((n) => ({ x: n.x, y: sampleHeight(hm, n.x, n.z) + 0.03, z: n.z }))
  const spots = { boxes, ground, floorY }
  cache = { hm, spots }
  return spots
}
