/**
 * Where the creek details go, worked out from the creek and pond data:
 *   low-water crossings  where a road or track fords a creek that holds water
 *   stepping stones      one line of flat rocks across the creek near the middle pasture
 *   gravel bars          where the 2019 winter photo shows them (creekbed.bin); without
 *                        that data, on the inside of creek bends
 *   cattails             in the shallow margins of every pond
 * Pure data (no three.js) so physics can use it too. Call after prepareWater().
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleCreekBed, sampleHeight } from '../terrain/heightmap'
import { CREEK_WATER_FLOW, layout, type Vec2 } from './layout'
import { getWater, waterLevelAt } from './water'
import { mulberry32 } from './geometry'

export interface Crossing {
  at: Vec2
  /** Road direction (radians, atan2(dz, dx)). */
  angle: number
  width: number
  /** Slab length along the road, metres. */
  length: number
  /** Top of the concrete. */
  top: number
  /** Lowest ground under it. */
  bottom: number
}

export interface CreekFeatures {
  crossings: Crossing[]
  stones: { x: number; z: number; y: number; r: number; rot: number }[]
  gravel: { x: number; z: number; y: number; s: number; rot: number; k: number }[]
  cattails: { x: number; z: number; y: number; s: number; rot: number }[]
}

function segIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2) {
  const den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0])
  if (Math.abs(den) < 1e-9) return null
  const t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / den
  const u = -((a[0] - b[0]) * (a[1] - c[1]) - (a[1] - b[1]) * (a[0] - c[0])) / den
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null
}

const cache = new WeakMap<Heightmap, CreekFeatures>()

export function creekFeatures(hm: Heightmap): CreekFeatures {
  const hit = cache.get(hm)
  if (hit) return hit
  const water = getWater()
  const out: CreekFeatures = { crossings: [], stones: [], gravel: [], cattails: [] }
  const rand = mulberry32(77)

  // Low-water crossings: a concrete slab level with the water, long enough to span the channel.
  for (const path of layout.paths) {
    if (path.ford === 'gravel') continue
    for (const creek of layout.creeks) {
      for (let i = 0; i < creek.points.length - 1; i++) {
        if (creek.flow[i] < CREEK_WATER_FLOW) continue
        for (let k = 0; k < path.points.length - 1; k++) {
          const a = path.points[k], b = path.points[k + 1]
          const t = segIntersect(a, b, creek.points[i], creek.points[i + 1])
          if (t === null) continue
          const at: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
          const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
          // Highest water anywhere on the slab (the creek drops a little across it), so none of it is awash.
          let level = -Infinity
          for (let a2 = -6; a2 <= 6; a2 += 1) for (let s2 = -4; s2 <= 4; s2 += 1) {
            const ca = Math.cos(angle), sa = Math.sin(angle)
            level = Math.max(level, waterLevelAt(at[0] + ca * a2 - sa * s2, at[1] + sa * a2 + ca * s2))
          }
          const top = (Number.isFinite(level) ? level : sampleHeight(hm, at[0], at[1])) + 0.05
          // Walk out both ways until the bank rises above the slab.
          let half = 2, bottom = top
          for (let d = 0; d < 40; d += 0.5) {
            const h = Math.max(
              sampleHeight(hm, at[0] + Math.cos(angle) * d, at[1] + Math.sin(angle) * d),
              sampleHeight(hm, at[0] - Math.cos(angle) * d, at[1] - Math.sin(angle) * d),
            )
            bottom = Math.min(bottom, h)
            half = d
            if (h > top + 0.1 && d > 3) break
          }
          out.crossings.push({ at, angle, width: Math.max(6.5, path.width + 2), length: half * 2 + 2, top, bottom: bottom - 0.3 })
        }
      }
    }
  }

  // Gravel fords: loose creek gravel across the wet stretch of the track, flat so wheels roll over it.
  for (const path of layout.paths) {
    if (path.ford !== 'gravel') continue
    for (let k = 0; k < path.points.length - 1; k++) {
      const [a, b] = [path.points[k], path.points[k + 1]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len
      for (let d = 0; d < len; d += 0.7) {
        const cx = a[0] + ((b[0] - a[0]) * d) / len, cz = a[1] + ((b[1] - a[1]) * d) / len
        if (!Number.isFinite(waterLevelAt(cx, cz))) continue
        for (let j = 0; j < 2; j++) {
          const o = (rand() - 0.5) * (path.width + 4)
          const x = cx + nx * o, z = cz + nz * o
          out.gravel.push({ x, z, y: sampleHeight(hm, x, z), s: 0.5 + rand() * 0.8, rot: rand() * Math.PI * 2, k: Math.floor(rand() * 5) })
        }
      }
    }
  }

  // Stepping stones: across the creek where it runs closest to the middle pasture.
  {
    let best: { c: (typeof water.creeks)[number]; i: number; d: number } | null = null
    for (const c of water.creeks) {
      for (let i = 1; i < c.points.length - 1; i++) {
        const d = Math.hypot(c.points[i][0] - 40, c.points[i][1] + 60)
        if (!best || d < best.d) best = { c, i, d }
      }
    }
    if (best) {
      const { c, i } = best
      const [px, pz] = c.points[i]
      const dx = c.points[i + 1][0] - c.points[i - 1][0], dz = c.points[i + 1][1] - c.points[i - 1][1]
      const len = Math.hypot(dx, dz)
      const nx = -dz / len, nz = dx / len
      const hw = c.halfWidths[i] + 1.5
      const level = c.levels[i]
      for (let s = -hw; s <= hw + 0.01; s += 0.95) {
        const j = (rand() - 0.5) * 0.35
        const x = px + nx * s + (dx / len) * j, z = pz + nz * s + (dz / len) * j
        out.stones.push({ x, z, y: Math.max(level + 0.12, sampleHeight(hm, x, z) + 0.1), r: 0.42 + rand() * 0.12, rot: rand() * Math.PI })
      }
    }
  }

  // Gravel bars: the real ones from the winter photo, a few loose stones per 2 m cell.
  const cb = hm.meta.creekbed
  if (hm.creekbed && cb) {
    for (let r = 0; r < cb.depth; r++) {
      for (let c = 0; c < cb.width; c++) {
        const share = hm.creekbed[(r * cb.width + c) * 2 + 1] / 255
        if (share < 0.3) continue
        const n = Math.round(share * 3 * rand() + 0.5)
        for (let k = 0; k < n; k++) {
          const x = cb.x0 + (c + rand()) * cb.cell, z = cb.z0 + (r + rand()) * cb.cell
          if (sampleCreekBed(hm, x, z).bar < 0.25) continue
          const lvl = waterLevelAt(x, z)
          out.gravel.push({ x, z, y: Math.max(sampleHeight(hm, x, z), Number.isFinite(lvl) ? lvl - 0.04 : -Infinity), s: 0.6 + rand() * 1.4, rot: rand() * Math.PI * 2, k: Math.floor(rand() * 5) })
        }
      }
    }
  }
  // Otherwise on the inside of each bend, just past the water's edge.
  if (!hm.creekbed) for (const c of water.creeks) {
    for (let i = 2; i < c.points.length - 2; i += 2) {
      const [ax, az] = c.points[i - 2], [bx, bz] = c.points[i], [cx, cz] = c.points[i + 2]
      const turn = (bx - ax) * (cz - bz) - (bz - az) * (cx - bx)
      const l1 = Math.hypot(bx - ax, bz - az), l2 = Math.hypot(cx - bx, cz - bz)
      const curv = turn / (l1 * l2 || 1)
      if (Math.abs(curv) < 0.18) continue
      const dx = cx - ax, dz = cz - az, len = Math.hypot(dx, dz) || 1
      // Inside of the bend: the side the creek is turning towards.
      const side = Math.sign(curv)
      const nx = (-dz / len) * side, nz = (dx / len) * side
      const hw = c.halfWidths[i]
      const n = 10 + Math.floor(rand() * 14)
      for (let k = 0; k < n; k++) {
        const off = hw * (0.55 + rand() * 0.9)
        const along = (rand() - 0.5) * Math.min(14, l1 + l2) * 0.8
        const x = bx + nx * off + (dx / len) * along, z = bz + nz * off + (dz / len) * along
        const g = sampleHeight(hm, x, z)
        out.gravel.push({ x, z, y: Math.max(g, c.levels[i] - 0.04), s: 0.6 + rand() * 1.4, rot: rand() * Math.PI * 2, k: Math.floor(rand() * 5) })
      }
    }
  }

  // Cattails: clumps round the shallow edge of each pond, thicker on one side.
  for (const p of water.ponds) {
    const rot = p.rotation ?? 0
    const start = rand() * Math.PI * 2
    for (let a = 0; a < Math.PI * 2; a += 0.11) {
      const bias = 0.5 + 0.5 * Math.cos(a - start)
      if (rand() > 0.25 + bias * 0.6) continue
      const rr = 0.9 + rand() * 0.18
      const lx = Math.cos(a) * p.radius[0] * rr, lz = Math.sin(a) * p.radius[1] * rr
      const x = p.center[0] + lx * Math.cos(rot) + lz * Math.sin(rot)
      const z = p.center[1] - lx * Math.sin(rot) + lz * Math.cos(rot)
      out.cattails.push({ x, z, y: Math.max(sampleHeight(hm, x, z), p.level - 0.3), s: 0.8 + rand() * 0.5, rot: rand() * Math.PI * 2 })
    }
  }

  cache.set(hm, out)
  return out
}
