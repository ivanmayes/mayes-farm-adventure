/**
 * Water surfaces (ponds and creeks) shared by the renderer and the character.
 *
 * prepareWater() runs once right after the heightmap loads:
 *  1. works out each water surface from the untouched elevation data,
 *  2. carves a bowl under every pond so it is deep enough to swim in
 *     (the DEM only sees the flat pond surface, not the bottom).
 * Nothing is written to disk; Terrain, physics and everything else simply
 * see the carved heights.
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { CREEK_WATER_FLOW, layout, type Pond } from './layout'
import { creekHalfWidth } from '../scene/Terrain'

export interface PondWater extends Pond {
  level: number
  depth: number
}

export interface CreekWater {
  /** Centre line, water level and half-width at each point (only the wet part). */
  points: [number, number][]
  levels: number[]
  halfWidths: number[]
}

export interface WaterData {
  ponds: PondWater[]
  creeks: CreekWater[]
}

let data: WaterData = { ponds: [], creeks: [] }

/** Segments bucketed on a coarse grid so per-frame lookups stay cheap. */
const CELL = 40
let grid = new Map<string, [CreekWater, number][]>()

export function getWater() {
  return data
}

export function prepareWater(hm: Heightmap) {
  const ponds: PondWater[] = layout.ponds.map((p) => {
    // Water surface: the flat pond surface in the elevation data, a touch above.
    let level = Infinity
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      level = Math.min(level, sampleHeight(hm, p.center[0] + Math.cos(a) * p.radius[0] * 0.5, p.center[1] + Math.sin(a) * p.radius[1] * 0.5))
    }
    level = Math.min(level, sampleHeight(hm, p.center[0], p.center[1])) + 0.35
    // Farm ponds in the Ozarks are typically 2-4 m deep in the middle.
    // Capped by size so the banks stay walkable (under ~30°) and you can wade back out.
    const rMin = Math.min(p.radius[0], p.radius[1])
    const depth = Math.min(4, 1.8 + rMin * 0.12, rMin * 0.3)
    return { ...p, level, depth }
  })

  const creeks: CreekWater[] = []
  for (const creek of layout.creeks) {
    const out: CreekWater = { points: [], levels: [], halfWidths: [] }
    let level = Infinity
    const pts = creek.points
    for (let i = 0; i < pts.length; i++) {
      if (creek.flow[i] < CREEK_WATER_FLOW && out.points.length === 0) continue
      const prev = pts[Math.max(0, i - 1)]
      const next = pts[Math.min(pts.length - 1, i + 1)]
      let dx = next[0] - prev[0], dz = next[1] - prev[1]
      const len = Math.hypot(dx, dz) || 1
      dx /= len; dz /= len
      const hw = creekHalfWidth(creek.flow[i]) * 0.75
      const [x, z] = pts[i]
      // Lowest ground across the channel, so the water sits in the bed; never flows uphill.
      let bed = Infinity
      for (const o of [-hw, 0, hw]) bed = Math.min(bed, sampleHeight(hm, x - dz * o, z + dx * o))
      level = Math.min(level, bed + 0.35)
      out.points.push([x, z])
      out.levels.push(level)
      out.halfWidths.push(hw)
    }
    if (out.points.length >= 2) creeks.push(out)
  }

  carvePonds(hm, ponds)
  data = { ponds, creeks }

  grid = new Map()
  for (const c of creeks) {
    for (let i = 0; i < c.points.length - 1; i++) {
      const [ax, az] = c.points[i], [bx, bz] = c.points[i + 1]
      const pad = c.halfWidths[i] + 2
      for (let gx = Math.floor((Math.min(ax, bx) - pad) / CELL); gx <= Math.floor((Math.max(ax, bx) + pad) / CELL); gx++) {
        for (let gz = Math.floor((Math.min(az, bz) - pad) / CELL); gz <= Math.floor((Math.max(az, bz) + pad) / CELL); gz++) {
          const key = `${gx},${gz}`
          let list = grid.get(key)
          if (!list) grid.set(key, (list = []))
          list.push([c, i])
        }
      }
    }
  }
}

/** Smooth bowl under each pond, from the shoreline down to `depth` in the middle, with walkable banks. */
function carvePonds(hm: Heightmap, ponds: PondWater[]) {
  const { width, depth: rows, sizeX, sizeZ } = hm.meta
  const dx = sizeX / (width - 1)
  const dz = sizeZ / (rows - 1)
  for (const p of ponds) {
    const rot = p.rotation ?? 0
    const cos = Math.cos(rot), sin = Math.sin(rot)
    const reach = Math.max(p.radius[0], p.radius[1]) * 1.2
    const c0 = Math.max(0, Math.floor((p.center[0] - reach + sizeX / 2) / dx))
    const c1 = Math.min(width - 1, Math.ceil((p.center[0] + reach + sizeX / 2) / dx))
    const r0 = Math.max(0, Math.floor((p.center[1] - reach + sizeZ / 2) / dz))
    const r1 = Math.min(rows - 1, Math.ceil((p.center[1] + reach + sizeZ / 2) / dz))
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const x = -sizeX / 2 + c * dx - p.center[0]
        const z = -sizeZ / 2 + r * dz - p.center[1]
        // The pond mesh is a circle scaled by radius and rotated about y by `rotation`.
        const lx = x * cos - z * sin
        const lz = x * sin + z * cos
        const e = Math.hypot(lx / p.radius[0], lz / p.radius[1])
        if (e >= 1.05) continue
        // (1 - e²)²: flat in the middle, gentle at the shore.
        const t = Math.max(0, 1 - e * e)
        const bottom = p.level - 0.2 - p.depth * t * t
        const i = r * width + c
        hm.heights[i] = Math.min(hm.heights[i], bottom)
      }
    }
  }
}

/**
 * Water surface height at (x, z), or -Infinity where there is no water.
 * Ponds first, then creeks (interpolated along the nearest wet segment).
 */
export function waterLevelAt(x: number, z: number): number {
  for (const p of data.ponds) {
    const rot = p.rotation ?? 0
    const ox = x - p.center[0], oz = z - p.center[1]
    const lx = ox * Math.cos(rot) - oz * Math.sin(rot)
    const lz = ox * Math.sin(rot) + oz * Math.cos(rot)
    if (Math.hypot(lx / p.radius[0], lz / p.radius[1]) < 1) return p.level
  }
  const list = grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`)
  if (!list) return -Infinity
  let best = -Infinity
  for (const [c, i] of list) {
    const [ax, az] = c.points[i], [bx, bz] = c.points[i + 1]
    const vx = bx - ax, vz = bz - az
    const len2 = vx * vx + vz * vz || 1
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / len2))
    const d = Math.hypot(x - (ax + vx * t), z - (az + vz * t))
    const hw = c.halfWidths[i] + (c.halfWidths[i + 1] - c.halfWidths[i]) * t
    if (d > hw) continue
    best = Math.max(best, c.levels[i] + (c.levels[i + 1] - c.levels[i]) * t)
  }
  return best
}
