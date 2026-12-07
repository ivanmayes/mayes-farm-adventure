/**
 * The chicken coop by the house: where it stands, its shape, and the patch of yard the flock
 * keeps to. Pure data, no three.js, so physics, the flock sim, Egg Raid and tests share it.
 *
 * Placed at Ivan's "Chicken Coop" pin in Google Earth (36.07600 N, 93.647653 W, 2026-12-06),
 * across the gravel from the house, north of the yard fence and east of the small red barn.
 *
 * Local frame: x across the front, z out of the front (the pop door side), y up from the
 * ground at the coop's centre. world = position + (x cos r + z sin r, -x sin r + z cos r),
 * the same as a three.js group with rotation.y = r.
 */
import type { Vec2 } from '../layout'
import { pointInPolygon } from '../geometry'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'

export const COOP = {
  position: [-168.2, -535.2] as Vec2,
  /** Front (pop door, ramp) faces a little east of south, toward the house yard. */
  rotation: 0.3,
  /** Hen house body, metres: width (x), depth (z). */
  size: [2.4, 1.8] as Vec2,
  /** Floor of the hen house above the ground; it stands on four posts. */
  floor: 0.6,
  /** Wall height above the floor, at the eaves. */
  wall: 1.25,
  /** Roof top above the floor: a single slope, high over the front wall, down to `wall` at the back. */
  ridge: 1.85,
  /** Pop door in the front wall: centre x and width, from floor level. */
  popDoor: { x: 0.55, width: 0.36, height: 0.44 },
  /** Ramp from the pop door down to the ground in front, local z of its foot. */
  rampFoot: 1.75,
}

/** Nest boxes: a row of three on the east (+x) wall, lid hinged at the wall. */
/** The roofed wire run on the west (-x) side, ground level: length along x, height (Ivan's photo). */
export const RUN = { length: 3.6, height: 1.95 }

export const NEST_ROW = { x: COOP.size[0] / 2, depth: 0.5, length: 1.26, height: 0.45, floor: COOP.floor + 0.22 }
/** Centre of each nest (the straw hollow an egg sits in), local frame. */
export const NEST_BOXES: [number, number, number][] = [-0.42, 0, 0.42].map((z) => [NEST_ROW.x + NEST_ROW.depth / 2, NEST_ROW.floor + 0.06, z])

export function coopToWorld(x: number, z: number, at = COOP): Vec2 {
  const c = Math.cos(at.rotation), s = Math.sin(at.rotation)
  return [at.position[0] + x * c + z * s, at.position[1] - x * s + z * c]
}

export function worldToCoop(wx: number, wz: number, at = COOP): Vec2 {
  const c = Math.cos(at.rotation), s = Math.sin(at.rotation)
  const dx = wx - at.position[0], dz = wz - at.position[1]
  return [dx * c - dz * s, dx * s + dz * c]
}

/** Ground height the coop stands on (its centre); posts run down to the ground at each corner. */
export function coopBaseY(hm: Heightmap) {
  return sampleHeight(hm, COOP.position[0], COOP.position[1])
}

/** Nest centres in world space, y included. */
export function nestBoxesWorld(hm: Heightmap): [number, number, number][] {
  const y0 = coopBaseY(hm)
  return NEST_BOXES.map(([x, y, z]) => { const [wx, wz] = coopToWorld(x, z); return [wx, y0 + y, wz] })
}

/** Collision boxes in the local frame, [cx, cy, cz, hx, hy, hz]: the hen house, its roof, the nest row, the run. */
export const COOP_BOXES: [number, number, number, number, number, number][] = [
  [0, COOP.floor + COOP.wall / 2, 0, COOP.size[0] / 2, COOP.wall / 2, COOP.size[1] / 2],
  [0, COOP.floor + (COOP.wall + COOP.ridge) / 2, 0, COOP.size[0] / 2 + 0.15, (COOP.ridge - COOP.wall) / 2, COOP.size[1] / 2],
  [NEST_ROW.x + NEST_ROW.depth / 2, NEST_ROW.floor + NEST_ROW.height / 2, 0, NEST_ROW.depth / 2, NEST_ROW.height / 2, NEST_ROW.length / 2],
  [-COOP.size[0] / 2 - RUN.length / 2, RUN.height / 2, 0, RUN.length / 2, RUN.height / 2, COOP.size[1] / 2],
]

/**
 * The patch of yard the hens range over in the daytime: from the yard fence north to the
 * drive, between the west pole shed and the gravel yard. Traced on Ivan's screenshot.
 */
export const RANGE: Vec2[] = [
  [-183.5, -531.2], [-162.5, -531.6], [-155.5, -536], [-151.5, -541.5], [-152, -547.5],
  [-160, -552], [-172, -554.5], [-182, -553], [-186, -546], [-185.5, -537],
]

export const inRange = (x: number, z: number) => pointInPolygon([x, z], RANGE)

/** Inside the hen house footprint (with a margin): hens walk round it, not through it. */
export function insideCoop(x: number, z: number, margin = 0.25) {
  const [lx, lz] = worldToCoop(x, z)
  const hx = COOP.size[0] / 2 + margin + (lx > 0 ? NEST_ROW.depth : RUN.length), hz = COOP.size[1] / 2 + margin
  return Math.abs(lx) < hx && Math.abs(lz) < hz
}

/** Where the hens line up to go in at dusk (foot of the ramp) and come out at dawn. */
export const RAMP_FOOT = () => coopToWorld(COOP.popDoor.x, COOP.rampFoot + 0.25)
