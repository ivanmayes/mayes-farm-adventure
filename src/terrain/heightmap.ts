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
  return hm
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

/** Slope angle in degrees. */
export function slopeDegrees(hm: Heightmap, x: number, z: number, step = 3): number {
  return (Math.acos(sampleSlope(hm, x, z, step)) * 180) / Math.PI
}
