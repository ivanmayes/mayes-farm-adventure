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
import { distToPolyline, mulberry32 } from './geometry'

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
  /** Flat shale plates on the creek floor and ledges at the bank toes, as in the farm photos. */
  /** White water: across each ford and where the creek drops fastest. dir = downstream angle (atan2 z,x). */
  riffles: { x: number; z: number; y: number; dir: number; width: number; length: number; ford: boolean }[]
  shale: { x: number; z: number; y: number; s: number; rot: number; tiltX: number; tiltZ: number; k: number }[]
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
  const out: CreekFeatures = { crossings: [], stones: [], gravel: [], cattails: [], shale: [], riffles: [] }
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

  // Riffles: white water over every ford, and on the steepest drops of the creek (at least 45 m apart).
  {
    const fords = layout.paths.filter((p) => p.id !== 'county-road')
    const wetHalf = (x: number, z: number, nx: number, nz: number, lvl: number) => {
      let lo = 0, hi = 0
      for (let d = 0.5; d < 20; d += 0.5) { if (sampleHeight(hm, x - nx * d, z - nz * d) > lvl) break; lo = d }
      for (let d = 0.5; d < 20; d += 0.5) { if (sampleHeight(hm, x + nx * d, z + nz * d) > lvl) break; hi = d }
      return { lo, hi }
    }
    const add = (c: (typeof water.creeks)[number], i: number, x: number, z: number, ford: boolean, length: number) => {
      const j = Math.min(i + 1, c.points.length - 1), h = Math.max(0, j - 2)
      const dx = c.points[j][0] - c.points[h][0], dz = c.points[j][1] - c.points[h][1]
      const len = Math.hypot(dx, dz) || 1
      const nx = -dz / len, nz = dx / len
      const lvl = waterLevelAt(x, z)
      if (!Number.isFinite(lvl)) return
      const { lo, hi } = wetHalf(x, z, nx, nz, lvl)
      // Too narrow to show, or a wide still pool where water doesn't break.
      if (lo + hi < 1.5 || (!ford && lo + hi > 14)) return
      // Centre the band on the wet stretch.
      const off = (hi - lo) / 2
      out.riffles.push({ x: x + nx * off, z: z + nz * off, y: lvl, dir: Math.atan2(dz, dx), width: lo + hi + 0.6, length, ford })
    }
    for (const c of water.creeks) {
      for (let i = 0; i < c.points.length - 1; i++) {
        const [ax, az] = c.points[i], [bx, bz] = c.points[i + 1]
        for (const p of fords) {
          for (let k = 0; k < p.points.length - 1; k++) {
            const t = segIntersect(p.points[k], p.points[k + 1], [ax, az], [bx, bz])
            if (t === null) continue
            const px = p.points[k][0] + (p.points[k + 1][0] - p.points[k][0]) * t
            const pz = p.points[k][1] + (p.points[k + 1][1] - p.points[k][1]) * t
            // Slab fords pour off their downstream edge; gravel fords riffle right across the track.
            const dl = Math.hypot(bx - ax, bz - az) || 1
            const push = p.ford === 'gravel' ? 0.5 : p.width / 2 + 3.5
            add(c, i, px + ((bx - ax) / dl) * push, pz + ((bz - az) / dl) * push, true, p.ford === 'gravel' ? p.width + 5 : 6)
          }
        }
      }
      // Natural riffles: level drop over ~12 m.
      let run = 0
      const cand: { i: number; drop: number; at: number }[] = []
      for (let i = 1; i < c.points.length; i++) {
        run += Math.hypot(c.points[i][0] - c.points[i - 1][0], c.points[i][1] - c.points[i - 1][1])
        let k = i, d = 0
        while (k > 0 && d < 12) { d += Math.hypot(c.points[k][0] - c.points[k - 1][0], c.points[k][1] - c.points[k - 1][1]); k-- }
        if (d < 8 || c.fade[i] < 1) continue
        cand.push({ i, drop: (c.levels[k] - c.levels[i]) / d, at: run })
      }
      cand.sort((a, b) => b.drop - a.drop)
      const taken: number[] = []
      for (const r of cand) {
        if (r.drop < 0.025) break
        if (taken.some((a) => Math.abs(a - r.at) < 45)) continue
        taken.push(r.at)
        add(c, r.i, c.points[r.i][0], c.points[r.i][1], false, 5 + Math.min(6, r.drop * 120))
      }
    }
  }

  // Shale: the creek floor is broken plates of flat brown shale. Scatter them on a jittered grid along
  // the wet channel, thicker where the 2019 photo shows bare bed, and leave every road and track clear.
  {
    const paths = layout.paths
    const seen = new Set<number>()
    const CELL = 1.7
    for (const c of water.creeks) {
      for (let i = 0; i < c.points.length - 1; i++) {
        const [ax, az] = c.points[i], [bx, bz] = c.points[i + 1]
        const len = Math.hypot(bx - ax, bz - az) || 1
        const tx = (bx - ax) / len, tz = (bz - az) / len
        const reach = c.halfWidths[i] + 1.5
        for (let d = 0; d < len; d += CELL * 0.8) {
          for (let o = -reach; o <= reach; o += CELL * 0.8) {
            const gx = Math.round((ax + tx * d - tz * o) / CELL), gz = Math.round((az + tz * d + tx * o) / CELL)
            const key = gx * 100003 + gz
            if (seen.has(key)) continue
            seen.add(key)
            const x = (gx + (rand() - 0.5) * 0.9) * CELL, z = (gz + (rand() - 0.5) * 0.9) * CELL
            const lvl = waterLevelAt(x, z)
            if (!Number.isFinite(lvl)) continue
            const g = sampleHeight(hm, x, z)
            const cb = sampleCreekBed(hm, x, z)
            const depth = lvl - g
            // Under water, or a bank toe just above it (exposed ledges), or bare bed in the photo.
            const wet = depth > 0.05, toe = depth > -0.35 && depth <= 0.05, bare = cb.bed > 0.3
            if (!wet && !toe && !bare) continue
            if (rand() > (bare ? 0.75 : wet ? 0.5 : 0.35)) continue
            if (paths.some((p) => distToPolyline([x, z], p.points) < p.width / 2 + 1.2)) continue
            // Bank toes: plates follow the slope, sticking out of the bank like bedding planes.
            const sx = sampleHeight(hm, x + 0.6, z) - sampleHeight(hm, x - 0.6, z)
            const sz = sampleHeight(hm, x, z + 0.6) - sampleHeight(hm, x, z - 0.6)
            const slope = Math.hypot(sx, sz) / 1.2
            const tilt = toe ? Math.min(0.35, slope * 0.6) : 0.06
            out.shale.push({
              x, z,
              y: g + (toe ? 0.04 : 0.015),
              s: (toe ? 1.1 : 0.8) + rand() * (toe ? 1.6 : 1.4),
              rot: rand() * Math.PI * 2,
              tiltX: Math.atan(sz / 1.2) * (toe ? 0.8 : 0.4) + (rand() - 0.5) * tilt,
              tiltZ: -Math.atan(sx / 1.2) * (toe ? 0.8 : 0.4) + (rand() - 0.5) * tilt,
              k: Math.floor(rand() * 4),
            })
          }
        }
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
