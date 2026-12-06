/**
 * Traces the west bluff's rock face from the 1 m lidar crop (data/lidar-1m-west-bluff.*) and writes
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
const meta: CropMeta = JSON.parse(readFileSync('data/lidar-1m-west-bluff.json', 'utf8'))
const terrain = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const raw = readFileSync('data/lidar-1m-west-bluff.bin')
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

// 1. The rock band: cells steeper than 50 deg; keep the biggest connected piece (the west bluff).
const STEEP = 50
const steep = new Uint8Array(W * D)
for (let i = 1; i < D - 1; i++) for (let j = 1; j < W - 1; j++) if (slope(x0 + j, z0 + i) > STEEP) steep[i * W + j] = 1
const label = new Int32Array(W * D).fill(-1)
let best: number[] = []
for (let k = 0; k < W * D; k++) {
  if (!steep[k] || label[k] >= 0) continue
  const comp: number[] = [k], stack = [k]
  label[k] = k
  while (stack.length) {
    const c = stack.pop()!, ci = Math.floor(c / W), cj = c % W
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const ii = ci + a, jj = cj + b
      if (ii < 0 || jj < 0 || ii >= D || jj >= W) continue
      const n = ii * W + jj
      if (steep[n] && label[n] < 0) { label[n] = k; comp.push(n); stack.push(n) }
    }
  }
  if (comp.length > best.length) best = comp
}
const band = best.map((k) => ({ x: x0 + (k % W), z: z0 + Math.floor(k / W), used: false }))

// 2. Walk the band from its north-west end, a station every ~2 m.
let cur = band.reduce((a, b) => (b.x + b.z * 0.4 < a.x + a.z * 0.4 ? b : a))
const centre: { x: number; z: number }[] = []
for (let guard = 0; guard < 2000; guard++) {
  const near = band.filter((p) => !p.used && Math.hypot(p.x - cur.x, p.z - cur.z) < 3.2)
  if (!near.length) {
    // Small gaps (a gully, a ledge less than 50 deg): hop to the nearest unused cell within 14 m.
    const next = band.filter((p) => !p.used).sort((a, b) => Math.hypot(a.x - cur.x, a.z - cur.z) - Math.hypot(b.x - cur.x, b.z - cur.z))[0]
    if (!next || Math.hypot(next.x - cur.x, next.z - cur.z) > 14) break
    cur = next
    continue
  }
  near.forEach((p) => (p.used = true))
  const cx = near.reduce((s, p) => s + p.x, 0) / near.length, cz = near.reduce((s, p) => s + p.z, 0) / near.length
  centre.push({ x: cx, z: cz })
  // Step on: the unused band cell 2-4 m away that keeps going the same way.
  const prev = centre[centre.length - 2]
  const dir = prev ? [cx - prev.x, cz - prev.z] : [0, 0]
  const ahead = band.filter((p) => !p.used && Math.hypot(p.x - cx, p.z - cz) < 6)
    .sort((a, b) => score(b) - score(a))[0]
  function score(p: { x: number; z: number }) { return (p.x - cx) * dir[0] + (p.z - cz) * dir[1] - Math.abs(Math.hypot(p.x - cx, p.z - cz) - 3) }
  if (!ahead) continue
  cur = { x: ahead.x, z: ahead.z, used: false }
}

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

let length = 0
for (let i = 1; i < stations.length; i++) length += Math.hypot(stations[i].x - stations[i - 1].x, stations[i].z - stations[i - 1].z)
const out = {
  note: 'Generated by scripts/bluff-faces.ts from data/lidar-1m-west-bluff.*. Do not edit by hand.',
  source: meta.source,
  faces: [{ id: 'west', name: 'West bluff', length: Math.round(length), stations }],
}
writeFileSync('src/world/bluffFaces.json', JSON.stringify(out))
const hs = stations.map((s) => s.height).sort((a, b) => a - b)
console.log(`west bluff: ${stations.length} stations over ${Math.round(length)} m; face height median ${hs[hs.length >> 1]} m, max ${hs[hs.length - 1]} m`)
console.log(`ends: (${stations[0].x}, ${stations[0].z}) to (${stations[stations.length - 1].x}, ${stations[stations.length - 1].z})`)
