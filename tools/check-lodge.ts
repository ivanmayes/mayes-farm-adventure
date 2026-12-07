/**
 * Headless check of the lodge house (scripts/blender/buildings/lodge.py) in the real farm:
 * nothing else stands inside it, and the character can walk in the front door and through
 * every inside door, using the colliders the Blender script wrote (world/lodgeColliders.json).
 *   npm run check:lodge
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { PlayerMotor, type MotorInput } from '../src/player/motor.ts'
import { layout } from '../src/world/layout.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { groundRadius, groundUnder } from '../src/scene/Buildings.tsx'
import { TRAMPOLINES } from '../src/world/trampolines.ts'
import { PLACES } from '../src/world/places.ts'
import { PARKED } from '../src/vehicles/specs.ts'
import { COOP } from '../src/world/chickens/coop.ts'
import lodge from '../src/world/lodgeColliders.json'

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
treeSpots(hm)
bluffRocks(hm)
stretchBluffs(hm)
levelBuildingPads(hm)
prepareWater(hm)

const house = layout.buildings.find((x) => x.id === 'house')!
const [hx, hz] = house.position
const cos = Math.cos(house.rotation), sin = Math.sin(house.rotation)
/** World -> the house's frame (x east, z south for rotation 0). */
const local = (x: number, z: number): [number, number] => {
  const dx = x - hx, dz = z - hz
  return [dx * cos - dz * sin, dx * sin + dz * cos]
}
const world = (u: number, v: number): [number, number] => [hx + u * cos + v * sin, hz - u * sin + v * cos]
const [ex0, ez0, ex1, ez1] = lodge.extent
/** Inside the walls of any part (main block, workshop wing, porch), grown by `pad` plus the roof overhang. */
const inside = (x: number, z: number, pad = 0) => {
  const [u, v] = local(x, z)
  const p = pad + 0.7
  return lodge.footprint.some(([x0, z0, x1, z1]) => u > x0 - p && u < x1 + p && v > z0 - p && v < z1 + p)
}

// 1. Nothing else inside the house (roof edges included).
const trees = treeSpots(hm).filter((t) => inside(t.x, t.z, 0.5))
check(trees.length === 0, `no trees inside the house (${trees.length})`)
for (const t of TRAMPOLINES) check(!inside(t.x, t.z, 2), `trampoline ${t.id} clear of the house`)
for (const p of PARKED) check(!inside(p.x, p.z, 3), `parked ${p.kind} clear of the house`)
check(!inside(COOP.position[0], COOP.position[1], 2), 'chicken coop clear of the house')
for (const p of PLACES) if (p.arrive) check(!inside(p.arrive[0], p.arrive[1], 1), `fast-travel arrival for ${p.id} is outside the house`)
for (const f of layout.fences) {
  let hit = false
  for (let i = 1; i < f.points.length && !hit; i++) {
    const [a, c] = [f.points[i - 1], f.points[i]]
    for (let t = 0; t <= 1; t += 0.02) if (inside(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, 0.3)) hit = true
  }
  check(!hit, `fence ${f.id} clear of the house`)
}
const floorY = groundUnder(hm, house, groundRadius(house)) + lodge.floor
let lowest = Infinity
for (let u = ex0; u <= ex1; u += 1) for (let v = ez0; v <= ez1; v += 1) {
  if (!inside(...world(u, v))) continue
  const [x, z] = world(u, v)
  lowest = Math.min(lowest, floorY - sampleHeight(hm, x, z))
}
check(lowest > -0.25, `ground stays under the floor all round the house (worst ${lowest.toFixed(2)} m)`)

// 2. Walk the rooms.
const rw = new R.World({ x: 0, y: -9.81, z: 0 })
const sw = buildStaticColliders(R, rw, hm)
console.log('colliders', sw.counts)
rw.step()
const none: MotorInput = { wishX: 0, wishZ: 0, up: false, down: false, sprint: false, jump: false, toggleFly: false, analog: false }

/** Walk from `from` through each waypoint (house frame); true if every one is reached in time. */
function walk(name: string, from: [number, number], via: [number, number][]) {
  const [sx, sz] = world(...from)
  const m = new PlayerMotor(R, rw, hm, new THREE.Vector3(sx, Math.max(sampleHeight(hm, sx, sz), floorY) + 0.6, sz))
  for (let i = 0; i < 30; i++) { m.step(1 / 60, none); rw.step() }
  for (const [u, v] of via) {
    const [tx, tz] = world(u, v)
    let reached = false
    for (let i = 0; i < 60 * 8 && !reached; i++) {
      const dx = tx - m.pos.x, dz = tz - m.pos.z, d = Math.hypot(dx, dz)
      if (d < 0.35) { reached = true; break }
      m.step(1 / 60, { ...none, wishX: dx / d, wishZ: dz / d }); rw.step()
    }
    if (!reached) {
      const [pu, pv] = local(m.pos.x, m.pos.z)
      check(false, `${name}: stuck before (${u}, ${v}) at (${pu.toFixed(2)}, ${pv.toFixed(2)}) y ${m.pos.y.toFixed(2)}`)
      return
    }
  }
  const [pu, pv] = local(m.pos.x, m.pos.z)
  check(Math.abs(m.pos.y - floorY) < 0.3 || name.includes('workshop') || name.includes('side door'),
    `${name}: walked through, ends at (${pu.toFixed(1)}, ${pv.toFixed(1)}) y ${(m.pos.y - floorY).toFixed(2)} above the floor`)
}

walk('front door to the bunk room', [-4.2, 14], [[-4.2, 11], [-4.2, 9.3], [-4.2, 7], [-3.6, 4.5], [-4.85, 3.4], [-4.85, 3.0], [-6.5, 3.0], [-7.0, 4.5]])
walk('hall to the yellow bath', [-3.0, 6], [[-4.85, 3.6], [-4.85, 1.2], [-6.3, 1.2], [-7.0, 1.6]])
walk('great room to the kitchen and mudroom, out the side door', [0, 4.5], [[0, 1], [0, -0.8], [-3.5, -2.0], [-4.9, -2.0], [-6.2, -2.0], [-7.5, -1.8], [-8.0, -1.8], [-11, -1.8]])
walk('master bedroom, bath, closet, toilet room', [2.5, 5], [[4.0, 4.0], [5.4, 4.0], [6.0, 3.4], [6.0, 1.6], [6.0, -1.2], [5.6, -1.6], [5.6, -2.8], [5.6, -1.6], [7.5, -1.6], [8.75, -1.8], [8.75, -3.0]])
walk('kitchen door to the workshop', [0, -1.0], [[-2.5, -3.0], [-2.5, -4.8], [-2.5, -7], [-4, -9]])
walk('mudroom door to the workshop', [-6.5, -2.0], [[-7.0, -3.4], [-7.0, -4.8], [-6.0, -7]])

console.log(failed ? `${failed} checks FAILED` : 'all lodge checks passed')
process.exitCode = failed ? 1 : 0
