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
 *   public/terrain/ground.bin   RGBA bytes on a grid (meta.json -> groundGrid): RGB = the photo's
 *                               open-ground colour, smoothed and filled in under trees; A = bare
 *                               ground (gravel, dirt tracks, soil), bright and grey in the photo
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
    'ground-grid': { type: 'string', default: '1200' },
  },
})
if (!values.in) throw new Error('--in is required')
const name = values.in
const z = Number(values.z ?? name.match(/-z(\d+)/)?.[1])
const x0 = Number(values.x0 ?? name.match(/-x(\d+)/)?.[1])
const y0 = Number(values.y0 ?? name.match(/-y(\d+)/)?.[1])
if (![z, x0, y0].every(Number.isFinite)) throw new Error('Could not read z/x0/y0 from the file name; pass --z --x0 --y0')

const metaPath = resolve(import.meta.dirname, '../public/terrain/meta.json')
const meta: HeightmapMeta = JSON.parse(readFileSync(metaPath, 'utf8'))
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

// 3. Ground colour and bare ground, from the 2048² photo above.
const GG = Number(values['ground-grid'])
const per = OUT / GG
const gcol = new Float32Array(GG * GG * 3)
const bare = new Uint8Array(GG * GG)
const open = new Float32Array(GG * GG)
for (let r = 0; r < GG; r++) {
  for (let c = 0; c < GG; c++) {
    // Open ground only: dark pixels are canopy or shadow (thin tree rows slip past trees.bin).
    let R = 0, Gr = 0, B = 0, k = 0, wsum = 0, bareSum = 0
    for (let y = Math.floor(r * per); y < Math.ceil((r + 1) * per); y++) {
      for (let x = Math.floor(c * per); x < Math.ceil((c + 1) * per); x++) {
        const i = (Math.min(y, OUT - 1) * OUT + Math.min(x, OUT - 1)) * 4
        const pr = img[i], pg = img[i + 1], pb = img[i + 2]
        const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb
        const w = Math.min(1, Math.max(0, (lum - 100) / 25))
        R += pr * w; Gr += pg * w; B += pb * w; wsum += w; k++
        // Gravel, dirt tracks and bare soil: much brighter than pasture and nearly grey.
        const mx = Math.max(pr, pg, pb), mn = Math.min(pr, pg, pb)
        const sat = (mx - mn) / (mx + 1)
        bareSum += Math.min(1, Math.max(0, (lum - 160) / 25)) * Math.min(1, Math.max(0, (0.33 - sat) / 0.12))
      }
    }
    const o = (r * GG + c) * 3
    const ws = Math.max(wsum, 1e-3)
    gcol[o] = R / ws; gcol[o + 1] = Gr / ws; gcol[o + 2] = B / ws
    open[r * GG + c] = wsum / k
    bare[r * GG + c] = Math.round((bareSum / k) * 255)
  }
}
// Smooth the open-ground colour, ignoring trees and bare ground (normalized convolution),
// so field-scale patterns (hay vs grazed, dry knolls) stay and canopy colour doesn't leak in.
const weight = new Float32Array(GG * GG)
for (let r = 0; r < GG; r++) for (let c = 0; c < GG; c++) {
  const tc = cover[Math.floor((r / GG) * G) * G + Math.floor((c / GG) * G)] / 255
  weight[r * GG + c] = (1 - tc) ** 3 * open[r * GG + c] ** 2 * (1 - bare[r * GG + c] / 255)
}
/** Separable box blur, three passes (close to Gaussian), on `ch` interleaved channels. */
function blur(src: Float32Array, ch: number, radius: number) {
  let a = src.slice(), b = new Float32Array(src.length)
  for (let pass = 0; pass < 6; pass++) {
    const horiz = pass % 2 === 0
    for (let line = 0; line < GG; line++) {
      for (let k = 0; k < ch; k++) {
        let sum = 0
        const at = (t: number) => (horiz ? (line * GG + Math.min(GG - 1, Math.max(0, t))) : (Math.min(GG - 1, Math.max(0, t)) * GG + line)) * ch + k
        for (let t = -radius; t <= radius; t++) sum += a[at(t)]
        for (let t = 0; t < GG; t++) {
          b[at(t)] = sum / (2 * radius + 1)
          sum += a[at(t + radius + 1)] - a[at(t - radius)]
        }
      }
    }
    ;[a, b] = [b, a]
  }
  return a
}
const weighted = new Float32Array(GG * GG * 4)
for (let i = 0; i < GG * GG; i++) {
  const w = weight[i]
  weighted[i * 4] = gcol[i * 3] * w; weighted[i * 4 + 1] = gcol[i * 3 + 1] * w; weighted[i * 4 + 2] = gcol[i * 3 + 2] * w
  weighted[i * 4 + 3] = w
}
const fine = blur(weighted, 4, 2) // ~6 m
const wide = blur(weighted, 4, 12) // ~40 m, to fill in under the woods
const huge = blur(weighted, 4, 80) // ~250 m, for deep woods
const mean = [0, 0, 0]
let meanW = 0
for (let i = 0; i < GG * GG; i++) { for (let k = 0; k < 3; k++) mean[k] += weighted[i * 4 + k]; meanW += weighted[i * 4 + 3] }
const ground = new Uint8Array(GG * GG * 4)
for (let i = 0; i < GG * GG; i++) {
  // Blend from the finest smoothing that has enough open ground nearby to the coarser ones.
  const wf = fine[i * 4 + 3], ww = wide[i * 4 + 3], wh = huge[i * 4 + 3]
  const tf = Math.min(1, wf / 0.25), tw = Math.min(1, ww / 0.1), th = Math.min(1, wh / 0.02)
  for (let k = 0; k < 3; k++) {
    let v = mean[k] / meanW
    if (wh > 1e-6) v = (huge[i * 4 + k] / wh) * th + v * (1 - th)
    if (ww > 1e-6) v = (wide[i * 4 + k] / ww) * tw + v * (1 - tw)
    if (wf > 1e-6) v = (fine[i * 4 + k] / wf) * tf + v * (1 - tf)
    ground[i * 4 + k] = Math.round(Math.min(255, v))
  }
  ground[i * 4 + 3] = bare[i]
}
writeFileSync(resolve(outDir, 'ground.bin'), Buffer.from(ground.buffer))
meta.groundGrid = GG
writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n')
const forested = cover.reduce((s, v) => s + (v > 127 ? 1 : 0), 0) / cover.length
console.log(`Wrote aerial.jpg (${OUT}²), trees.bin (${G}², ${(forested * 100).toFixed(0)}% tree cover) and ground.bin (${GG}²)`)
