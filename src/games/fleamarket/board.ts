/**
 * Where the puzzle lies in the world: on the workshop floor, in the workshop's own frame
 * (layout building 'shop', size from WORKSHOP). Squares are 1.3 m. Column 0 is next to the
 * roll-up door (local +z) and columns run away from it; rows run across the door, centred on it.
 */
import { layout } from '../../world/layout'
import { WORKSHOP } from '../../world/bigBuildings'

export const CELL = 1.3
const shop = layout.buildings.find((b) => b.id === 'shop')!
export const SHOP = { x: shop.position[0], z: shop.position[1], rot: shop.rotation }
/** Local z of the board's door edge: just inside the door end wall. */
const V0 = WORKSHOP.length / 2 - 0.35

/** The start ring, on the gravel outside the roll-up door. */
export const RING = { x: -84.6, z: -535.9, radius: 1.6 }

/** Local (u = across, v = toward the door) of a square's centre; x, y may be fractional. */
export function cellLocal(H: number, x: number, y: number) {
  return { u: (y + 0.5 - H / 2) * CELL, v: V0 - (x + 0.5) * CELL }
}

/** World x, z of a workshop-local point (same turn as the building's group). */
export function localToWorld(u: number, v: number) {
  const c = Math.cos(SHOP.rot), s = Math.sin(SHOP.rot)
  return { x: SHOP.x + u * c + v * s, z: SHOP.z - u * s + v * c }
}

export function cellWorld(H: number, x: number, y: number) {
  const l = cellLocal(H, x, y)
  return localToWorld(l.u, l.v)
}
