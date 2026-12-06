/**
 * Farmstead details from Ivan's own farm photos (Google Photos, GPS-checked; copies in
 * ~/Github/farm-refs/<category>/ on his Mac) and the sharp satellite mosaic:
 *
 *  - the power line on wooden poles along the driveway up to the house (driveway-gravel),
 *  - the white crushed-rock pile in the gravel yard the kids dig in (driveway-gravel),
 *  - red hay gear parked by the pole shed (seen behind the tractor in tractor/*),
 *  - silver pipe-panel lots around the big barn and west of it (seen behind the tractor;
 *    the fence lines are traced from the mosaic, ~3 m accuracy; which lot is the horses'
 *    and which the bull's is a guess until Ivan says).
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

// ---------------------------------------------------------------- gravel pile

/** The white crushed-rock pile in the yard by the shop (driveway-gravel/*_16, _17). */
export const GRAVEL_PILE = { at: [-100, -545] as Vec2, radius: 3.1, height: 2.2 }

/** Base height of the gravel pile: the average ground under its rim, so a slope doesn't bury it. */
export function gravelPileBase(hm: Heightmap) {
  const { radius: r, at } = GRAVEL_PILE
  let sum = 0
  for (let k = 0; k < 8; k++) sum += sampleHeight(hm, at[0] + Math.cos(k * Math.PI / 4) * r, at[1] + Math.sin(k * Math.PI / 4) * r)
  return sum / 8 - 0.15
}

// ---------------------------------------------------------------- pole shed and hay gear

/** Dark board pole shed, open to the south, between the drive and the yard lane (aerial; driveway-gravel/*_18). */
export const POLE_SHED = { at: [-141, -544.6] as Vec2, rotation: -0.25, width: 10, depth: 6, height: 3.6 }

export const HAY_GEAR: { kind: 'rake' | 'mower'; at: Vec2; rotation: number }[] = [
  { kind: 'rake', at: [-121.5, -544.5], rotation: Math.PI / 2 },
  { kind: 'mower', at: [-112.6, -545.5], rotation: 0.2 },
]

// ---------------------------------------------------------------- pipe-panel lots

export interface PipeLot {
  id: string
  /** Who lives here (a guess until Ivan confirms). */
  label: string
  points: Vec2[]
}

export const PIPE_LOTS: PipeLot[] = [
  {
    id: 'barn-lot',
    label: 'Horse lot (around the big barn)',
    points: [[-183, -617], [-165, -621], [-145, -599], [-149, -584], [-158, -578], [-166, -582], [-180, -591], [-184, -602]],
  },
  {
    id: 'west-lot',
    label: 'Bull lot (west of the barn)',
    points: [[-202, -622], [-207, -610], [-204, -598], [-198, -590], [-205, -582], [-215, -575], [-232, -582], [-235, -600], [-225, -618]],
  },
]

/** Panel length (post spacing) and how wide an opening a road or track gets. */
export const PANEL = 3.6
const GATE_GAP = 4.2

function segCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2) {
  const den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0])
  if (Math.abs(den) < 1e-9) return null
  const t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / den
  const u = -((a[0] - b[0]) * (a[1] - c[1]) - (a[1] - b[1]) * (a[0] - c[0])) / den
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null
}

export interface PipePanel {
  a: Vec2
  b: Vec2
}

/**
 * Pipe panels for every lot: each side cut into panels of about PANEL metres, leaving an
 * open gate wherever a road or track runs through the fence line. Gates are returned with the
 * hinge post and the direction the gate swings to (lying open along the fence).
 */
export function pipePanels(): { panels: PipePanel[]; gates: { hinge: Vec2; angle: number }[] } {
  const panels: PipePanel[] = []
  const gates: { hinge: Vec2; angle: number }[] = []
  for (const lot of PIPE_LOTS) {
    const pts = [...lot.points, lot.points[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      // Road crossings along this side, as distances from a.
      const cuts: number[] = []
      for (const p of layout.paths) {
        for (let k = 0; k < p.points.length - 1; k++) {
          const t = segCross(a, b, p.points[k], p.points[k + 1])
          if (t !== null) cuts.push(t * len)
        }
      }
      const at = (d: number): Vec2 => [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len]
      // Spans of fence between gaps.
      const spans: [number, number][] = []
      let s = 0
      for (const c of cuts.sort((x, y) => x - y)) {
        const g0 = Math.max(0, c - GATE_GAP / 2), g1 = Math.min(len, c + GATE_GAP / 2)
        if (g0 > s) spans.push([s, g0])
        gates.push({ hinge: at(g0), angle: Math.atan2(a[1] - b[1], a[0] - b[0]) })
        s = g1
      }
      if (s < len) spans.push([s, len])
      for (const [s0, s1] of spans) {
        const n = Math.max(1, Math.round((s1 - s0) / PANEL))
        for (let k = 0; k < n; k++) panels.push({ a: at(s0 + ((s1 - s0) * k) / n), b: at(s0 + ((s1 - s0) * (k + 1)) / n) })
      }
    }
  }
  return { panels, gates }
}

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
