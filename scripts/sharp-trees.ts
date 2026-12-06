/**
 * Tree cover from the sharp 0.4 m aerial mosaic (Google satellite screenshots
 * stitched to game coordinates, data/sharp-aerial-0.4m.jpg + .json).
 *
 *   npm run trees:sharp
 *
 * Also writes public/terrain/bare.bin (bare soil, 2 m, meta.bare).
 *
 * Rewrites public/terrain/trees.bin at a 2 m grid (meta.treeGrid = 1200). Inside
 * the mosaic each cell is the share of canopy pixels in its 5x5 block; outside it
 * (and in a 30 m band along its edge) the old, blurrier cover is upsampled and blended in.
 * Canopy pixel = dark and green, or dark but not black shadow: lum < 72 && (green > 6 || lum > 28).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import jpeg from 'jpeg-js'
import type { HeightmapMeta } from '../src/terrain/heightmap.ts'

const root = resolve(import.meta.dirname, '..')
const metaPath = resolve(root, 'public/terrain/meta.json')
const treesPath = resolve(root, 'public/terrain/trees.bin')
const meta: HeightmapMeta = JSON.parse(readFileSync(metaPath, 'utf8'))
const mos = JSON.parse(readFileSync(resolve(root, 'data/sharp-aerial-0.4m.json'), 'utf8')) as {
  res: number; x0: number; z0: number; width: number; height: number
}
const img = jpeg.decode(readFileSync(resolve(root, 'data/sharp-aerial-0.4m.jpg')), { useTArray: true, maxMemoryUsageInMB: 2048 })
if (img.width !== mos.width || img.height !== mos.height) throw new Error('mosaic size does not match its json')

// Canopy mask and bare-soil score (brown and bright: pond rims, gateways, feed spots), per mosaic pixel.
const mask = new Uint8Array(img.width * img.height)
const bareScore = new Float32Array(img.width * img.height)
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
for (let i = 0; i < mask.length; i++) {
  const R = img.data[i * 4], G = img.data[i * 4 + 1], B = img.data[i * 4 + 2]
  const lum = 0.299 * R + 0.587 * G + 0.114 * B
  mask[i] = lum < 72 && (G - (R + B) / 2 > 6 || lum > 28) ? 1 : 0
  bareScore[i] = clamp01((R - G + 2) / 14) * clamp01((lum - 95) / 30)
}

// The blurrier USGS-photo cover from scripts/aerial-to-texture.ts (600², saved so this script can be re-run), bilinear.
const oldG = 600
const oldBytes = readFileSync(resolve(root, 'data/usgs-tree-cover-600.bin'))
const oldAt = (x: number, z: number) => {
  if (!oldG || oldBytes.length !== oldG * oldG) return 0
  const fx = Math.min(oldG - 1.001, Math.max(0, ((x + meta.sizeX / 2) / meta.sizeX) * oldG - 0.5))
  const fz = Math.min(oldG - 1.001, Math.max(0, ((z + meta.sizeZ / 2) / meta.sizeZ) * oldG - 0.5))
  const c = Math.floor(fx), r = Math.floor(fz), tx = fx - c, tz = fz - r
  const at = (cc: number, rr: number) => oldBytes[rr * oldG + cc] / 255
  return (at(c, r) * (1 - tx) + at(c + 1, r) * tx) * (1 - tz) + (at(c, r + 1) * (1 - tx) + at(c + 1, r + 1) * tx) * tz
}

const G = 1200
const cell = meta.sizeX / G
const EDGE = 30
const raw = new Float32Array(G * G)
for (let r = 0; r < G; r++) {
  for (let c = 0; c < G; c++) {
    const x0 = -meta.sizeX / 2 + c * cell, z0 = -meta.sizeZ / 2 + r * cell
    const i0 = Math.round((x0 - mos.x0) / mos.res), j0 = Math.round((z0 - mos.z0) / mos.res)
    const n = Math.round(cell / mos.res)
    const old = oldAt(x0 + cell / 2, z0 + cell / 2)
    if (i0 < 0 || j0 < 0 || i0 + n > img.width || j0 + n > img.height) { raw[r * G + c] = old; continue }
    let sum = 0
    for (let j = j0; j < j0 + n; j++) for (let i = i0; i < i0 + n; i++) sum += mask[j * img.width + i]
    const sharp = sum / (n * n)
    const edge = Math.min(i0, j0, img.width - i0 - n, img.height - j0 - n) * mos.res
    const t = Math.min(1, edge / EDGE)
    raw[r * G + c] = sharp * t + old * (1 - t)
  }
}
// A light 3x3 blur so lone dark pixels (shadows, cattle) don't seed trees, and crowns read as round blobs.
const cover = new Uint8Array(G * G)
let forested = 0
for (let r = 0; r < G; r++) {
  for (let c = 0; c < G; c++) {
    let s = 0, w = 0
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc
      if (rr < 0 || cc < 0 || rr >= G || cc >= G) continue
      const k = dr === 0 && dc === 0 ? 4 : dr === 0 || dc === 0 ? 2 : 1
      s += raw[rr * G + cc] * k; w += k
    }
    const v = s / w
    cover[r * G + c] = Math.round(Math.min(1, v) * 255)
    if (v > 0.5) forested++
  }
}
writeFileSync(treesPath, Buffer.from(cover.buffer))

// Bare soil on a 2 m grid over the mosaic (bare.bin, meta.bare); ground marks paint it as worn dirt.
const BC = 2, bn = Math.round(BC / mos.res)
const bw = Math.floor(img.width / bn), bd = Math.floor(img.height / bn)
const bare = new Uint8Array(bw * bd)
for (let r = 0; r < bd; r++) for (let c = 0; c < bw; c++) {
  let s = 0
  for (let j = r * bn; j < (r + 1) * bn; j++) for (let i = c * bn; i < (c + 1) * bn; i++) s += bareScore[j * img.width + i]
  bare[r * bw + c] = Math.round(clamp01(s / (bn * bn)) * 255)
}
writeFileSync(resolve(root, 'public/terrain/bare.bin'), Buffer.from(bare.buffer))
meta.bare = { x0: mos.x0, z0: mos.z0, cell: BC, width: bw, depth: bd }

// Lone trees: small canopy blobs (12-160 m²) inside the mosaic. The 6 m scatter grid often misses a
// single crown, so each one gets a tree at its centre, sized by its area (src/world/loneTrees.ts).
const lone: [number, number, number][] = []
const seen = new Uint8Array(G * G)
const inMosaic = (c: number, r: number) => {
  const x = -meta.sizeX / 2 + (c + 0.5) * cell, z = -meta.sizeZ / 2 + (r + 0.5) * cell
  return x > mos.x0 + EDGE && z > mos.z0 + EDGE && x < mos.x0 + mos.width * mos.res - EDGE && z < mos.z0 + mos.height * mos.res - EDGE
}
for (let start = 0; start < G * G; start++) {
  if (seen[start] || cover[start] < 100) continue
  const stack = [start], cells: number[] = []
  seen[start] = 1
  while (stack.length && cells.length <= 60) {
    const k = stack.pop()!
    cells.push(k)
    const r = Math.floor(k / G), c = k % G
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc
      if (rr < 0 || cc < 0 || rr >= G || cc >= G) continue
      const kk = rr * G + cc
      if (!seen[kk] && cover[kk] >= 100) { seen[kk] = 1; stack.push(kk) }
    }
  }
  // Big blobs (woods, hedgerows) are left to the scatter grid; drain the rest of them unmarked-free.
  if (stack.length) { while (stack.length) { const k = stack.pop()!; const r = Math.floor(k / G), c = k % G; for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const rr = r + dr, cc = c + dc; if (rr < 0 || cc < 0 || rr >= G || cc >= G) continue; const kk = rr * G + cc; if (!seen[kk] && cover[kk] >= 100) { seen[kk] = 1; stack.push(kk) } } } continue }
  if (cells.length < 3 || cells.length > 40) continue
  let sx = 0, sz = 0, w = 0
  for (const k of cells) { const v = cover[k]; sx += (k % G) * v; sz += Math.floor(k / G) * v; w += v }
  const c = sx / w, r = sz / w
  if (!inMosaic(Math.round(c), Math.round(r))) continue
  const radius = Math.sqrt((cells.length * cell * cell) / Math.PI)
  const scale = Math.min(1.35, Math.max(0.8, 0.8 + ((radius - 2) / 5) * 0.55))
  lone.push([Math.round((-meta.sizeX / 2 + (c + 0.5) * cell) * 10) / 10, Math.round((-meta.sizeZ / 2 + (r + 0.5) * cell) * 10) / 10, Math.round(scale * 100) / 100])
}
writeFileSync(resolve(root, 'src/world/loneTrees.ts'),
  `// Generated by scripts/sharp-trees.ts from the sharp aerial mosaic: lone trees as [x, z, scale].\n` +
  `export const LONE_TREES: [number, number, number][] = ${JSON.stringify(lone)}\n`)
meta.treeGrid = G
writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n')
console.log(`Wrote trees.bin (${G}², ${((forested / (G * G)) * 100).toFixed(0)}% tree cover) and ${lone.length} lone trees from the sharp mosaic`)
