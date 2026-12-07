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
import { distToPolyline, smoothstep } from './geometry'

export interface PondWater extends Pond {
  level: number
  depth: number
}

export interface CreekWater {
  /** Centre line, water level and half-width at each point (only the wet part). */
  points: [number, number][]
  levels: number[]
  halfWidths: number[]
  /** 0 at the very head of the wet stretch, ramping to 1 over WET_FADE metres (the water fades in). */
  fade: number[]
}

/** Over this many metres from where a creek first holds water, it widens and fades in from nothing. */
const WET_FADE = 40
/**
 * The water stands this much above the carved bed's rim, and its surface is drawn this many times
 * wider than the carved bed, so it fills the creek's depression bank to bank wherever the ground is
 * below it (the terrain itself clips the surface; Water.tsx softens the shore by depth).
 */
export const WATER_FILL = 0.4
export const SURFACE_SPREAD = 2.6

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
    const out: CreekWater = { points: [], levels: [], halfWidths: [], fade: [] }
    let level = Infinity
    let wetLen = 0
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
      if (out.points.length) wetLen += Math.hypot(x - out.points[out.points.length - 1][0], z - out.points[out.points.length - 1][1])
      // A creek that is already big where this line starts (below a junction) needs no fade-in.
      const fade = creek.flow[i] >= CREEK_WATER_FLOW * 2.2 && out.points.length === 0 ? 1 : Math.min(1, wetLen / WET_FADE)
      if (out.fade.length && out.fade[0] === 1) out.fade.push(1)
      else out.fade.push(fade)
      out.points.push([x, z])
      out.levels.push(level)
      // The survey smooths the channel into a narrow V, so the water came out a trickle.
      // The main creek is about 6 m across (Ivan, 2026-12-06); carveCreeks digs the bed to match.
      const full = hw >= 2.2 ? Math.max(hw, 3.1) : hw * 1.15
      out.halfWidths.push(full * (0.35 + 0.65 * out.fade[out.fade.length - 1]))
    }
    if (out.points.length >= 2) creeks.push(out)
  }

  carvePonds(hm, ponds)
  carveCreeks(hm, creeks)
  // Ivan (2026-12-06): the water should fill most of the depression, not run as a ribbon down the middle.
  for (const c of creeks) {
    for (let i = 0; i < c.points.length; i++) {
      c.levels[i] += WATER_FILL * c.fade[i]
      c.halfWidths[i] *= 1 + (SURFACE_SPREAD - 1) * c.fade[i]
    }
  }
  fillFords(hm, creeks)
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

/** Above the water, the bank all round a pond stands at least this high (m). */
const POND_FREEBOARD = 0.12
/** The bank (or dam, where the ground falls away) blends back into the land by this many radii out. */
const POND_BANK_OUT = 1.7

/**
 * Smooth bowl under each pond, from the shoreline down to `depth` in the middle, with walkable banks.
 * Where the land falls away below the water (the survey predates some ponds, and several sit on a
 * slope), a dam is built up on that side first, so the water never stands above the ground round it.
 */
function carvePonds(hm: Heightmap, ponds: PondWater[]) {
  const { width, depth: rows, sizeX, sizeZ } = hm.meta
  const dx = sizeX / (width - 1)
  const dz = sizeZ / (rows - 1)
  for (const p of ponds) {
    const rot = p.rotation ?? 0
    const cos = Math.cos(rot), sin = Math.sin(rot)
    const reach = Math.max(p.radius[0], p.radius[1]) * POND_BANK_OUT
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
        const i = r * width + c
        // Bank / dam: full height just outside the shoreline, easing back to the land further out.
        if (e >= 1 && e < POND_BANK_OUT) {
          const bank = p.level + POND_FREEBOARD
          if (hm.heights[i] < bank) {
            const k = 1 - smoothstep(1.12, POND_BANK_OUT, e)
            hm.heights[i] += (bank - hm.heights[i]) * k
          }
        }
        if (e >= 1) continue
        // (1 - e²)²: flat in the middle, gentle at the shore.
        const t = Math.max(0, 1 - e * e)
        const bottom = p.level - 0.2 - p.depth * t * t
        // Shore: over the last few metres inside the outline the bed climbs out of the water to the
        // bank, so the water's edge meets sloping ground everywhere (never a gap under its rim, even
        // where the terrain grid straddles the outline).
        const rDir = Math.hypot(lx, lz) / Math.max(e, 1e-6) // the outline's radius in this direction
        const shore = 1 - Math.min(0.25, 2.5 / rDir)
        if (e > shore) hm.heights[i] = bottom + (p.level + POND_FREEBOARD - bottom) * smoothstep(shore, 1, e)
        else hm.heights[i] = Math.min(hm.heights[i], bottom)
      }
    }
  }
}

/** Main creek about waist deep in the middle; side creeks shallower; shallow where a road or track fords. */
const CREEK_DEPTH = { main: 0.85, side: 0.45, ford: 0.22 }
/** Bank: from the water's edge the bed rises this far out, so the edges stay wadeable. */
const CREEK_BANK = 1.6

function carveCreeks(hm: Heightmap, creeks: CreekWater[]) {
  const { width: W, depth: D, sizeX, sizeZ } = hm.meta
  const cell = sizeX / (W - 1)
  const fords = layout.paths.filter((p) => p.id !== 'county-road')
  for (const c of creeks) {
    // Per point: depth in the middle, shallow near fords.
    const depth = c.points.map((pt, i) => {
      const main = c.halfWidths[i] >= 3 ? CREEK_DEPTH.main : CREEK_DEPTH.side
      const dRoad = Math.min(Infinity, ...fords.map((p) => distToPolyline(pt, p.points) - p.width / 2))
      const t = Math.max(0, Math.min(1, (dRoad - 3) / 6))
      return CREEK_DEPTH.ford + (main - CREEK_DEPTH.ford) * t * t * (3 - 2 * t)
    })
    for (let i = 0; i < c.points.length - 1; i++) {
      const [ax, az] = c.points[i], [bx, bz] = c.points[i + 1]
      const reach = Math.max(c.halfWidths[i], c.halfWidths[i + 1]) + CREEK_BANK
      const vx = bx - ax, vz = bz - az
      const len2 = vx * vx + vz * vz || 1
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach + sizeX / 2) / cell))
      const c1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + reach + sizeX / 2) / cell))
      const r0 = Math.max(0, Math.floor((Math.min(az, bz) - reach + sizeZ / 2) / cell))
      const r1 = Math.min(D - 1, Math.ceil((Math.max(az, bz) + reach + sizeZ / 2) / cell))
      for (let r = r0; r <= r1; r++) {
        for (let col = c0; col <= c1; col++) {
          const x = -sizeX / 2 + col * cell, z = -sizeZ / 2 + r * cell
          const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / len2))
          const d = Math.hypot(x - ax - vx * t, z - az - vz * t)
          const hw = c.halfWidths[i] + (c.halfWidths[i + 1] - c.halfWidths[i]) * t
          if (d > hw + CREEK_BANK) continue
          const level = c.levels[i] + (c.levels[i + 1] - c.levels[i]) * t
          const dep = depth[i] + (depth[i + 1] - depth[i]) * t
          const u = d / hw
          // Rounded bed in the water, then a short bank rising out of it.
          const bottom = u < 1 ? level - 0.1 - dep * (1 - u * u) : level - 0.1 + ((d - hw) / CREEK_BANK) * 0.45
          const k = r * W + col
          hm.heights[k] = Math.min(hm.heights[k], bottom)
        }
      }
    }
  }
}

/** Water over a ford's gravel, metres: under every vehicle's wading depth (ATV 0.45). */
export const FORD_WATER = 0.15

/**
 * Raised water fills the carved bed deeper than the fords can take, so where a road or track
 * crosses, build the bed back up to a gravel riffle FORD_WATER under the surface, across the
 * track's width plus a few metres either side (Ivan, 2026-12-06: vehicles got stuck crossing).
 */
function fillFords(hm: Heightmap, creeks: CreekWater[]) {
  const { width: W, depth: D, sizeX, sizeZ } = hm.meta
  const cell = sizeX / (W - 1)
  const fords = layout.paths.filter((p) => p.id !== 'county-road')
  for (const path of fords) {
    const inner = path.width / 2 + 1.5, outer = path.width / 2 + 5
    for (const c of creeks) {
      for (let i = 0; i < c.points.length; i++) {
        const [px, pz] = c.points[i]
        const hw = c.halfWidths[i]
        if (distToPolyline([px, pz], path.points) > hw + outer) continue
        const reach = hw + outer
        const target = c.levels[i] - FORD_WATER
        const c0 = Math.max(0, Math.floor((px - reach + sizeX / 2) / cell)), c1 = Math.min(W - 1, Math.ceil((px + reach + sizeX / 2) / cell))
        const r0 = Math.max(0, Math.floor((pz - reach + sizeZ / 2) / cell)), r1 = Math.min(D - 1, Math.ceil((pz + reach + sizeZ / 2) / cell))
        for (let r = r0; r <= r1; r++) {
          for (let col = c0; col <= c1; col++) {
            const k = r * W + col
            if (hm.heights[k] >= target) continue
            const x = -sizeX / 2 + col * cell, z = -sizeZ / 2 + r * cell
            if (Math.hypot(x - px, z - pz) > reach) continue
            const dp = distToPolyline([x, z], path.points)
            if (dp >= outer) continue
            const t = Math.max(0, Math.min(1, (dp - inner) / (outer - inner)))
            const w = 1 - t * t * (3 - 2 * t)
            hm.heights[k] += (target - hm.heights[k]) * w
          }
        }
      }
    }
  }
}

/** The pond whose surface covers (x, z), or null (creeks don't count). */
export function pondAt(x: number, z: number): PondWater | null {
  for (const p of data.ponds) {
    const rot = p.rotation ?? 0
    const ox = x - p.center[0], oz = z - p.center[1]
    const lx = ox * Math.cos(rot) - oz * Math.sin(rot)
    const lz = ox * Math.sin(rot) + oz * Math.cos(rot)
    if (Math.hypot(lx / p.radius[0], lz / p.radius[1]) < 1) return p
  }
  return null
}

/**
 * Water surface height at (x, z), or -Infinity where there is no water.
 * Ponds first, then creeks (interpolated along the nearest wet segment).
 */
export function waterLevelAt(x: number, z: number): number {
  const pond = pondAt(x, z)
  if (pond) return pond.level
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
