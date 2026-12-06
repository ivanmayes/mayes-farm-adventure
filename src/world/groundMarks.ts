/**
 * Marks that cattle and machines leave on the ground, as a 1 m texture over the
 * property (R = worn dirt, G = mud):
 *
 *   cattle trails  least-cost walks from each water source and feeder to gates,
 *                  other water and grazing spots. Cattle keep to the contour,
 *                  avoid the woods and steep ground, go through gates (fences
 *                  block them) and reuse existing trails, so trails merge the way
 *                  real ones do.
 *   bare patches   bare soil seen in the sharp aerial (pond rims, gateways, loafing
 *                  spots under shade trees), worn dirt like the trails.
 *   mud            around stock tanks, the feed bin, gates, pond drinking spots
 *                  and where a trail fords a creek.
 *
 * Pure data, no three.js. Call after prepareWater() and levelBuildingPads().
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleBare, sampleHeight, sampleTreeCover } from '../terrain/heightmap'
import { layout, type Vec2 } from './layout'
import { getWater } from './water'
import { fenceLayout } from './fences'
import { distToPolyline, mulberry32, pointInPolygon, polygonBounds } from './geometry'
import { PROPS } from '../scene/Props'

/** Texture cell size in metres. */
export const MARKS_RES = 1
/** Path-finding grid cell in metres. */
const STEP = 4

export interface GroundMarks {
  /** World position of texel (0, 0)'s corner, and the covered size in metres. */
  x0: number
  z0: number
  width: number
  depth: number
  /** RG bytes, width x depth texels (row = z). */
  data: Uint8Array
  /** Smoothed trail centre lines (for tests and debugging). */
  trails: Vec2[][]
  /** Mud spots (centre, radius). */
  mud: { at: Vec2; r: number }[]
}

const smooth = (e0: number, e1: number, v: number) => { const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }

let cached: { hm: Heightmap; marks: GroundMarks } | null = null

export function groundMarks(hm: Heightmap): GroundMarks {
  if (cached?.hm === hm) return cached.marks
  const marks = build(hm)
  cached = { hm, marks }
  return marks
}

/** Worn-dirt and mud amounts (0-1) at a world position, nearest texel. */
export function marksAt(hm: Heightmap, x: number, z: number): { dirt: number; mud: number } {
  const m = groundMarks(hm)
  const c = Math.floor((x - m.x0) / MARKS_RES), r = Math.floor((z - m.z0) / MARKS_RES)
  if (c < 0 || r < 0 || c >= m.width || r >= m.depth) return { dirt: 0, mud: 0 }
  const i = (r * m.width + c) * 2
  return { dirt: m.data[i] / 255, mud: m.data[i + 1] / 255 }
}

// --- Binary min-heap on (cost, node) ---------------------------------------
class Heap {
  keys: Float32Array
  vals: Int32Array
  n = 0
  constructor(cap: number) {
    this.keys = new Float32Array(cap)
    this.vals = new Int32Array(cap)
  }
  push(k: number, v: number) {
    if (this.n === this.keys.length) {
      const k2 = new Float32Array(this.n * 2), v2 = new Int32Array(this.n * 2)
      k2.set(this.keys); v2.set(this.vals)
      this.keys = k2; this.vals = v2
    }
    let i = this.n++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.keys[p] <= k) break
      this.keys[i] = this.keys[p]; this.vals[i] = this.vals[p]
      i = p
    }
    this.keys[i] = k; this.vals[i] = v
  }
  pop(): number {
    const top = this.vals[0]
    const k = this.keys[--this.n], v = this.vals[this.n]
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= this.n) break
      if (c + 1 < this.n && this.keys[c + 1] < this.keys[c]) c++
      if (this.keys[c] >= k) break
      this.keys[i] = this.keys[c]; this.vals[i] = this.vals[c]
      i = c
    }
    this.keys[i] = k; this.vals[i] = v
    return top
  }
  topKey() {
    return this.keys[0]
  }
}

function build(hm: Heightmap): GroundMarks {
  const rng = mulberry32(7)
  const b = polygonBounds(layout.boundary)
  const M = 24
  const x0 = Math.floor(b.minX - M), z0 = Math.floor(b.minZ - M)
  const width = Math.ceil((b.maxX + M - x0) / MARKS_RES), depth = Math.ceil((b.maxZ + M - z0) / MARKS_RES)
  const data = new Uint8Array(width * depth * 2)
  const water = getWater()
  const fences = fenceLayout()

  // --- Path-finding grid ---------------------------------------------------
  const GW = Math.ceil((width * MARKS_RES) / STEP), GD = Math.ceil((depth * MARKS_RES) / STEP)
  const gx = (c: number) => x0 + (c + 0.5) * STEP
  const gz = (r: number) => z0 + (r + 0.5) * STEP
  const height = new Float32Array(GW * GD)
  /** Per-metre cost multiplier; Infinity = blocked. */
  const base = new Float32Array(GW * GD)
  const open = new Uint8Array(GW * GD)
  for (let r = 0; r < GD; r++) {
    for (let c = 0; c < GW; c++) {
      const i = r * GW + c
      const x = gx(c), z = gz(r)
      height[i] = sampleHeight(hm, x, z)
      if (!pointInPolygon([x, z], layout.boundary)) { base[i] = Infinity; continue }
      const cover = sampleTreeCover(hm, x, z) ?? 0
      const s = Math.hypot(sampleHeight(hm, x + 2, z) - sampleHeight(hm, x - 2, z), sampleHeight(hm, x, z + 2) - sampleHeight(hm, x, z - 2)) / 4
      const slopeDeg = (Math.atan(s) * 180) / Math.PI
      if (slopeDeg > 30) { base[i] = Infinity; continue }
      // Ground texture noise (rocks, thistle patches, wet spots) so routes meander.
      const wobble = 0.75 + 0.5 * (0.5 + 0.25 * Math.sin(x * 0.051 + Math.sin(z * 0.037) * 2) + 0.25 * Math.sin(z * 0.043 - Math.cos(x * 0.029) * 2))
      let k = (1 + (slopeDeg / 14) ** 2 * 2 + cover * cover * 12) * wobble
      // Ponds: cattle wade the edge, not the middle.
      for (const p of water.ponds) {
        const dx = x - p.center[0], dz = z - p.center[1]
        const rot = p.rotation ?? 0
        const u = (dx * Math.cos(rot) + dz * Math.sin(rot)) / p.radius[0], v = (-dx * Math.sin(rot) + dz * Math.cos(rot)) / p.radius[1]
        if (u * u + v * v < 0.8) k = Infinity
      }
      base[i] = k
      open[i] = cover < 0.3 && slopeDeg < 20 ? 1 : 0
    }
  }
  // Fences block, gates open them again. Buildings block.
  const block = (x: number, z: number) => {
    const c = Math.floor((x - x0) / STEP), r = Math.floor((z - z0) / STEP)
    if (c >= 0 && r >= 0 && c < GW && r < GD) base[r * GW + c] = Infinity
  }
  for (const run of fences.runs) {
    for (let s = 0; s < run.length - 1; s++) {
      const [a, e] = [run[s], run[s + 1]]
      const len = Math.hypot(e[0] - a[0], e[1] - a[1])
      for (let t = 0; t <= len; t += STEP * 0.4) block(a[0] + ((e[0] - a[0]) * t) / len, a[1] + ((e[1] - a[1]) * t) / len)
    }
  }
  for (const bd of layout.buildings) {
    for (let dx = -8; dx <= 8; dx += STEP * 0.5) for (let dz = -8; dz <= 8; dz += STEP * 0.5) block(bd.position[0] + dx, bd.position[1] + dz)
  }
  const gates = fences.gaps.filter((g) => g.kind === 'gate')
  for (const g of gates) {
    // Re-open the gate cells (a fence run may have blocked a corner of them).
    for (let t = -g.width / 2; t <= g.width / 2; t += 1) {
      for (let s = -STEP; s <= STEP; s += 1) {
        const x = g.at[0] + Math.cos(g.angle) * t + Math.cos(g.roadAngle) * s, z = g.at[1] + Math.sin(g.angle) * t + Math.sin(g.roadAngle) * s
        const c = Math.floor((x - x0) / STEP), r = Math.floor((z - z0) / STEP)
        if (c >= 0 && r >= 0 && c < GW && r < GD) base[r * GW + c] = 1.2
      }
    }
  }
  const used = new Float32Array(GW * GD)
  /** Next to a trail: cattle drift onto it. */
  const near = new Uint8Array(GW * GD)
  const cell = (p: Vec2) => {
    const c = Math.min(GW - 1, Math.max(0, Math.floor((p[0] - x0) / STEP)))
    const r = Math.min(GD - 1, Math.max(0, Math.floor((p[1] - z0) / STEP)))
    return r * GW + c
  }

  // --- Hubs: where cattle go every day -------------------------------------
  const mud: { at: Vec2; r: number }[] = []
  const hubs: Vec2[] = []
  for (const p of PROPS) {
    if (p.kind === 'tank') { hubs.push(p.at); mud.push({ at: p.at, r: 6.5 }) }
    if (p.kind === 'feedBin') { hubs.push(p.at); mud.push({ at: p.at, r: 7 }) }
  }
  for (const p of water.ponds) {
    // Drinking spot: the most open, gentlest point on the bank inside the property.
    let best: Vec2 | null = null, bestScore = Infinity
    const rot = p.rotation ?? 0
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const ex = Math.cos(a) * p.radius[0] * 1.05, ez = Math.sin(a) * p.radius[1] * 1.05
      const pt: Vec2 = [p.center[0] + ex * Math.cos(rot) - ez * Math.sin(rot), p.center[1] + ex * Math.sin(rot) + ez * Math.cos(rot)]
      const k = base[cell(pt)]
      if (!Number.isFinite(k)) continue
      if (k < bestScore) { bestScore = k; best = pt }
    }
    if (best) { hubs.push(best); mud.push({ at: best, r: 5.5 }) }
  }
  for (const g of gates) {
    for (const side of [-1, 1]) mud.push({ at: [g.at[0] + Math.cos(g.roadAngle) * side * 2.5, g.at[1] + Math.sin(g.roadAngle) * side * 2.5], r: 4 })
  }

  // --- Dijkstra from each hub, then walk back from targets ------------------
  const dist = new Float32Array(GW * GD)
  const prev = new Int32Array(GW * GD)
  const heap = new Heap(1 << 16)
  // 16 directions (with knight moves) so trails aren't stuck to 45° steps.
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]]
  const MAX_COST = 900
  const run = (from: Vec2) => {
    dist.fill(Infinity)
    prev.fill(-1)
    heap.n = 0
    const s = cell(from)
    dist[s] = 0
    heap.push(0, s)
    while (heap.n) {
      const d = heap.topKey()
      const i = heap.pop()
      if (d > dist[i]) continue
      if (d > MAX_COST) break
      const c = i % GW, r = (i / GW) | 0
      for (const [dc, dr] of NB) {
        const nc = c + dc, nr = r + dr
        if (nc < 0 || nr < 0 || nc >= GW || nr >= GD) continue
        const j = nr * GW + nc
        const k = (base[i] + base[j]) / 2
        if (!Number.isFinite(k)) continue
        if (Math.abs(dc) + Math.abs(dr) === 3) {
          // Knight move: the two cells it passes between must be open too.
          const m1 = r * GW + c + Math.sign(dc) * (Math.abs(dc) - 1), m2 = (r + Math.sign(dr) * (Math.abs(dr) - 1)) * GW + c
          if (!Number.isFinite(base[m1] + base[m2])) continue
        }
        const len = Math.hypot(dc, dr) * STEP
        // Grade along the step: cattle walk across slopes, not straight up them.
        const grade = Math.abs(height[j] - height[i]) / len
        const reuse = used[j] > 0 ? 0.35 : near[j] ? 0.7 : 1
        const nd = d + len * (k + (grade / 0.1) ** 2 * 1.5) * reuse
        if (nd < dist[j]) { dist[j] = nd; prev[j] = i; heap.push(nd, j) }
      }
    }
  }
  const trailsGrid: number[][] = []
  const trace = (to: Vec2) => {
    let i = cell(to)
    if (!Number.isFinite(dist[i])) return
    const path: number[] = []
    while (i >= 0) { path.push(i); i = prev[i] }
    if (path.length < 6) return
    for (const j of path) {
      used[j]++
      const c = j % GW, r = (j / GW) | 0
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (c + dc >= 0 && c + dc < GW && r + dr >= 0 && r + dr < GD) near[(r + dr) * GW + c + dc] = 1
      }
    }
    trailsGrid.push(path)
  }

  // Grazing spots: open pasture cells, picked at random.
  const openCells: number[] = []
  for (let i = 0; i < GW * GD; i++) if (open[i] && Number.isFinite(base[i])) openCells.push(i)
  const grazing: Vec2[] = []
  const nGraze = Math.round(openCells.length / 450)
  for (let n = 0; n < nGraze; n++) {
    const i = openCells[Math.floor(rng() * openCells.length)]
    grazing.push([gx(i % GW), gz((i / GW) | 0)])
  }
  for (const h of hubs) {
    run(h)
    const targets: Vec2[] = [...gates.map((g) => g.at), ...hubs.filter((o) => o !== h)]
    for (const t of targets) if (dist[cell(t)] < MAX_COST) trace(t)
    // Out to the nearer grazing spots.
    const near = grazing.filter((g) => dist[cell(g)] < 600).sort((a, b) => dist[cell(a)] - dist[cell(b)]).slice(0, 9)
    for (const g of near) trace(g)
  }

  // --- Smooth trails into polylines and paint them -------------------------
  const trails: Vec2[][] = []
  for (const path of trailsGrid) {
    let pts: Vec2[] = path.map((i) => [gx(i % GW), gz((i / GW) | 0)])
    for (let it = 0; it < 3; it++) {
      const out: Vec2[] = [pts[0]]
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], e = pts[k + 1]
        out.push([a[0] * 0.75 + e[0] * 0.25, a[1] * 0.75 + e[1] * 0.25], [a[0] * 0.25 + e[0] * 0.75, a[1] * 0.25 + e[1] * 0.75])
      }
      out.push(pts[pts.length - 1])
      pts = out
    }
    trails.push(pts)
  }
  // Wear builds up where trails share a route.
  const wear = new Float32Array(width * depth)
  for (const pts of trails) {
    const phase = rng() * 100
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], e = pts[k + 1]
      const len = Math.hypot(e[0] - a[0], e[1] - a[1])
      for (let t = 0; t < len; t += 0.5) {
        const x = a[0] + ((e[0] - a[0]) * t) / len, z = a[1] + ((e[1] - a[1]) * t) / len
        // A little wander, and a narrower, fainter path in places.
        const along = phase + (k + t / Math.max(len, 1e-3)) * 0.37
        const wob = Math.sin(along * 1.7) * 0.35 + Math.sin(along * 4.3) * 0.15
        const half = 0.45 + 0.2 * Math.sin(along * 0.9)
        const nx = -(e[1] - a[1]) / len, nz = (e[0] - a[0]) / len
        const cxw = x + nx * wob, czw = z + nz * wob
        const c0 = Math.floor((cxw - half - 1 - x0) / MARKS_RES), c1 = Math.ceil((cxw + half + 1 - x0) / MARKS_RES)
        const r0 = Math.floor((czw - half - 1 - z0) / MARKS_RES), r1 = Math.ceil((czw + half + 1 - z0) / MARKS_RES)
        for (let r = Math.max(0, r0); r <= Math.min(depth - 1, r1); r++) {
          for (let c = Math.max(0, c0); c <= Math.min(width - 1, c1); c++) {
            const d = Math.hypot(x0 + (c + 0.5) * MARKS_RES - cxw, z0 + (r + 0.5) * MARKS_RES - czw)
            const v = Math.max(0, 1 - Math.max(0, d - half) / 0.9)
            const i = r * width + c
            wear[i] = Math.max(wear[i], v)
          }
        }
      }
    }
  }
  // Grid-level usage brightens shared routes.
  for (let r = 0; r < depth; r++) {
    for (let c = 0; c < width; c++) {
      const i = r * width + c
      if (!wear[i]) continue
      const g = Math.floor((c * MARKS_RES) / STEP) + Math.floor((r * MARKS_RES) / STEP) * GW
      const u = Math.min(1, 0.55 + 0.15 * used[Math.min(g, used.length - 1)])
      data[i * 2] = Math.round(Math.min(1, wear[i] * u) * 255)
    }
  }
  // Bare soil from the sharp aerial, out in the open (roads, yards and the woods floor have their own look).
  if (hm.bare) {
    for (let r = 0; r < depth; r++) {
      for (let c = 0; c < width; c++) {
        const x = x0 + (c + 0.5) * MARKS_RES, z = z0 + (r + 0.5) * MARKS_RES
        const v = smooth(0.18, 0.5, sampleBare(hm, x, z))
        if (v <= 0) continue
        if ((sampleTreeCover(hm, x, z) ?? 0) > 0.45) continue
        const p: Vec2 = [x, z]
        if (layout.buildings.some((bd) => Math.hypot(x - bd.position[0], z - bd.position[1]) < 25)) continue
        if (layout.paths.some((path) => distToPolyline(p, path.points) < path.width / 2 + 2)) continue
        const i = (r * width + c) * 2
        data[i] = Math.max(data[i], Math.round(v * 0.85 * 255))
      }
    }
  }
  // Where a trail fords a creek: mud on both banks.
  const creeksWet = water.creeks
  for (const pts of trails) {
    for (let k = 0; k < pts.length; k += 3) {
      const p = pts[k]
      for (const cw of creeksWet) {
        if (cw.points.length < 2) continue
        if (distToPolyline(p, cw.points) < 3) { mud.push({ at: p, r: 4.5 }); break }
      }
    }
  }
  // Paint mud with ragged edges.
  for (const m of mud) {
    const c0 = Math.floor((m.at[0] - m.r * 1.5 - x0) / MARKS_RES), c1 = Math.ceil((m.at[0] + m.r * 1.5 - x0) / MARKS_RES)
    const r0 = Math.floor((m.at[1] - m.r * 1.5 - z0) / MARKS_RES), r1 = Math.ceil((m.at[1] + m.r * 1.5 - z0) / MARKS_RES)
    const seed = rng() * 6.28
    for (let r = Math.max(0, r0); r <= Math.min(depth - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(width - 1, c1); c++) {
        const dx = x0 + (c + 0.5) * MARKS_RES - m.at[0], dz = z0 + (r + 0.5) * MARKS_RES - m.at[1]
        const a = Math.atan2(dz, dx)
        const rr = m.r * (1 + 0.22 * Math.sin(a * 3 + seed) + 0.12 * Math.sin(a * 7 - seed * 2))
        const v = Math.max(0, Math.min(1, (rr - Math.hypot(dx, dz)) / (m.r * 0.45)))
        const i = (r * width + c) * 2 + 1
        data[i] = Math.max(data[i], Math.round(v * 255))
      }
    }
  }
  return { x0, z0, width, depth, data, trails, mud }
}
