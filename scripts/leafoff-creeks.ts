/**
 * Creek bed and gravel bars from the 2019 leaf-off aerial (data/leafoff-2019-0.4m.jpg,
 * Google Earth historical imagery 2019-04-15, see scripts/leafoff/rectify.py). With the
 * leaves off, the channel shows through the trees that hide it in the summer photos.
 *
 *   npm run creeks:leafoff
 *
 * Writes public/terrain/creekbed.bin on the bare.bin grid (2 m, meta.creekbed), two bytes
 * per cell: [0] share of the cell that is wet creek bed, [1] share that is a dry gravel bar.
 *
 *   wet bed     blue-grey and smooth: B - R > 5, B >= G - 7, 50 < lum < 150, 5x5 lum sd < 14;
 *               opened once, blobs over 24 m², within 20 m of a creek that holds water
 *               (so ponds don't count).
 *   gravel bar  pale and grey-tan next to the bed (within 6 m): lum > 92, sat < 0.28,
 *               G - R < 6 (not grass), R >= B - 4 (not water); opened once.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import jpeg from 'jpeg-js'
import type { HeightmapMeta } from '../src/terrain/heightmap.ts'

const root = resolve(import.meta.dirname, '..')
const metaPath = resolve(root, 'public/terrain/meta.json')
const meta: HeightmapMeta = JSON.parse(readFileSync(metaPath, 'utf8'))
const mos = JSON.parse(readFileSync(resolve(root, 'data/leafoff-2019-0.4m.json'), 'utf8')) as {
  res: number; x0: number; z0: number; width: number; height: number
}
const img = jpeg.decode(readFileSync(resolve(root, 'data/leafoff-2019-0.4m.jpg')), { useTArray: true, maxMemoryUsageInMB: 2048 })
if (img.width !== mos.width || img.height !== mos.height) throw new Error('mosaic size does not match its json')
const W = img.width, H = img.height, N = W * H
const creeks = JSON.parse(readFileSync(resolve(root, 'src/world/creeks.json'), 'utf8')) as { points: [number, number][]; flow: number[] }[]
const WATER_FLOW = 900_000 // layout.ts CREEK_WATER_FLOW

const lum = new Float32Array(N)
for (let i = 0; i < N; i++) lum[i] = (img.data[i * 4] + img.data[i * 4 + 1] + img.data[i * 4 + 2]) / 3

// 5x5 local standard deviation of brightness, from summed-area tables.
const S1 = new Float64Array((W + 1) * (H + 1)), S2 = new Float64Array((W + 1) * (H + 1))
for (let y = 0; y < H; y++) {
  let a = 0, b = 0
  for (let x = 0; x < W; x++) {
    const v = lum[y * W + x]
    a += v; b += v * v
    S1[(y + 1) * (W + 1) + x + 1] = S1[y * (W + 1) + x + 1] + a
    S2[(y + 1) * (W + 1) + x + 1] = S2[y * (W + 1) + x + 1] + b
  }
}
const boxSum = (S: Float64Array, x0: number, y0: number, x1: number, y1: number) =>
  S[y1 * (W + 1) + x1] - S[y0 * (W + 1) + x1] - S[y1 * (W + 1) + x0] + S[y0 * (W + 1) + x0]

// Distance (px) to the nearest creek that holds water, coarse: only cells within 20 m qualify.
const nearCreek = new Uint8Array(N)
const R20 = 20 / mos.res
for (const c of creeks) {
  for (let i = 0; i < c.points.length - 1; i++) {
    if (Math.max(c.flow[i], c.flow[i + 1]) < WATER_FLOW) continue
    const [ax, az] = c.points[i], [bx, bz] = c.points[i + 1]
    const len = Math.hypot(bx - ax, bz - az), steps = Math.ceil(len / 2)
    for (let s = 0; s <= steps; s++) {
      const px = (ax + ((bx - ax) * s) / steps - mos.x0) / mos.res, pz = (az + ((bz - az) * s) / steps - mos.z0) / mos.res
      for (let y = Math.max(0, Math.floor(pz - R20)); y <= Math.min(H - 1, Math.ceil(pz + R20)); y++) {
        for (let x = Math.max(0, Math.floor(px - R20)); x <= Math.min(W - 1, Math.ceil(px + R20)); x++) {
          if ((x - px) ** 2 + (y - pz) ** 2 <= R20 * R20) nearCreek[y * W + x] = 1
        }
      }
    }
  }
}

const water = new Uint8Array(N)
for (let y = 2; y < H - 2; y++) {
  for (let x = 2; x < W - 2; x++) {
    const i = y * W + x
    if (!nearCreek[i]) continue
    const R = img.data[i * 4], G = img.data[i * 4 + 1], B = img.data[i * 4 + 2], L = lum[i]
    if (!(B - R > 5 && B >= G - 7 && L > 50 && L < 150)) continue
    const m = boxSum(S1, x - 2, y - 2, x + 3, y + 3) / 25, m2 = boxSum(S2, x - 2, y - 2, x + 3, y + 3) / 25
    if (Math.sqrt(Math.max(0, m2 - m * m)) < 14) water[i] = 1
  }
}

/** 3x3 erosion then dilation. */
function open(m: Uint8Array) {
  const e = new Uint8Array(N), o = new Uint8Array(N)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    let all = 1
    for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) if (!m[(y + dy) * W + x + dx]) { all = 0; break }
    e[y * W + x] = all
  }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (!e[y * W + x]) continue
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) o[(y + dy) * W + x + dx] = 1
  }
  return o
}

// Wet bed: opened, then only blobs over 150 px (24 m²).
const opened = open(water)
const bed = new Uint8Array(N)
{
  const seen = new Uint8Array(N), stack: number[] = [], blob: number[] = []
  for (let s = 0; s < N; s++) {
    if (!opened[s] || seen[s]) continue
    blob.length = 0; stack.push(s); seen[s] = 1
    while (stack.length) {
      const i = stack.pop()!
      blob.push(i)
      const x = i % W
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (j < 0 || j >= N || seen[j] || !opened[j]) continue
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === W - 1)) continue
        seen[j] = 1; stack.push(j)
      }
    }
    if (blob.length > 150) for (const i of blob) bed[i] = 1
  }
}

// Within 6 m of the bed (chamfer distance in px).
const dist = new Float32Array(N).fill(1e9)
for (let i = 0; i < N; i++) if (bed[i]) dist[i] = 0
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x
  if (x > 0) dist[i] = Math.min(dist[i], dist[i - 1] + 1)
  if (y > 0) dist[i] = Math.min(dist[i], dist[i - W] + 1, x > 0 ? dist[i - W - 1] + 1.414 : 1e9, x < W - 1 ? dist[i - W + 1] + 1.414 : 1e9)
}
for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
  const i = y * W + x
  if (x < W - 1) dist[i] = Math.min(dist[i], dist[i + 1] + 1)
  if (y < H - 1) dist[i] = Math.min(dist[i], dist[i + W] + 1, x < W - 1 ? dist[i + W + 1] + 1.414 : 1e9, x > 0 ? dist[i + W - 1] + 1.414 : 1e9)
}
const barRaw = new Uint8Array(N)
for (let i = 0; i < N; i++) {
  if (bed[i] || dist[i] >= 6 / mos.res) continue
  const R = img.data[i * 4], G = img.data[i * 4 + 1], B = img.data[i * 4 + 2]
  const mx = Math.max(R, G, B), mn = Math.min(R, G, B)
  if (lum[i] > 92 && (mx - mn) / (mx + 1) < 0.28 && G - R < 6 && R >= B - 4) barRaw[i] = 1
}
const bar = open(barRaw)

// Down to the bare.bin grid (2 m).
const g = meta.bare
if (!g || g.x0 !== mos.x0 || g.z0 !== mos.z0) throw new Error('run npm run trees:sharp first (meta.bare grid)')
const bn = Math.round(g.cell / mos.res)
const out = new Uint8Array(g.width * g.depth * 2)
let wetM2 = 0, barM2 = 0
for (let r = 0; r < g.depth; r++) for (let c = 0; c < g.width; c++) {
  let sb = 0, sg = 0
  for (let j = r * bn; j < (r + 1) * bn; j++) for (let i = c * bn; i < (c + 1) * bn; i++) { sb += bed[j * W + i]; sg += bar[j * W + i] }
  out[(r * g.width + c) * 2] = Math.round((sb / (bn * bn)) * 255)
  out[(r * g.width + c) * 2 + 1] = Math.round((sg / (bn * bn)) * 255)
  wetM2 += sb * mos.res ** 2; barM2 += sg * mos.res ** 2
}
writeFileSync(resolve(root, 'public/terrain/creekbed.bin'), Buffer.from(out.buffer))
meta.creekbed = { x0: g.x0, z0: g.z0, cell: g.cell, width: g.width, depth: g.depth }
writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n')
console.log(`creekbed.bin: ${Math.round(wetM2)} m² wet bed, ${Math.round(barM2)} m² gravel bars`)
