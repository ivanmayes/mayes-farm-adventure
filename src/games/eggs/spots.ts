/**
 * Egg Raid on this farm's ground: where the nest boxes and nests sit in the
 * world, from the heightmap. Used by the game, the scene, the colliders and Node checks.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { layout } from '../../world/layout'
import { footprint, groundUnder } from '../../scene/Buildings'
import { GROUND_NESTS, SHELF, SHELF_MID, boxZ, coopToWorld, type EggSpots } from './rules'

/** The straw in a nest box sits this far above the shelf boards. */
export const STRAW = 0.035

let cache: { hm: Heightmap; spots: EggSpots } | null = null

export function eggSpots(hm: Heightmap): EggSpots {
  if (cache?.hm === hm) return cache.spots
  const shed = layout.buildings.find((b) => b.id === 'shed')!
  const floorY = groundUnder(hm, shed, footprint[shed.kind])
  const boxes = Array.from({ length: SHELF.boxes }, (_, i) => {
    const [x, z] = coopToWorld(SHELF_MID + 0.04, boxZ(i))
    return { x, y: floorY + SHELF.top + STRAW, z }
  })
  const ground = GROUND_NESTS.map((n) => ({ x: n.x, y: sampleHeight(hm, n.x, n.z) + 0.03, z: n.z }))
  const spots = { boxes, ground, floorY }
  cache = { hm, spots }
  return spots
}
