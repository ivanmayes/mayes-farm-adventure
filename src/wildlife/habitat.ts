/**
 * Habitat grid for wildlife, baked once at load from data the game already has:
 * tree cover (trees.bin), slope, ponds and creeks (after prepareWater), buildings
 * and the farm boundary. 8 m cells over the whole terrain tile.
 *
 * Every cell gets a class (woods, edge, open, yard, creek side, pond shore, bluff,
 * water) plus distances to woods, open ground, creeks, ponds and buildings, so a
 * species' liking for a cell is a few comparisons (species.ts).
 *
 * Pure data: no React, no scene objects, so tools/check-wildlife.ts runs it in Node.
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, sampleTreeCover, slopeDegrees } from '../terrain/heightmap'
import { layout } from '../world/layout'
import { getWater, waterLevelAt } from '../world/water'

export const CELL = 8

export const Cls = { None: 0, Woods: 1, Edge: 2, Open: 3, Yard: 4, Creek: 5, Pond: 6, Bluff: 7, Water: 8 } as const
export type ClsId = (typeof Cls)[keyof typeof Cls]
export const CLASS_NAMES = ['none', 'woods', 'edge', 'open', 'yard', 'creek', 'pond', 'bluff', 'water'] as const

/** Slope (degrees) past which a cell is a bluff face nothing walks on. */
export const BLUFF_SLOPE = 30
/** Steepest ground a grazing animal stands on. */
export const FLAT_SLOPE = 22
/** Drainage lines with at least this catchment count as creek corridors (wet or dry). */
const CREEK_CORRIDOR_FLOW = 150_000
/** Wildlife lives within this distance of the farm boundary. */
const ZONE_MARGIN = 120

export interface Habitat {
  /** Cells per side. */
  n: number
  /** Half the tile size, metres: cell (c, r) has its centre at (-half + (c + .5) * CELL, -half + (r + .5) * CELL). */
  half: number
  cls: Uint8Array
  cover: Float32Array
  slope: Float32Array
  /** 1 where the cell centre is water (pond or wet creek). */
  water: Uint8Array
  /** 1 under a building and a few metres round it. */
  pad: Uint8Array
  /** 1 inside the farm boundary. */
  inside: Uint8Array
  /** 1 within ZONE_MARGIN of the farm: where wildlife lives. */
  zone: Uint8Array
  /** Distances in metres. */
  dWoods: Float32Array
  dOpen: Float32Array
  dCreek: Float32Array
  dPond: Float32Array
  dBld: Float32Array
  /** How long the bake took, ms. */
  bakeMs: number
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** Two-pass chamfer distance transform (3-4 weights), in metres, from cells where seed[i] = 1. */
export function chamfer(seed: Uint8Array, n: number, cell = CELL): Float32Array {
  const d = new Float32Array(n * n)
  const BIG = 1e9
  for (let i = 0; i < d.length; i++) d[i] = seed[i] ? 0 : BIG
  const a = cell, b = cell * Math.SQRT2
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const i = r * n + c
      let v = d[i]
      if (c > 0) v = Math.min(v, d[i - 1] + a)
      if (r > 0) {
        v = Math.min(v, d[i - n] + a)
        if (c > 0) v = Math.min(v, d[i - n - 1] + b)
        if (c < n - 1) v = Math.min(v, d[i - n + 1] + b)
      }
      d[i] = v
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    for (let c = n - 1; c >= 0; c--) {
      const i = r * n + c
      let v = d[i]
      if (c < n - 1) v = Math.min(v, d[i + 1] + a)
      if (r < n - 1) {
        v = Math.min(v, d[i + n] + a)
        if (c < n - 1) v = Math.min(v, d[i + n + 1] + b)
        if (c > 0) v = Math.min(v, d[i + n - 1] + b)
      }
      d[i] = v
    }
  }
  return d
}

export function bakeHabitat(hm: Heightmap): Habitat {
  const t0 = now()
  const half = hm.meta.sizeX / 2
  const n = Math.round(hm.meta.sizeX / CELL)
  const N = n * n
  const cx = (c: number) => -half + (c + 0.5) * CELL
  const cover = new Float32Array(N)
  const slope = new Float32Array(N)
  const water = new Uint8Array(N)
  const pad = new Uint8Array(N)
  const inside = new Uint8Array(N)
  const creekSeed = new Uint8Array(N)
  const pondSeed = new Uint8Array(N)
  const bldSeed = new Uint8Array(N)

  // Boundary test by scanline: one row of crossings per cell row, not a polygon test per cell.
  const poly = layout.boundary
  for (let r = 0; r < n; r++) {
    const z = cx(r)
    const xs: number[] = []
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j]
      if (zi > z !== zj > z) xs.push(((xj - xi) * (z - zi)) / (zj - zi) + xi)
    }
    xs.sort((p, q) => p - q)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] + half) / CELL - 0.5)), c1 = Math.min(n - 1, Math.floor((xs[k + 1] + half) / CELL - 0.5))
      for (let c = c0; c <= c1; c++) inside[r * n + c] = 1
    }
  }

  for (let r = 0; r < n; r++) {
    const z = cx(r)
    for (let c = 0; c < n; c++) {
      const x = cx(c), i = r * n + c
      // Mean of the four 4 m tree cells inside this 8 m cell.
      let cv = 0
      for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) cv += sampleTreeCover(hm, x + ox, z + oz) ?? 0
      cover[i] = cv / 4
      slope[i] = slopeDegrees(hm, x, z, 4)
      if (waterLevelAt(x, z) > sampleHeight(hm, x, z)) water[i] = 1
    }
  }

  // Creek corridors: drainage lines past a modest catchment, wet or dry, rasterised every 4 m.
  const mark = (seed: Uint8Array, x: number, z: number) => {
    const c = Math.floor((x + half) / CELL), r = Math.floor((z + half) / CELL)
    if (c >= 0 && r >= 0 && c < n && r < n) seed[r * n + c] = 1
  }
  for (const creek of layout.creeks) {
    const p = creek.points
    for (let k = 0; k + 1 < p.length; k++) {
      if (creek.flow[k] < CREEK_CORRIDOR_FLOW) continue
      const len = Math.hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1])
      for (let s = 0; s <= len; s += 4) {
        const t = len ? s / len : 0
        mark(creekSeed, p[k][0] + (p[k + 1][0] - p[k][0]) * t, p[k][1] + (p[k + 1][1] - p[k][1]) * t)
      }
    }
  }
  for (const p of getWater().ponds) {
    const rot = p.rotation ?? 0, cos = Math.cos(rot), sin = Math.sin(rot)
    const reach = Math.max(p.radius[0], p.radius[1])
    for (let z = p.center[1] - reach; z <= p.center[1] + reach; z += CELL / 2) {
      for (let x = p.center[0] - reach; x <= p.center[0] + reach; x += CELL / 2) {
        const ox = x - p.center[0], oz = z - p.center[1]
        const lx = ox * cos - oz * sin, lz = ox * sin + oz * cos
        if (Math.hypot(lx / p.radius[0], lz / p.radius[1]) < 1) mark(pondSeed, x, z)
      }
    }
    mark(pondSeed, p.center[0], p.center[1])
  }
  for (const b of layout.buildings) {
    mark(bldSeed, b.position[0], b.position[1])
    // Building pads: no animal stands on or right against a building.
    const r = 10 * (b.scale ?? 1)
    for (let z = -r; z <= r; z += CELL / 2) for (let x = -r; x <= r; x += CELL / 2) if (x * x + z * z <= r * r) mark(pad, b.position[0] + x, b.position[1] + z)
  }

  const woodsSeed = new Uint8Array(N), openSeed = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    woodsSeed[i] = cover[i] > 0.45 ? 1 : 0
    openSeed[i] = cover[i] < 0.2 ? 1 : 0
  }
  const dWoods = chamfer(woodsSeed, n), dOpen = chamfer(openSeed, n)
  const dCreek = chamfer(creekSeed, n), dPond = chamfer(pondSeed, n), dBld = chamfer(bldSeed, n)
  const dFarm = chamfer(inside, n)

  const zone = new Uint8Array(N)
  const cls = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    zone[i] = dFarm[i] < ZONE_MARGIN ? 1 : 0
    if (!zone[i]) continue
    const woods = woodsSeed[i], open = openSeed[i]
    let k: number = Cls.Edge // scattered trees count as edge
    if (woods) k = dOpen[i] < 24 ? Cls.Edge : Cls.Woods
    else if (open) k = dWoods[i] < 20 ? Cls.Edge : Cls.Open
    if (dBld[i] < 90) k = Cls.Yard
    if (dCreek[i] < 22 && !pondSeed[i]) k = Cls.Creek
    if (dPond[i] < 25 && !pondSeed[i]) k = Cls.Pond
    if (slope[i] > BLUFF_SLOPE) k = Cls.Bluff
    if (water[i] || pondSeed[i]) k = Cls.Water
    cls[i] = k
  }

  return { n, half, cls, cover, slope, water, pad, inside, zone, dWoods, dOpen, dCreek, dPond, dBld, bakeMs: now() - t0 }
}

/** Index of the cell under (x, z), or -1 off the tile. */
export function cellAt(h: Habitat, x: number, z: number): number {
  const c = Math.floor((x + h.half) / CELL), r = Math.floor((z + h.half) / CELL)
  if (c < 0 || r < 0 || c >= h.n || r >= h.n) return -1
  return r * h.n + c
}

/** Centre of cell i. */
export function cellCentre(h: Habitat, i: number): [number, number] {
  return [-h.half + ((i % h.n) + 0.5) * CELL, -h.half + (Math.floor(i / h.n) + 0.5) * CELL]
}

/** Can a ground animal stand here? Not in water, on a bluff face, on a building pad or off the wildlife zone. */
export function walkable(h: Habitat, x: number, z: number): boolean {
  const i = cellAt(h, x, z)
  return i >= 0 && h.zone[i] === 1 && h.water[i] === 0 && h.pad[i] === 0 && h.slope[i] <= BLUFF_SLOPE
}

/** Unit vector downhill in distance-to-woods (towards cover), or [0, 0] in the woods. */
export function towardsWoods(h: Habitat, x: number, z: number): [number, number] {
  const i = cellAt(h, x, z)
  if (i < 0 || h.dWoods[i] === 0) return [0, 0]
  const c = i % h.n, r = Math.floor(i / h.n)
  const at = (cc: number, rr: number) => h.dWoods[Math.min(h.n - 1, Math.max(0, rr)) * h.n + Math.min(h.n - 1, Math.max(0, cc))]
  const gx = at(c + 1, r) - at(c - 1, r), gz = at(c, r + 1) - at(c, r - 1)
  const len = Math.hypot(gx, gz)
  return len ? [-gx / len, -gz / len] : [0, 0]
}
