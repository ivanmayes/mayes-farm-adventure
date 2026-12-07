/**
 * Farmstead details from Ivan's own farm photos (Google Photos, GPS-checked; copies in
 * ~/Github/farm-refs/<category>/ on his Mac) and the sharp satellite mosaic:
 *
 *  - the power line on wooden poles along the driveway up to the house (driveway-gravel).
 *
 * Pure data, no three.js scene code, so physics and tests can use it.
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout, type Vec2 } from './layout'

// ---------------------------------------------------------------- power line

/** Pole height above ground, crossarm height, spacing. */
export const POLE = { height: 9.5, radius: 0.14, arm: 2.2, spacing: 42 }

/** Entrance arch over the driveway cattle guard (cows/entrance work): keep poles 10 m clear of it. */
const ENTRANCE_ARCH: Vec2 = [-333, -587]

const DRIVEWAY_FALLBACK: Vec2[] = [[-341, -588], [-257, -577], [-220, -568], [-190, -560], [-160, -550], [-140, -542], [-110, -538]]

/**
 * Poles along the north side of the driveway from the county road, then across the lawn to the
 * house, where the service drop runs to the wall.
 */
export function powerPoles(hm: Heightmap): { x: number; z: number; y: number; angle: number }[] {
  const drive = (layout.paths.find((p) => p.id === 'driveway')?.points ?? DRIVEWAY_FALLBACK).filter((p) => p[0] <= -220)
  const OFFSET = 7
  const pts: Vec2[] = []
  // Walk the drive and drop a pole every `spacing` metres, offset to its north side.
  // Start 18 m in, so the first pole clears the entrance arch over the cattle guard at the road.
  let carry = 18
  for (let i = 0; i < drive.length - 1; i++) {
    const a = drive[i], b = drive[i + 1]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len
    // Left of the direction of travel (west to east) is north (-z): normal (dz, -dx).
    for (let d = carry; d <= len; d += POLE.spacing) pts.push([a[0] + dx * d + dz * OFFSET, a[1] + dz * d - dx * OFFSET])
    carry = (carry - len) % POLE.spacing
    if (carry < 0) carry += POLE.spacing
  }
  // Then round the south side of the small red barn and across the lawn to the house's west wall,
  // staying behind the parked row so nothing stands in a vehicle's way out.
  pts.push([-205, -552], [-198, -530], [-165, -527], [-138.5, -521])
  // None on the county road side of the entrance arch, and none within 10 m of it.
  const kept = pts.filter((p) => p[0] > ENTRANCE_ARCH[0] + 8 && Math.hypot(p[0] - ENTRANCE_ARCH[0], p[1] - ENTRANCE_ARCH[1]) > 10)
  return kept.map((p, i) => {
    const q = kept[Math.min(i + 1, kept.length - 1)], o = kept[Math.max(i - 1, 0)]
    return { x: p[0], z: p[1], y: sampleHeight(hm, p[0], p[1]), angle: Math.atan2(q[1] - o[1], q[0] - o[0]) }
  })
}

// (The gravel pile, the old pole shed and the hay rake and mower in the yard were cleared out at Ivan's ask, 2026-12-07.)

// (The silver pipe-panel lots round the big barn and west of it doubled up on the traced farmstead
// fences and their gates, so they came out at Ivan's ask, 2026-12-07.)

// ---------------------------------------------------------------- farm clutter (aerial)

/**
 * Small things that stand where the hi-res aerial (aerial-hi/mosaic-0.4m.jpg) shows them.
 * `heading` is the long axis as an angle in the x/z plane (atan2(dz, dx)), 0 = east.
 * Left out on purpose: a feeder frame (-141,-545) and a trailer (-171,-559) that sit in the
 * lane ahead of the parked vehicles, and the vehicles the photo caught around the yard.
 */
export type ClutterKind = 'hayRing' | 'stockTank' | 'stockTrailer' | 'wrappedBales'
export const CLUTTER: { kind: ClutterKind; at: Vec2; heading?: number; count?: number; bale?: boolean }[] = [
  // Ring feeders, each with a round bale in it: one in the barn lot, one in the bare west lot.
  { kind: 'hayRing', at: [-165.5, -580.5], bale: true },
  { kind: 'hayRing', at: [-209, -577], bale: true },
  // Round galvanized water tank on the barn lot's east side.
  { kind: 'stockTank', at: [-143, -577] },
  // White gooseneck stock trailer parked on the grass west of the house, nose (gooseneck) to the south-east.
  { kind: 'stockTrailer', at: [-201, -513.5], heading: Math.atan2(1, 1) },
  // Two short rows of white tube-wrapped bales beside it.
  { kind: 'wrappedBales', at: [-206.1, -528.3], heading: Math.atan2(4.5, 1.8), count: 3 },
  { kind: 'wrappedBales', at: [-204.1, -528.7], heading: Math.atan2(4.5, 1.8), count: 3 },
]
export const HAY_RING = { radius: 1.25, height: 1.2 }
export const STOCK_TANK = { radius: 1.2, height: 0.7 }
export const STOCK_TRAILER = { length: 7.5, width: 2.3, height: 2.2 }
export const WRAPPED_BALE = { radius: 0.72, length: 1.45 }
