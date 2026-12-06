import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { decodeHeights, sampleHeight, slopeDegrees } from '../src/terrain/heightmap.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { prepareWater, waterLevelAt } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
const trees = treeSpots(hm); const rocks = bluffRocks(hm).matrices.map(m => new THREE.Vector3().setFromMatrixPosition(m))
prepareWater(hm)
const obstacles = [...trees.map(t => [t.x, t.z, 1.9]), ...rocks.map(r => [r.x, r.z, 2.2])]
const out: string[] = []
for (let z = -900; z < 900; z += 4) for (let x = -900; x < 900; x += 4) {
  if (slopeDegrees(hm, x, z, 2) < 42) continue
  const gx = sampleHeight(hm, x + 2, z) - sampleHeight(hm, x - 2, z), gz = sampleHeight(hm, x, z + 2) - sampleHeight(hm, x, z - 2)
  const l = Math.hypot(gx, gz); const ux = gx / l, uz = gz / l // uphill
  // foot: walk downhill until slope < 20
  let fx = x, fz = z, k = 0
  while (slopeDegrees(hm, fx, fz, 2) > 20 && k < 30) { fx -= ux; fz -= uz; k++ }
  if (k >= 30) continue
  let ok = true
  for (let d = -25; d <= 10 && ok; d += 1) {
    const px = fx + ux * d, pz = fz + uz * d
    if (d < 0 && slopeDegrees(hm, px, pz, 2) > 14) ok = false
    if (waterLevelAt(px, pz) > -Infinity) ok = false
    for (const [ox, oz, r] of obstacles) if (Math.hypot(ox - px, oz - pz) < r) { ok = false; break }
  }
  if (!ok) continue
  const rise = sampleHeight(hm, fx + ux * 20, fz + uz * 20) - sampleHeight(hm, fx, fz)
  if (rise < 8) continue
  const yaw = Math.atan2(-ux, -uz) // heading facing uphill (forward = -sin,-cos)
  out.push(`${fx.toFixed(1)},${fz.toFixed(1)} heading ${(yaw * 180 / Math.PI).toFixed(1)} rise20 ${rise.toFixed(1)}`)
}
console.log(out.length, out.slice(0, 30).join('\n'))
