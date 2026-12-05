/**
 * Re-projects a Web Mercator aerial mosaic (stitched USGS Imagery tiles) onto
 * the terrain tile, and derives a tree-cover map from it.
 *
 *   npm run aerial -- --in data/usgs-aerial-z16-x15717-y25716-7x6.jpg
 *
 * The tile zoom and top-left tile index are read from the file name
 * (…-z{zoom}-x{x0}-y{y0}-…), or pass --z --x0 --y0.
 *
 * Writes:
 *   public/terrain/aerial.jpg   2048² photo aligned to the heightmap (north up)
 *   public/terrain/trees.bin    Uint8 tree cover 0-255 on a grid (size in meta.json -> treeGrid)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import jpeg from 'jpeg-js'
import type { HeightmapMeta } from '../src/terrain/heightmap.ts'
import { utmToLonLat } from '../src/world/geo.ts'

const { values } = parseArgs({
  options: {
    in: { type: 'string' },
    z: { type: 'string' },
    x0: { type: 'string' },
    y0: { type: 'string' },
    out: { type: 'string', default: '2048' },
    'tree-grid': { type: 'string', default: '600' },
  },
})
if (!values.in) throw new Error('--in is required')
const name = values.in
const z = Number(values.z ?? name.match(/-z(\d+)/)?.[1])
const x0 = Number(values.x0 ?? name.match(/-x(\d+)/)?.[1])
const y0 = Number(values.y0 ?? name.match(/-y(\d+)/)?.[1])
if (![z, x0, y0].every(Number.isFinite)) throw new Error('Could not read z/x0/y0 from the file name; pass --z --x0 --y0')

const metaPath = resolve(import.meta.dirname, '../public/terrain/meta.json')
const meta: HeightmapMeta & { treeGrid?: number } = JSON.parse(readFileSync(metaPath, 'utf8'))
const o = meta.origin
if (!o?.easting || !o.northing || !o.utmZone) throw new Error('meta.json has no UTM origin')

const src = jpeg.decode(readFileSync(resolve(name)), { useTArray: true, maxMemoryUsageInMB: 1024 })
const n = 2 ** z
const toPixel = (lon: number, lat: number) => {
  const r = (lat * Math.PI) / 180
  const px = ((lon + 180) / 360) * n * 256 - x0 * 256
  const py = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n * 256 - y0 * 256
  return [px, py]
}
const sample = (px: number, py: number, out: number[]) => {
  const x = Math.min(Math.max(px, 0), src.width - 1.001)
  const y = Math.min(Math.max(py, 0), src.height - 1.001)
  const xi = Math.floor(x), yi = Math.floor(y), tx = x - xi, ty = y - yi
  for (let ch = 0; ch < 3; ch++) {
    const at = (xx: number, yy: number) => src.data[(yy * src.width + xx) * 4 + ch]
    out[ch] = (at(xi, yi) * (1 - tx) + at(xi + 1, yi) * tx) * (1 - ty) + (at(xi, yi + 1) * (1 - tx) + at(xi + 1, yi + 1) * tx) * ty
  }
}
/** Game meters -> mosaic pixel. */
const gameToPixel = (x: number, zz: number) => {
  const { lon, lat } = utmToLonLat(o.easting! + x, o.northing! - zz, o.utmZone!)
  return toPixel(lon, lat)
}

// 1. Aerial texture.
const OUT = Number(values.out)
const img = new Uint8Array(OUT * OUT * 4)
const px: number[] = [0, 0, 0]
let outside = 0
for (let r = 0; r < OUT; r++) {
  for (let c = 0; c < OUT; c++) {
    const x = -meta.sizeX / 2 + ((c + 0.5) / OUT) * meta.sizeX
    const zz = -meta.sizeZ / 2 + ((r + 0.5) / OUT) * meta.sizeZ
    const [sx, sy] = gameToPixel(x, zz)
    if (sx < 0 || sy < 0 || sx > src.width || sy > src.height) outside++
    sample(sx, sy, px)
    const i = (r * OUT + c) * 4
    img[i] = px[0]; img[i + 1] = px[1]; img[i + 2] = px[2]; img[i + 3] = 255
  }
}
const outDir = resolve(import.meta.dirname, '../public/terrain')
writeFileSync(resolve(outDir, 'aerial.jpg'), jpeg.encode({ data: img, width: OUT, height: OUT }, 88).data)
if (outside) console.warn(`Warning: ${outside} pixels fell outside the mosaic (edge-clamped)`)

// 2. Tree cover: trees are darker and greener than pasture, and textured.
const G = Number(values['tree-grid'])
const cover = new Uint8Array(G * G)
const cellM = meta.sizeX / G
for (let r = 0; r < G; r++) {
  for (let c = 0; c < G; c++) {
    let score = 0, k = 0, lumSum = 0, lumSq = 0
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
      const x = -meta.sizeX / 2 + (c + (sx + 0.5) / 3) * cellM
      const zz = -meta.sizeZ / 2 + (r + (sy + 0.5) / 3) * cellM
      const [qx, qy] = gameToPixel(x, zz)
      sample(qx, qy, px)
      const [R, Gr, B] = px
      const lum = 0.299 * R + 0.587 * Gr + 0.114 * B
      lumSum += lum; lumSq += lum * lum; k++
      // Dark, saturated-green pixels look like canopy; bright or brown ones like grass/soil.
      const green = Gr - (R + B) / 2
      score += (lum < 95 ? 1 : lum < 120 ? 0.5 : 0) * (green > -4 ? 1 : 0.4)
    }
    const mean = lumSum / k
    const variance = lumSq / k - mean * mean
    const textured = Math.min(variance / 120, 1)
    cover[r * G + c] = Math.round(Math.min(1, (score / k) * (0.6 + 0.4 * textured)) * 255)
  }
}
writeFileSync(resolve(outDir, 'trees.bin'), Buffer.from(cover.buffer))
meta.treeGrid = G
writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n')
const forested = cover.reduce((s, v) => s + (v > 127 ? 1 : 0), 0) / cover.length
console.log(`Wrote aerial.jpg (${OUT}²) and trees.bin (${G}², ${(forested * 100).toFixed(0)}% tree cover)`)
