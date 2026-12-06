/**
 * Heightmap format shared by the build scripts and the game.
 *
 * public/terrain/meta.json   -> HeightmapMeta
 * public/terrain/heights.bin -> Uint16 little-endian, row-major,
 *                               row 0 is the north edge (z = -sizeZ/2),
 *                               column 0 is the west edge (x = -sizeX/2).
 *
 * Elevation in meters = minHeight + (value / 65535) * (maxHeight - minHeight).
 * In the game, y = elevation - baseHeight so the lowest point sits near y = 0.
 */

import { loadCedarGrid, type CedarGrid } from '../world/treeKinds'

export interface HeightmapMeta {
  /** Samples along x (west -> east). */
  width: number
  /** Samples along z (north -> south). */
  depth: number
  /** Real-world extent in meters. */
  sizeX: number
  sizeZ: number
  minHeight: number
  maxHeight: number
  /** Subtracted from every elevation so the scene sits near y = 0. */
  baseHeight: number
  /** Where the data came from, e.g. "placeholder" or "USGS 3DEP 1m". */
  source: string
  /** Real-world reference for the tile centre, when known. */
  /** Resolution of trees.bin (cells per side), written by scripts/aerial-to-texture.ts. */
  treeGrid?: number
  /** Resolution of ground.bin (cells per side), written by scripts/aerial-to-texture.ts. */
  groundGrid?: number
  /** bare.bin: bare soil 0-255 from the sharp aerial on its own grid (scripts/sharp-trees.ts). */
  bare?: { x0: number; z0: number; cell: number; width: number; depth: number }
  /** creekbed.bin: wet creek bed and gravel bars from the 2019 leaf-off aerial (scripts/leafoff-creeks.ts). */
  creekbed?: { x0: number; z0: number; cell: number; width: number; depth: number }
  origin?: { lat?: number; lon?: number; crs?: string; utmZone?: number; easting?: number; northing?: number }
}

export interface Heightmap {
  meta: HeightmapMeta
  /** Game-space heights (meters, already minus baseHeight), row-major. */
  heights: Float32Array
  /** Tree cover 0-1 from the aerial photo, row-major treeGrid², when available. */
  treeCover?: Float32Array
  /** URL of the aerial photo draped on the terrain, when available. */
  aerialUrl?: string
  /** ground.bin: RGBA bytes, groundGrid². RGB = open-ground colour from the photo, A = bare ground. */
  ground?: Uint8Array
  /** bare.bin bytes (meta.bare grid): bare soil seen in the sharp aerial, 0-255. */
  bare?: Uint8Array
  /** creekbed.bin bytes (meta.creekbed grid), two per cell: wet bed, gravel bar, 0-255. */
  creekbed?: Uint8Array
  /** cedar.bin (src/world/treeKinds.ts): chance a tree here is a cedar, from a leaf-off aerial. */
  cedar?: CedarGrid
}

export function decodeHeights(meta: HeightmapMeta, raw: Uint16Array): Float32Array {
  const out = new Float32Array(raw.length)
  const range = meta.maxHeight - meta.minHeight
  for (let i = 0; i < raw.length; i++) {
    out[i] = meta.minHeight + (raw[i] / 65535) * range - meta.baseHeight
  }
  return out
}

export function encodeHeights(elevations: Float32Array): { raw: Uint16Array; min: number; max: number } {
  let min = Infinity
  let max = -Infinity
  for (const h of elevations) {
    if (h < min) min = h
    if (h > max) max = h
  }
  const range = Math.max(max - min, 1e-6)
  const raw = new Uint16Array(elevations.length)
  for (let i = 0; i < elevations.length; i++) {
    raw[i] = Math.round(((elevations[i] - min) / range) * 65535)
  }
  return { raw, min, max }
}

/** Bilinear height lookup in game space. Outside the tile it clamps to the edge. */
export function sampleHeight(hm: Heightmap, x: number, z: number): number {
  const { width, depth, sizeX, sizeZ } = hm.meta
  const fx = ((x + sizeX / 2) / sizeX) * (width - 1)
  const fz = ((z + sizeZ / 2) / sizeZ) * (depth - 1)
  const cx = Math.min(Math.max(fx, 0), width - 1.0001)
  const cz = Math.min(Math.max(fz, 0), depth - 1.0001)
  const x0 = Math.floor(cx)
  const z0 = Math.floor(cz)
  const tx = cx - x0
  const tz = cz - z0
  const h = hm.heights
  const i = z0 * width + x0
  const a = h[i]
  const b = h[i + 1]
  const c = h[i + width]
  const d = h[i + width + 1]
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz
}

/** Surface normal y-component (1 = flat, 0 = vertical) via central differences. */
export function sampleSlope(hm: Heightmap, x: number, z: number, step = 2): number {
  const dx = sampleHeight(hm, x + step, z) - sampleHeight(hm, x - step, z)
  const dz = sampleHeight(hm, x, z + step) - sampleHeight(hm, x, z - step)
  const nx = -dx / (2 * step)
  const nz = -dz / (2 * step)
  return 1 / Math.sqrt(nx * nx + 1 + nz * nz)
}

export async function loadHeightmap(baseUrl = `${import.meta.env.BASE_URL}terrain/`): Promise<Heightmap> {
  const meta: HeightmapMeta = await (await fetch(`${baseUrl}meta.json`)).json()
  const buf = await (await fetch(`${baseUrl}heights.bin`)).arrayBuffer()
  const raw = new Uint16Array(buf)
  if (raw.length !== meta.width * meta.depth) {
    throw new Error(`heights.bin has ${raw.length} samples, expected ${meta.width * meta.depth}`)
  }
  const hm: Heightmap = { meta, heights: decodeHeights(meta, raw) }

  // Optional layers from scripts/aerial-to-texture.ts.
  if (meta.treeGrid) {
    const res = await fetch(`${baseUrl}trees.bin`)
    if (res.ok) {
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.length === meta.treeGrid * meta.treeGrid) hm.treeCover = Float32Array.from(bytes, (v) => v / 255)
    }
    hm.aerialUrl = `${baseUrl}aerial.jpg`
  }
  if (meta.groundGrid) {
    const res = await fetch(`${baseUrl}ground.bin`)
    if (res.ok) {
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.length === meta.groundGrid * meta.groundGrid * 4) hm.ground = bytes
    }
  }
  if (meta.bare) {
    const res = await fetch(`${baseUrl}bare.bin`)
    if (res.ok) {
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.length === meta.bare.width * meta.bare.depth) hm.bare = bytes
    }
  }
  hm.cedar = await loadCedarGrid(baseUrl)
  if (meta.creekbed) {
    const res = await fetch(`${baseUrl}creekbed.bin`)
    if (res.ok) {
      const bytes = new Uint8Array(await res.arrayBuffer())
      if (bytes.length === meta.creekbed.width * meta.creekbed.depth * 2) hm.creekbed = bytes
    }
  }
  return hm
}

/** Bare soil 0-1 from the sharp aerial at a game position (bilinear), 0 without bare.bin. */
export function sampleBare(hm: Heightmap, x: number, z: number): number {
  const b = hm.meta.bare, d = hm.bare
  if (!d || !b) return 0
  const fx = (x - b.x0) / b.cell - 0.5, fz = (z - b.z0) / b.cell - 0.5
  if (fx < 0 || fz < 0 || fx >= b.width - 1 || fz >= b.depth - 1) return 0
  const c = Math.floor(fx), r = Math.floor(fz), tx = fx - c, tz = fz - r
  const at = (cc: number, rr: number) => d[rr * b.width + cc]
  return ((at(c, r) * (1 - tx) + at(c + 1, r) * tx) * (1 - tz) + (at(c, r + 1) * (1 - tx) + at(c + 1, r + 1) * tx) * tz) / 255
}

/** Wet creek bed and gravel bar shares 0-1 seen in the 2019 leaf-off aerial (bilinear); zeros without creekbed.bin. */
export function sampleCreekBed(hm: Heightmap, x: number, z: number): { bed: number; bar: number } {
  const b = hm.meta.creekbed, d = hm.creekbed
  if (!d || !b) return { bed: 0, bar: 0 }
  const fx = (x - b.x0) / b.cell - 0.5, fz = (z - b.z0) / b.cell - 0.5
  if (fx < 0 || fz < 0 || fx >= b.width - 1 || fz >= b.depth - 1) return { bed: 0, bar: 0 }
  const c = Math.floor(fx), r = Math.floor(fz), tx = fx - c, tz = fz - r
  const at = (cc: number, rr: number, k: number) => d[(rr * b.width + cc) * 2 + k]
  const bl = (k: number) => ((at(c, r, k) * (1 - tx) + at(c + 1, r, k) * tx) * (1 - tz) + (at(c, r + 1, k) * (1 - tx) + at(c + 1, r + 1, k) * tx) * tz) / 255
  return { bed: bl(0), bar: bl(1) }
}

/** Tree cover 0-1 at a game position (nearest cell), or undefined without aerial data. */
export function sampleTreeCover(hm: Heightmap, x: number, z: number): number | undefined {
  const g = hm.meta.treeGrid
  if (!hm.treeCover || !g) return undefined
  const c = Math.floor(((x + hm.meta.sizeX / 2) / hm.meta.sizeX) * g)
  const r = Math.floor(((z + hm.meta.sizeZ / 2) / hm.meta.sizeZ) * g)
  if (c < 0 || r < 0 || c >= g || r >= g) return 0
  return hm.treeCover[r * g + c]
}

/**
 * The aerial photo's open-ground colour (sRGB bytes, smoothed, filled in under
 * trees) and bare-ground score 0-1 at a game position, bilinear. Undefined without ground.bin.
 */
export function sampleGround(hm: Heightmap, x: number, z: number, out: number[]): boolean {
  const g = hm.meta.groundGrid
  if (!hm.ground || !g) return false
  const fx = Math.min(g - 1.001, Math.max(0, ((x + hm.meta.sizeX / 2) / hm.meta.sizeX) * g - 0.5))
  const fz = Math.min(g - 1.001, Math.max(0, ((z + hm.meta.sizeZ / 2) / hm.meta.sizeZ) * g - 0.5))
  const c = Math.floor(fx), r = Math.floor(fz), tx = fx - c, tz = fz - r
  const d = hm.ground
  for (let k = 0; k < 4; k++) {
    const at = (cc: number, rr: number) => d[(rr * g + cc) * 4 + k]
    out[k] = ((at(c, r) * (1 - tx) + at(c + 1, r) * tx) * (1 - tz) + (at(c, r + 1) * (1 - tx) + at(c + 1, r + 1) * tx) * tz) / (k === 3 ? 255 : 1)
  }
  return true
}

/** Slope angle in degrees. */
export function slopeDegrees(hm: Heightmap, x: number, z: number, step = 3): number {
  return (Math.acos(sampleSlope(hm, x, z, step)) * 180) / Math.PI
}
