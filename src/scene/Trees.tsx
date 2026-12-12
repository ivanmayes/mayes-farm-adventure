import type { Heightmap } from '../terrain/heightmap'
import { cedarChance } from '../world/treeKinds'
import { sampleHeight, sampleTreeCover, slopeDegrees } from '../terrain/heightmap'
import { CREEK_TREE_FLOW, layout, type Vec2 } from '../world/layout'
import { distToPolyline, distToSegment, mulberry32, pointInPolygon, smoothstep } from '../world/geometry'
import { BLUFF_START } from './Terrain'
import { PARKED } from '../vehicles/specs'
import { inFlightCorridor } from '../games/drone/courses'
import { BIG_AIR_LANE } from '../games/race/courses'
import { LONE_TREES } from '../world/loneTrees'

export interface TreeSpot {
  x: number
  z: number
  y: number
  scale: number
  conifer: boolean
  tint: number
  /** Along a creek inside the farm: some of these become white-barked sycamores. */
  creek?: boolean
  /** Not drawn for now (in the climbing wall while the bluff is raised, world/bluffStretch.ts). */
  hidden?: boolean
}

/** Grid spacing for forest scatter, meters. */
const SPACING = 6
/** Minimum distance between tree centres, meters: trunks are up to ~1 m in radius. */
const MIN_GAP = 4

const GLADE_CELL = 10
const gladeCache = new WeakMap<Heightmap, Float32Array>()

/**
 * Cedar glades: open, rocky patches of grass and red cedar on the dry,
 * south- and west-facing shoulders of ridges. Returns 0..1 per 10 m cell
 * (cached per heightmap; computed from the survey terrain).
 */
export function gladeAt(hm: Heightmap, x: number, z: number): number {
  const { sizeX, sizeZ } = hm.meta
  const w = Math.ceil(sizeX / GLADE_CELL), d = Math.ceil(sizeZ / GLADE_CELL)
  let grid = gladeCache.get(hm)
  if (!grid) {
    grid = new Float32Array(w * d)
    for (let r = 0; r < d; r++) {
      for (let c = 0; c < w; c++) {
        const px = (c + 0.5) * GLADE_CELL - sizeX / 2, pz = (r + 0.5) * GLADE_CELL - sizeZ / 2
        const h = sampleHeight(hm, px, pz)
        // Convex: higher than the ground 60 m around it (a ridge shoulder or knob).
        let ring = 0
        for (let a = 0; a < 8; a++) ring += sampleHeight(hm, px + Math.cos(a * 0.785) * 60, pz + Math.sin(a * 0.785) * 60)
        const convex = h - ring / 8
        // Aspect: ground falling away to the south (+z) or west (-x) gets the afternoon sun.
        const south = (sampleHeight(hm, px, pz - 12) - sampleHeight(hm, px, pz + 12)) / 24
        const west = (sampleHeight(hm, px + 12, pz) - sampleHeight(hm, px - 12, pz)) / 24
        const sunny = Math.max(0, south * 0.8 + west * 0.6)
        const slope = slopeDegrees(hm, px, pz, 6)
        // Patchy, so glades read as openings rather than a uniform thinning.
        const patch = Math.sin(px * 0.021 + Math.cos(pz * 0.013) * 2.3) * Math.sin(pz * 0.019 + Math.sin(px * 0.011) * 1.7)
        const v = smoothstep(4, 10, convex) * smoothstep(0.06, 0.2, sunny) * smoothstep(6, 12, slope) * (1 - smoothstep(26, 30, slope)) * smoothstep(-0.1, 0.35, patch)
        grid[r * w + c] = pointInPolygon([px, pz], layout.boundary) ? v * 0.5 : v
      }
    }
    gladeCache.set(hm, grid)
  }
  const c = Math.floor((x + sizeX / 2) / GLADE_CELL), r = Math.floor((z + sizeZ / 2) / GLADE_CELL)
  return c >= 0 && r >= 0 && c < w && r < d ? grid[r * w + c] : 0
}

/**
 * Where every tree goes. With the aerial photo, trees follow the real canopy
 * (trees.bin). Without it, everything outside the property is forest and the
 * farm gets trees along creeks and hedgerows. Deterministic between loads.
 */
/** Metres kept clear of trees ahead of each parked vehicle. */
const PARK_RUN = 50

/** Spots no trunk may stand within r metres of (other threads' props that tree crowns would grow through). */
const KEEP_CLEAR: { at: Vec2; r: number }[] = [
  { at: [-333, -587], r: 7 }, // the entrance arch over the driveway (cows/entrance thread)
]

/** Trees that must stay put whatever the cover map says: [x, z, scale] broadleaf. */
const PINNED_TREES: [number, number, number][] = [
  [-101.0, -517.3, 0.98], // the tree swing hangs from it (places.ts 'swing')
]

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

  const blocked = (p: Vec2, buildingGap = 22) => {
    if (layout.paths.some((path) => distToPolyline(p, path.points) < path.width / 2 + 2.5)) return true
    if (layout.ponds.some((pd) => Math.hypot((p[0] - pd.center[0]) / pd.radius[0], (p[1] - pd.center[1]) / pd.radius[1]) < 1.3)) return true
    if (layout.buildings.some((b) => Math.hypot(p[0] - b.position[0], p[1] - b.position[1]) < buildingGap)) return true
    if (nearCreek(p, 5)) return true // keep the channel itself open
    if (KEEP_CLEAR.some((k) => Math.hypot(p[0] - k.at[0], p[1] - k.at[1]) < k.r)) return true
    // A clear run out of each vehicle's parking spot (heading 0 = north, -z).
    for (const v of PARKED) {
      const fx = -Math.sin(v.heading), fz = -Math.cos(v.heading)
      const dx = p[0] - v.x, dz = p[1] - v.z
      const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx)
      if (along > -4 && along < PARK_RUN && side < 3.5) return true
    }
    // A trunk-free lane along the low legs of the drone courses (the crowns still close over it).
    if (inFlightCorridor(hm, p[0], p[1])) return true
    // Big Air's run-in and landing.
    if (distToPolyline(p, BIG_AIR_LANE.points) < BIG_AIR_LANE.half) return true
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
  const add = (x: number, z: number, conifer: boolean, scale: number, tint: number, creek = false) => {
    if (crowded(x, z)) return
    const k = cellKey(Math.floor(x / MIN_GAP), Math.floor(z / MIN_GAP))
    taken.set(k, [...(taken.get(k) ?? []), [x, z]])
    spots.push({ x, z, y: sampleHeight(hm, x, z), scale, conifer, tint, ...(creek ? { creek } : {}) })
  }

  for (const [x, z, scale] of PINNED_TREES) add(x, z, false, scale, 0.5)
  // Lone yard and pasture trees seen in the sharp aerial: the 6 m grid below would often miss a single crown.
  if (hm.treeCover) {
    for (const [x, z, scale] of LONE_TREES) {
      const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1
      if (slopeDegrees(hm, x, z) > BLUFF_START - 5 || blocked([x, z], 12)) continue
      add(x, z, h < (cedarChance(hm.cedar, x, z) ?? 0.15), scale, h, pointInPolygon([x, z], layout.boundary) && nearCreek([x, z], 22))
    }
  }

  for (let gz = -sizeZ / 2; gz < sizeZ / 2; gz += SPACING) {
    for (let gx = -sizeX / 2; gx < sizeX / 2; gx += SPACING) {
      // Every cell draws the same six numbers whether or not it gets a tree, so moving a
      // road or building only changes the trees right there, not the whole forest.
      const [jx, jz, roll, kind, size, tint] = [rand(), rand(), rand(), rand(), rand(), rand()]
      const p: Vec2 = [gx + (jx - 0.5) * SPACING * 0.9, gz + (jz - 0.5) * SPACING * 0.9]
      let cover = sampleTreeCover(hm, p[0], p[1])
      const fromPhoto = cover !== undefined
      const creek = pointInPolygon(p, layout.boundary) && nearCreek(p, 22)
      if (cover === undefined) {
        const inside = pointInPolygon(p, layout.boundary)
        // Inside the farm: creek-side woods, plus clumps of shade trees in the pastures.
        const clump = Math.max(0, Math.sin(p[0] * 0.031 + Math.sin(p[1] * 0.017) * 3) * Math.sin(p[1] * 0.027 + Math.cos(p[0] * 0.013) * 2))
        cover = inside ? (creek ? 0.55 : 0.012 + (clump > 0.8 ? 0.5 : 0)) : 0.92
      } else {
        cover = Math.min(1, Math.max(0, (cover - 0.25) / 0.5))
      }
      // Bluff faces stay bare so the rock lines read from the valley.
      const slope = slopeDegrees(hm, p[0], p[1])
      if (slope > BLUFF_START - 5) continue
      if (slope > BLUFF_START - 10) cover *= 0.3
      // Cedar glades: mostly cedar, and thinned out (unless the aerial photo already shows where the trees are).
      const glade = gladeAt(hm, p[0], p[1])
      if (!fromPhoto) cover *= 1 - glade * 0.7
      if (roll > cover || blocked(p)) continue
      // Ozark hardwoods (oak/hickory) with scattered cedars; glades are mostly cedar.
      // Where the leaf-off aerial shows them (cedar.bin), the real cedars.
      add(p[0], p[1], kind < (cedarChance(hm.cedar, p[0], p[1]) ?? 0.12 + glade * 0.75), (0.75 + size * 0.55) * (1 - glade * 0.25), tint, creek)
    }
  }

  for (const line of layout.treeLines) {
    for (let i = 0; i < line.points.length - 1; i++) {
      const [a, b] = [line.points[i], line.points[i + 1]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      for (let d = 0; d < len; d += line.spacing) {
        const t = d / len
        const [jx, jz, kind, size, tint] = [rand(), rand(), rand(), rand(), rand()]
        const x = a[0] + (b[0] - a[0]) * t + (jx - 0.5) * 3
        const z = a[1] + (b[1] - a[1]) * t + (jz - 0.5) * 3
        if (!blocked([x, z])) add(x, z, kind < 0.2, 0.85 + size * 0.4, tint)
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
