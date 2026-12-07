/**
 * Traces the climbing bluff's rock face from the 1 m lidar crop (data/lidar-1m-climb-bluff.*) and writes
 * src/world/bluffFaces.json: a station every ~2 m along the face with its foot, its top edge, the
 * direction the face looks and the real face height. The climbing game (src/games/climbing) builds
 * its wall from it, and src/world/bluffStretch.ts raises the ground behind the top edge from it.
 *
 *   npm run bluff:faces
 *
 * The crop came from the free USGS 1 m DEM tile named in the .json (cut with numpy; any GIS tool
 * that writes float32 rows north to south works). The 2 m terrain in public/terrain is untouched.
 */
import { readFileSync, writeFileSync } from 'node:fs'

interface CropMeta { x0: number; z0: number; width: number; depth: number; cell: number; source: string }
// The climbing bluff (Ivan, 2026-12-07): the rock band in the woods north of the east pasture,
// pinned at 36 04'14.79"N 93 38'23.88"W (game ~520, 49). It moved off the west bluff so the views
// from the farm stay true; the west bluff is no longer stretched.
const CROP = 'data/lidar-1m-climb-bluff'
const meta: CropMeta = JSON.parse(readFileSync(`${CROP}.json`, 'utf8'))
const terrain = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const raw = readFileSync(`${CROP}.bin`)
const H = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
const { width: W, depth: D, x0, z0 } = meta
const BASE: number = terrain.baseHeight

// A light 3x3 blur so single noisy cells don't count as rock.
const S = new Float32Array(W * D)
for (let i = 0; i < D; i++) for (let j = 0; j < W; j++) {
  let sum = 0, n = 0
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const ii = i + a, jj = j + b
    if (ii < 0 || jj < 0 || ii >= D || jj >= W) continue
    sum += H[ii * W + jj]; n++
  }
  S[i * W + j] = sum / n
}
const h = (x: number, z: number) => {
  const fx = Math.min(Math.max(x - x0, 0), W - 1.001), fz = Math.min(Math.max(z - z0, 0), D - 1.001)
  const j = Math.floor(fx), i = Math.floor(fz), tx = fx - j, tz = fz - i
  const k = i * W + j
  return (S[k] * (1 - tx) + S[k + 1] * tx) * (1 - tz) + (S[k + W] * (1 - tx) + S[k + W + 1] * tx) * tz
}
const grad = (x: number, z: number, d = 1.5) => [(h(x + d, z) - h(x - d, z)) / (2 * d), (h(x, z + d) - h(x, z - d)) / (2 * d)] as const
const slope = (x: number, z: number) => (Math.atan(Math.hypot(...grad(x, z, 1))) * 180) / Math.PI

// 1. The rock band: cells steeper than 50 deg within BAND m of a hand-drawn guide line along the bluff
//    (north to south). The band splits and thins in places, so it is binned along the guide, not walked.
const STEEP = 50
const BAND = 12
const GUIDE: [number, number][] = [[465, -86], [470, -75], [486, -30], [508, 0], [521, 45], [534, 75], [545, 110], [553, 140], [570, 160], [592, 205]]
const GUIDE_S: number[] = [0]
for (let i = 1; i < GUIDE.length; i++) GUIDE_S.push(GUIDE_S[i - 1] + Math.hypot(GUIDE[i][0] - GUIDE[i - 1][0], GUIDE[i][1] - GUIDE[i - 1][1]))
/** Metres along the guide and distance from it. */
function onGuide(x: number, z: number) {
  let best = { s: 0, d: Infinity }
  for (let i = 0; i < GUIDE.length - 1; i++) {
    const [ax, az] = GUIDE[i], [bx, bz] = GUIDE[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2))
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t)
    if (d < best.d) best = { s: GUIDE_S[i] + t * Math.sqrt(l2), d }
  }
  return best
}

// 2. A station every 2 m along the guide: the middle of the rock cells in that slice.
const STEP = 2
const bins = new Map<number, { x: number; z: number; n: number }>()
for (let i = 1; i < D - 1; i++) for (let j = 1; j < W - 1; j++) {
  const x = x0 + j, z = z0 + i
  if (slope(x, z) <= STEEP) continue
  const g = onGuide(x, z)
  if (g.d > BAND) continue
  const k = Math.floor(g.s / STEP)
  const b = bins.get(k) ?? { x: 0, z: 0, n: 0 }
  b.x += x; b.z += z; b.n++
  bins.set(k, b)
}
const centre = [...bins.entries()].sort((a, b) => a[0] - b[0]).filter(([, b]) => b.n >= 1).map(([, b]) => ({ x: b.x / b.n, z: b.z / b.n }))

// 3. Smooth the line, then at each station find the face's foot and top along the fall line.
const sm = centre.map((_, i) => {
  let x = 0, z = 0, n = 0
  for (let k = Math.max(0, i - 2); k <= Math.min(centre.length - 1, i + 2); k++) { x += centre[k].x; z += centre[k].z; n++ }
  return { x: x / n, z: z / n }
})
const r1 = (v: number) => Math.round(v * 10) / 10
const r3 = (v: number) => Math.round(v * 1000) / 1000
const stations = sm.map((c) => {
  // Out of the hill (downhill), averaged over 6 m so a hold-sized bump doesn't swing it.
  let gx = 0, gz = 0
  for (let a = -3; a <= 3; a += 1.5) for (let b = -3; b <= 3; b += 1.5) { const g = grad(c.x + a, c.z + b); gx += g[0]; gz += g[1] }
  const l = Math.hypot(gx, gz) || 1
  const nx = -gx / l, nz = -gz / l
  // Foot: downhill until the ground is under 35 deg. Top: uphill the same way.
  let foot = 0, top = 0
  while (foot < 14 && slope(c.x + nx * foot, c.z + nz * foot) > 35) foot += 0.25
  while (top < 14 && slope(c.x - nx * top, c.z - nz * top) > 35) top += 0.25
  const fx = c.x + nx * foot, fz = c.z + nz * foot, tx = c.x - nx * top, tz = c.z - nz * top
  const fy = h(fx, fz) - BASE, ty = h(tx, tz) - BASE
  return { x: r1(c.x), z: r1(c.z), nx: r3(nx), nz: r3(nz), foot: [r1(fx), r1(fy), r1(fz)], top: [r1(tx), r1(ty), r1(tz)], height: r1(ty - fy) }
}).filter((s) => s.height > 2)
// The band bends sharply in places (a corner by the pin): smooth the facing over two stations each way so the
// wall doesn't twist. Foot and top stay where the lidar put them.
const nSm = stations.map((_, i) => {
  let x = 0, z = 0
  for (let k = Math.max(0, i - 2); k <= Math.min(stations.length - 1, i + 2); k++) { x += stations[k].nx; z += stations[k].nz }
  const l = Math.hypot(x, z) || 1
  return [r3(x / l), r3(z / l)]
})
stations.forEach((s, i) => { s.nx = nSm[i][0]; s.nz = nSm[i][1] })

let length = 0
for (let i = 1; i < stations.length; i++) length += Math.hypot(stations[i].x - stations[i - 1].x, stations[i].z - stations[i - 1].z)
const out = {
  note: `Generated by scripts/bluff-faces.ts from ${CROP}.*. Do not edit by hand.`,
  source: meta.source,
  faces: [{ id: 'climb', name: 'Climbing bluff', length: Math.round(length), stations }],
}
writeFileSync('src/world/bluffFaces.json', JSON.stringify(out))
const hs = stations.map((s) => s.height).sort((a, b) => a - b)
console.log(`climbing bluff: ${stations.length} stations over ${Math.round(length)} m; face height median ${hs[hs.length >> 1]} m, max ${hs[hs.length - 1]} m`)
console.log(`ends: (${stations[0].x}, ${stations[0].z}) to (${stations[stations.length - 1].x}, ${stations[stations.length - 1].z})`)
