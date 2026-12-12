/**
 * Egg Raid on this farm's ground: where the coop's nest boxes and the yard nests (each egg of a clutch)
 * sit in the world, from the heightmap. Used by the game, the scene, the colliders and Node checks.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { coopBaseY, nestBoxesWorld } from '../../world/chickens/coop'
import { GROUND_NESTS, clutchOffsets, type EggSpots } from './rules'

/** An egg sits this far above the nest centre the coop gives (on the straw). */
export const STRAW = 0

let cache: { hm: Heightmap; spots: EggSpots } | null = null

export function eggSpots(hm: Heightmap): EggSpots {
  if (cache?.hm === hm) return cache.spots
  const floorY = coopBaseY(hm)
  const boxes = nestBoxesWorld(hm).map(([x, y, z]) => ({ x, y: y + STRAW, z }))
  const nests = GROUND_NESTS.map((n) => ({ x: n.x, y: sampleHeight(hm, n.x, n.z) + 0.03, z: n.z }))
  const ground: EggSpots['ground'] = [], groundNest: number[] = []
  GROUND_NESTS.forEach((n, i) => {
    for (const [dx, dz] of clutchOffsets(n.clutch ?? 1)) {
      ground.push({ x: n.x + dx, y: sampleHeight(hm, n.x + dx, n.z + dz) + 0.03, z: n.z + dz })
      groundNest.push(i)
    }
  })
  const spots = { boxes, ground, groundNest, nests, floorY }
  cache = { hm, spots }
  return spots
}
