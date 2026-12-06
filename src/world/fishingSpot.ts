/**
 * The fishing spot on the house pond's west bank (the deepest pond on the farm's
 * own land): a plank dock out over the water, the rod rack, the mode sign and
 * the derby's start ring. Coordinates in game metres (x east, z south).
 *
 * The big pond would be the natural derby pond, but its west bank is the rock
 * skipping game's (rocks branch), so the scored spot lives here. Free fishing
 * works at every pond.
 */
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { getWater } from './water'

export const FISHING_POND = 'house-pond'

/** The deck: a plank walk from the bank out over the water, facing east. */
export const DOCK = { x0: -312.5, x1: -301, z: -627, width: 2.4, thickness: 0.12 }
/**
 * A rod rack and a mode sign on the bank of every pond, so you can fish anywhere
 * without fetching the rod from the house pond. The house pond's pair is the
 * dock's. Spots were picked by tools (dry, gentle slope, clear of trees and
 * fences, about 2.5 m from the water); the big pond's is on the south-east bank,
 * away from the rock games on the west bank.
 */
export interface PondSpot { pond: string; name: string; rack: { x: number; z: number }; sign: { x: number; z: number }; facing: number }
const BANKS: [pond: string, name: string, x: number, z: number, cx: number, cz: number][] = [
  ['yard-pond', 'Yard pond', -131.2, -590.6, -124, -582],
  ['middle-pond', 'Middle pond', 19.1, 445.5, 8, 436],
  ['east-pond', 'East pond', 398.2, 152.5, 397, 164],
  ['big-pond', 'Big pond', 384.9, 515.3, 369, 505],
  ['west-pond', 'West pond', -165.2, 637.8, -157, 645],
  ['woods-pond', 'Woods pond', 393.1, 646.6, 394, 660],
  ['south-pond', "Neighbour's pond", -420.7, 949.4, -395, 933],
]
export const POND_SPOTS: PondSpot[] = [
  { pond: 'house-pond', name: 'House pond', rack: { x: -313.5, z: -630.5 }, sign: { x: -313.5, z: -623.5 }, facing: Math.PI / 2 },
  ...BANKS.map(([pond, name, x, z, cx, cz]) => {
    const dx = cx - x, dz = cz - z, d = Math.hypot(dx, dz)
    // The sign stands 2.5 m to the side of the rack along the bank.
    return { pond, name, rack: { x, z }, sign: { x: x - (dz / d) * 2.5, z: z + (dx / d) * 2.5 }, facing: Math.atan2(dx, dz) }
  }),
]

/** The house pond's rack (E / pad Y takes and puts back the rod) and mode sign (Helper / Normal / Pro). */
export const ROD_RACK = POND_SPOTS[0].rack
export const MODE_SIGN = POND_SPOTS[0].sign

/** The derby's start ring, at the land end of the dock. */
export const DERBY_START = { x: -315, z: -627, radius: 1.6 }

/** Deck top height: a little above the water, and level with the bank where it starts. */
export function dockTop(hm: Heightmap): number {
  const pond = getWater().ponds.find((p) => p.id === FISHING_POND)
  const level = pond?.level ?? sampleHeight(hm, DOCK.x1, DOCK.z)
  return Math.max(level + 0.2, sampleHeight(hm, DOCK.x0, DOCK.z) + 0.04)
}

/** The deck as a fixed box collider so you can walk out on it (the scene and the headless check both add it). */
export function addDockCollider(R: typeof RAPIER, world: RAPIER.World, hm: Heightmap): RAPIER.Collider {
  const top = dockTop(hm)
  const hx = (DOCK.x1 - DOCK.x0) / 2, hy = DOCK.thickness / 2, hz = DOCK.width / 2
  return world.createCollider(
    R.ColliderDesc.cuboid(hx, hy, hz).setTranslation((DOCK.x0 + DOCK.x1) / 2, top - hy, DOCK.z),
  )
}
