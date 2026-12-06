/**
 * Roads, lanes and tracks as part of the ground instead of separate strips.
 *
 *   gradeRoads(hm)  levels the loaded heights across each road (cut and fill), so a
 *                   road sits flush with the ground and feet and wheels stay on top.
 *                   The along-road profile is the survey's, lightly smoothed. Like
 *                   pads.ts and water.ts this edits the loaded heights only.
 *   roadField(hm)   a 1 m RGBA texture of distances to the roads, which the terrain
 *                   shader turns into gravel, worn dirt and wheel ruts with ragged
 *                   edges (Terrain.tsx). Junctions blend on their own because each
 *                   texel keeps the nearest road of each kind.
 *
 * Pure data, no three.js.
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout, type Path, type Vec2 } from './layout'

/** Texture cell size in metres. */
export const ROAD_RES = 1
/** How far past a road's edge the ground is blended back to the survey. */
const BLEND = 3.5
/** Signed edge distance range stored in the texture: -EDGE_IN .. EDGE_OUT metres. */
export const EDGE_IN = 4
export const EDGE_OUT = 8
/** Track centre distance range stored in the texture: 0 .. TRACK_MAX metres. */
export const TRACK_MAX = 6

/** Chaikin-rounded corners (ends kept), resampled every `step` metres. */
export function roadLine(points: Vec2[], step = 1): Vec2[] {
  let p = points
  for (let it = 0; it < 3; it++) {
    if (p.length < 3) break
    const q: Vec2[] = [p[0]]
    for (let i = 0; i < p.length - 1; i++) {
      const [a, b] = [p[i], p[i + 1]]
      if (i > 0) q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25])
      if (i < p.length - 2) q.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75])
    }
    q.push(p[p.length - 1])
    p = q
  }
  const out: Vec2[] = [p[0]]
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b] = [p[i], p[i + 1]]
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  return out
}

/** Bigger roads first, so a lane that joins one takes its graded height at the junction. */
const ORDER: Record<Path['kind'], number> = { paved: 0, gravel: 1, dirt: 2, track: 3 }
const sortedPaths = () => [...layout.paths].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || b.width - a.width)

/**
 * Visit every grid point within `reach` of a polyline with its distance, the index of the
 * nearest segment and the position along it (0..1). Each point is visited once, with the nearest.
 */
function nearestOnLine(
  pts: Vec2[], reach: number,
  x0: number, z0: number, cell: number, cols: number, rows: number,
  visit: (idx: number, d: number, seg: number, t: number) => void,
) {
  const best = new Map<number, [number, number, number]>()
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    const dx = b[0] - a[0], dz = b[1] - a[1]
    const len2 = dx * dx + dz * dz || 1
    const c0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach - x0) / cell))
    const c1 = Math.min(cols - 1, Math.ceil((Math.max(a[0], b[0]) + reach - x0) / cell))
    const r0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach - z0) / cell))
    const r1 = Math.min(rows - 1, Math.ceil((Math.max(a[1], b[1]) + reach - z0) / cell))
    for (let r = r0; r <= r1; r++) {
      const z = z0 + r * cell
      for (let c = c0; c <= c1; c++) {
        const x = x0 + c * cell
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len2))
        const d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)
        if (d > reach) continue
        const idx = r * cols + c
        const cur = best.get(idx)
        if (!cur || d < cur[0]) best.set(idx, [d, i, t])
      }
    }
  }
  for (const [idx, [d, seg, t]] of best) visit(idx, d, seg, t)
}

/** Level the ground across every road. Call once after the pond bowls and building pads. */
export function gradeRoads(hm: Heightmap) {
  const { width: W, depth: D, sizeX, sizeZ } = hm.meta
  const cell = sizeX / (W - 1)
  for (const path of sortedPaths()) {
    const pts = roadLine(path.points)
    // Along-road profile: the current ground at the centre, smoothed over a few metres.
    const raw = pts.map(([x, z]) => sampleHeight(hm, x, z))
    const prof = raw.map((_, i) => {
      let s = 0, n = 0
      for (let k = -3; k <= 3; k++) {
        const j = i + k
        if (j < 0 || j >= raw.length) continue
        s += raw[j]; n++
      }
      return s / n
    })
    const half = path.width / 2 + 0.6
    const edits: [number, number][] = []
    nearestOnLine(pts, half + BLEND, -sizeX / 2, -sizeZ / 2, cell, W, D, (idx, d, seg, t) => {
      const target = prof[seg] + (prof[seg + 1] - prof[seg]) * t
      const u = (d - half) / BLEND
      const w = u <= 0 ? 1 : 1 - u * u * (3 - 2 * u)
      edits.push([idx, hm.heights[idx] + (target - hm.heights[idx]) * w])
    })
    for (const [idx, h] of edits) hm.heights[idx] = h
  }
}

export interface RoadField {
  /** World position of texel (0, 0)'s centre, and the covered size in metres. */
  x0: number
  z0: number
  width: number
  depth: number
  /**
   * RGBA bytes (row = z). R: signed distance to the edge of the nearest gravel or paved
   * road, G: the same for dirt lanes (both -EDGE_IN..EDGE_OUT m), B: distance to the
   * centre of the nearest track (0..TRACK_MAX m). 255 = far from any.
   */
  data: Uint8Array
}

let cache: { hm: Heightmap; field: RoadField } | null = null

export function roadField(hm: Heightmap): RoadField {
  if (cache?.hm === hm) return cache.field
  const halfX = hm.meta.sizeX / 2, halfZ = hm.meta.sizeZ / 2
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const p of layout.paths) for (const [x, z] of p.points) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z)
  }
  const pad = EDGE_OUT + 8
  minX = Math.max(-halfX, Math.floor(minX - pad)); maxX = Math.min(halfX, Math.ceil(maxX + pad))
  minZ = Math.max(-halfZ, Math.floor(minZ - pad)); maxZ = Math.min(halfZ, Math.ceil(maxZ + pad))
  const cols = Math.round((maxX - minX) / ROAD_RES) + 1, rows = Math.round((maxZ - minZ) / ROAD_RES) + 1
  const data = new Uint8Array(cols * rows * 4).fill(255)
  for (const path of layout.paths) {
    const pts = roadLine(path.points)
    if (path.kind === 'track') {
      nearestOnLine(pts, TRACK_MAX, minX, minZ, ROAD_RES, cols, rows, (idx, d) => {
        data[idx * 4 + 2] = Math.min(data[idx * 4 + 2], Math.round((d / TRACK_MAX) * 255))
      })
    } else {
      const ch = path.kind === 'dirt' ? 1 : 0
      const half = path.width / 2
      nearestOnLine(pts, half + EDGE_OUT, minX, minZ, ROAD_RES, cols, rows, (idx, d) => {
        const sd = Math.max(-EDGE_IN, Math.min(EDGE_OUT, d - half))
        data[idx * 4 + ch] = Math.min(data[idx * 4 + ch], Math.round(((sd + EDGE_IN) / (EDGE_IN + EDGE_OUT)) * 255))
      })
    }
  }
  const field = { x0: minX, z0: minZ, width: cols, depth: rows, data }
  cache = { hm, field }
  return field
}
