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
/** Where you take and put back the rod (E / pad Y). */
export const ROD_RACK = { x: -313.5, z: -630.5 }
/** Helper / Normal / Pro (E / pad Y changes it). */
export const MODE_SIGN = { x: -313.5, z: -623.5 }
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
