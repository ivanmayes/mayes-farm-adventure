/**
 * Headless check of the character controller against the real farm data:
 * jogging speed, jump height, swimming in the house pond, the barn wall,
 * a bluff face, flying over it and landing, and walking through forest.
 *   npm run check:character
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight, slopeDegrees } from '../src/terrain/heightmap.ts'
import { prepareWater, getWater, waterLevelAt } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { PlayerMotor, type MotorInput } from '../src/player/motor.ts'
import { layout } from '../src/world/layout.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { creekFeatures } from '../src/world/creekFeatures.ts'

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
// Same order as App.tsx: scatter on the survey terrain, then carve the ponds.
treeSpots(hm)
bluffRocks(hm)
stretchBluffs(hm)
prepareWater(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
let t0 = performance.now()
const sw = buildStaticColliders(R, world, hm)
console.log('colliders', sw.counts, (performance.now() - t0).toFixed(0), 'ms')
world.step()

const none: MotorInput = { wishX: 0, wishZ: 0, up: false, down: false, sprint: false, jump: false, toggleFly: false, analog: false }
const run = (m: PlayerMotor, secs: number, inp: Partial<MotorInput>, once: Partial<MotorInput> = {}) => {
  const dt = 1 / 60
  for (let i = 0; i < secs * 60; i++) { m.step(dt, { ...none, ...inp, ...(i === 0 ? once : {}) }); world.step() }
}
const fmt = (m: PlayerMotor) => `pos ${m.pos.x.toFixed(1)},${m.pos.y.toFixed(2)},${m.pos.z.toFixed(1)} ground ${sampleHeight(hm, m.pos.x, m.pos.z).toFixed(2)} grounded=${m.grounded} swim=${m.swimming} fly=${m.flying} depth=${m.waterDepth.toFixed(2)}`

const spawn = (x: number, z: number) => new PlayerMotor(R, world, hm, new THREE.Vector3(x, sampleHeight(hm, x, z) + 0.5, z))

// 1. settle + jog west
let m = spawn(-230, -600)
run(m, 1, {}); console.log('settled', fmt(m))
const start = m.pos.clone(); run(m, 3, { wishX: -1 }); console.log('jog 3s west moved', m.pos.distanceTo(start).toFixed(1), fmt(m))
// 2. jump height
let y0 = m.pos.y, maxY = y0; for (let i = 0; i < 60; i++) { m.step(1/60, { ...none, jump: i === 0 }); world.step(); maxY = Math.max(maxY, m.pos.y) } console.log('jump height', (maxY - y0).toFixed(2))
// 3. swim in house pond
const hp = getWater().ponds[0]; console.log('house pond level', hp.level.toFixed(2), 'center ground', sampleHeight(hm, hp.center[0], hp.center[1]).toFixed(2))
m.teleport(new THREE.Vector3(hp.center[0] + 25, 0, hp.center[1])); run(m, 0.5, {})
for (let i = 0; i < 8; i++) { run(m, 1, { wishX: -1 }); console.log('toward pond', fmt(m)) }
// 4. building: walk into the barn from the east side
const barn = layout.buildings.find(b => b.id === 'barn')!
m.teleport(new THREE.Vector3(barn.position[0] + 30, 0, barn.position[1])); run(m, 0.3, {})
run(m, 10, { wishX: -1 }); console.log('after walking into barn', fmt(m), 'dist to barn center', Math.hypot(m.pos.x - barn.position[0], m.pos.z - barn.position[1]).toFixed(1))
// 5. bluff: find a steep spot inside the boundary and walk uphill into it
let found: [number, number] | null = null
for (let z = -1000; z < 1000 && !found; z += 6) for (let x = -1000; x < 1000; x += 6) { if (slopeDegrees(hm, x, z) > 45) { found = [x, z]; break } }
if (found) {
  const [bx, bz] = found
  const gx = sampleHeight(hm, bx + 2, bz) - sampleHeight(hm, bx - 2, bz), gz = sampleHeight(hm, bx, bz + 2) - sampleHeight(hm, bx, bz - 2)
  const gl = Math.hypot(gx, gz); const ux = gx / gl, uz = gz / gl // uphill dir
  m.teleport(new THREE.Vector3(bx - ux * 25, 0, bz - uz * 25)); run(m, 0.3, {})
  const yStart = m.pos.y
  run(m, 12, { wishX: ux, wishZ: uz, sprint: true }); console.log('bluff at', found, 'climbed', (m.pos.y - yStart).toFixed(1), 'm; top of face', (sampleHeight(hm, bx + ux * 15, bz + uz * 15) - yStart).toFixed(1), fmt(m), 'slope here', slopeDegrees(hm, m.pos.x, m.pos.z).toFixed(0))
  run(m, 3, { wishX: ux, wishZ: uz }, { jump: true }); console.log('after jump spam', fmt(m))
  // fly over it
  run(m, 2, { up: true }, { toggleFly: true }); console.log('flying up', fmt(m))
  run(m, 4, { wishX: ux, wishZ: uz }); console.log('flying over', fmt(m))
  run(m, 6, { down: true }); console.log('landing', fmt(m))
}
// 6. trees: walk through a forest outside boundary
m.teleport(new THREE.Vector3(-1000, 0, 0)); run(m, 0.3, {}); const f0 = m.pos.clone()
run(m, 20, { wishX: 1 }); const forestMoved = m.pos.distanceTo(f0); console.log('forest 20s east moved', forestMoved.toFixed(1), 'of 84 expected (trees deflect)')
// 7. farm props: run west into the feed bin (r 1.6 at 118, -548)
m.teleport(new THREE.Vector3(130, 0, -548)); run(m, 0.3, {})
run(m, 4, { wishX: -1 }); console.log('feed bin: stopped at', m.pos.x.toFixed(2), m.pos.z.toFixed(2), 'distance from bin centre', Math.hypot(m.pos.x - 118, m.pos.z + 548).toFixed(2), '(should be >= 1.9)')

// 8. streamed colliders (what the game uses): only trees and rocks near the player exist, and
// they still stop you. Walk the same forest line in a world of streamed colliders: the trees
// must hold you back about as much as with every collider built (contact order differs, so the
// paths aren't identical), and only a small share of them may be live.
{
  const world2 = new R.World({ x: 0, y: -9.81, z: 0 })
  const sw2 = buildStaticColliders(R, world2, hm, { stream: true })
  const m2 = new PlayerMotor(R, world2, hm, new THREE.Vector3(-1000, sampleHeight(hm, -1000, 0) + 0.5, 0))
  for (let i = 0; i < 18; i++) { sw2.streamAround([m2.pos]); m2.step(1 / 60, none); world2.step() }
  const g0 = m2.pos.clone()
  for (let i = 0; i < 20 * 60; i++) { sw2.streamAround([m2.pos]); m2.step(1 / 60, { ...none, wishX: 1 }); world2.step() }
  const moved = m2.pos.distanceTo(g0), full = forestMoved
  const live = sw2.streamed(), all = (sw.counts.tree ?? 0) + (sw.counts.rock ?? 0)
  console.log(`streamed: ${live} of ${all} trees and rocks live; forest walk moved ${moved.toFixed(1)} m (all colliders: ${full.toFixed(1)} m, open ground ~84)`)
  if (moved > 78 || Math.abs(moved - full) > 12 || live > all / 20) { console.log('FAIL streamed colliders do not hold you back like the full set'); process.exitCode = 1 }
}

// 9. stepping stones across the creek: walk the line of stones from bank to bank and stay dry.
{
  const st = creekFeatures(hm).stones
  const a = st[0], z = st[st.length - 1]
  const ux = (z.x - a.x), uz = (z.z - a.z), ul = Math.hypot(ux, uz)
  const m3 = spawn(a.x - (ux / ul) * 1.5, a.z - (uz / ul) * 1.5)
  run(m3, 0.5, {})
  let deepest = 0, swam = false
  const dt = 1 / 60
  for (let i = 0; i < (ul + 3) / 2.5 * 60 && Math.hypot(m3.pos.x - a.x, m3.pos.z - a.z) < ul + 1.2; i++) {
    m3.step(dt, { ...none, wishX: ux / ul, wishZ: uz / ul }); world.step()
    deepest = Math.max(deepest, m3.waterDepth); swam ||= m3.swimming
  }
  const crossed = Math.hypot(m3.pos.x - a.x, m3.pos.z - a.z)
  console.log(`stepping stones: ${st.length} stones over ${ul.toFixed(1)} m; walked ${crossed.toFixed(1)} m, deepest water ${deepest.toFixed(2)} m, swam=${swam}`, fmt(m3))
  if (swam || deepest > 0.1 || crossed < ul) { console.log('FAIL stepping stones do not carry you across dry'); process.exitCode = 1 }
}
