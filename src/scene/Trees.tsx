import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, sampleTreeCover, slopeDegrees } from '../terrain/heightmap'
import { CREEK_TREE_FLOW, layout, type Vec2 } from '../world/layout'
import { distToPolyline, distToSegment, mulberry32, pointInPolygon } from '../world/geometry'
import { BLUFF_START } from './Terrain'

export interface TreeSpot {
  x: number
  z: number
  y: number
  scale: number
  conifer: boolean
  tint: number
}

/** Grid spacing for forest scatter, meters. */
const SPACING = 6
/** Minimum distance between tree centres, meters: trunks are up to ~1 m in radius. */
const MIN_GAP = 4

/**
 * Where every tree goes. With the aerial photo, trees follow the real canopy
 * (trees.bin). Without it, everything outside the property is forest and the
 * farm gets trees along creeks and hedgerows. Deterministic between loads.
 */
function scatterTrees(hm: Heightmap): TreeSpot[] {
  const rand = mulberry32(2024)
  const spots: TreeSpot[] = []
  const { sizeX, sizeZ } = hm.meta
  const creekSegs: [Vec2, Vec2][] = []
  for (const c of layout.creeks) {
    for (let i = 0; i < c.points.length - 1; i++) if (c.flow[i] >= CREEK_TREE_FLOW) creekSegs.push([c.points[i], c.points[i + 1]])
  }
  const nearCreek = (p: Vec2, d: number) =>
    creekSegs.some(([a, b]) => {
      if (Math.min(a[0], b[0]) - d > p[0] || Math.max(a[0], b[0]) + d < p[0]) return false
      if (Math.min(a[1], b[1]) - d > p[1] || Math.max(a[1], b[1]) + d < p[1]) return false
      return distToSegment(p, a, b).dist < d
    })

  const blocked = (p: Vec2) => {
    if (layout.paths.some((path) => distToPolyline(p, path.points) < path.width / 2 + 2.5)) return true
    if (layout.ponds.some((pd) => Math.hypot((p[0] - pd.center[0]) / pd.radius[0], (p[1] - pd.center[1]) / pd.radius[1]) < 1.3)) return true
    if (layout.buildings.some((b) => Math.hypot(p[0] - b.position[0], p[1] - b.position[1]) < 22)) return true
    if (nearCreek(p, 5)) return true // keep the channel itself open
    return false
  }
  // Keep trunks at least MIN_GAP apart (centre to centre), so there is always room to walk between them.
  const taken = new Map<string, Vec2[]>()
  const cellKey = (cx: number, cz: number) => `${cx},${cz}`
  const crowded = (x: number, z: number) => {
    const cx = Math.floor(x / MIN_GAP), cz = Math.floor(z / MIN_GAP)
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      for (const [tx, tz] of taken.get(cellKey(cx + dx, cz + dz)) ?? []) if (Math.hypot(tx - x, tz - z) < MIN_GAP) return true
    }
    return false
  }
  const add = (x: number, z: number, conifer: boolean, scale: number) => {
    const tint = rand()
    if (crowded(x, z)) return
    const k = cellKey(Math.floor(x / MIN_GAP), Math.floor(z / MIN_GAP))
    taken.set(k, [...(taken.get(k) ?? []), [x, z]])
    spots.push({ x, z, y: sampleHeight(hm, x, z), scale, conifer, tint })
  }

  for (let gz = -sizeZ / 2; gz < sizeZ / 2; gz += SPACING) {
    for (let gx = -sizeX / 2; gx < sizeX / 2; gx += SPACING) {
      const p: Vec2 = [gx + (rand() - 0.5) * SPACING * 0.9, gz + (rand() - 0.5) * SPACING * 0.9]
      let cover = sampleTreeCover(hm, p[0], p[1])
      if (cover === undefined) {
        const inside = pointInPolygon(p, layout.boundary)
        // Inside the farm: creek-side woods, plus clumps of shade trees in the pastures.
        const clump = Math.max(0, Math.sin(p[0] * 0.031 + Math.sin(p[1] * 0.017) * 3) * Math.sin(p[1] * 0.027 + Math.cos(p[0] * 0.013) * 2))
        cover = inside ? (nearCreek(p, 22) ? 0.55 : 0.012 + (clump > 0.8 ? 0.5 : 0)) : 0.92
      } else {
        cover = Math.min(1, Math.max(0, (cover - 0.25) / 0.5))
      }
      // Bluff faces stay bare so the rock lines read from the valley.
      const slope = slopeDegrees(hm, p[0], p[1])
      if (slope > BLUFF_START - 5) continue
      if (slope > BLUFF_START - 10) cover *= 0.3
      if (rand() > cover || blocked(p)) continue
      // Ozark hardwoods (oak/hickory) with scattered cedars.
      add(p[0], p[1], rand() < 0.12, 0.75 + rand() * 0.55)
    }
  }

  for (const line of layout.treeLines) {
    for (let i = 0; i < line.points.length - 1; i++) {
      const [a, b] = [line.points[i], line.points[i + 1]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      for (let d = 0; d < len; d += line.spacing) {
        const t = d / len
        const x = a[0] + (b[0] - a[0]) * t + (rand() - 0.5) * 3
        const z = a[1] + (b[1] - a[1]) * t + (rand() - 0.5) * 3
        if (!blocked([x, z])) add(x, z, rand() < 0.2, 0.85 + rand() * 0.4)
      }
    }
  }
  return spots
}

const spotCache = new WeakMap<Heightmap, TreeSpot[]>()

/** Every tree position on the map (cached per heightmap). Rendered by Forest.tsx; also used for colliders. */
export function treeSpots(hm: Heightmap): TreeSpot[] {
  let spots = spotCache.get(hm)
  if (!spots) spotCache.set(hm, (spots = scatterTrees(hm)))
  return spots
}
