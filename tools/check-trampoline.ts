/**
 * Headless check of the trampoline bounce against the real farm data:
 * landing bounces you, pumping (jump just before landing) builds height up to
 * the cap, C stops you, and you can't walk under or through it.
 *   npm run check:trampoline
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { PlayerMotor, type MotorInput } from '../src/player/motor.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { TRAMPOLINES, BOUNCE, matTop } from '../src/world/trampolines.ts'

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
treeSpots(hm)
bluffRocks(hm)
prepareWater(hm)
levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
world.step()

const none: MotorInput = { wishX: 0, wishZ: 0, up: false, down: false, sprint: false, jump: false, toggleFly: false, analog: false }
const dt = 1 / 60
const t = TRAMPOLINES[0]
const top = matTop(hm, t)
let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }

/** Steps the motor; `pump` presses jump this many seconds before each landing. Returns apex heights above the mat. */
function bounce(m: PlayerMotor, secs: number, opts: { pump?: number; flipPress?: boolean } = {}) {
  const apexes: number[] = []
  let peak = -Infinity, wasUp = false
  for (let i = 0; i < secs / dt; i++) {
    // Time until we reach the mat at the current fall speed (v² + 2g h).
    const h = m.pos.y - top
    const vy = m.vel.y
    const tLand = vy < 0 ? (vy + Math.sqrt(vy * vy + 2 * 22 * Math.max(0, h))) / 22 : Infinity
    const jump = opts.pump !== undefined && vy < 0 && Math.abs(tLand - opts.pump) < dt / 2
    m.step(dt, { ...none, jump })
    world.step()
    peak = Math.max(peak, m.pos.y - top)
    const up = m.vel.y > 0
    if (wasUp && !up) { apexes.push(+peak.toFixed(2)); peak = -Infinity }
    wasUp = up
  }
  return apexes
}

const m = new PlayerMotor(R, world, hm, new THREE.Vector3(t.x, top + 0.5, t.z))
let a = bounce(m, 6)
console.log('idle apexes', a.slice(-4))
const idle = a.at(-1)!
check(m.bouncing && idle > 0.55 && idle < 1.0, `bounces on its own, ~0.7 m (${idle} m)`)

a = bounce(m, 14, { pump: 0.1 })
console.log('pumped apexes', a)
const top1 = Math.max(...a)
check(a[1] > a[0] && a[2] > a[1], 'each timed jump goes higher')
const cap = BOUNCE.max ** 2 / 44
check(top1 > cap - 0.5 && top1 < cap + 0.4, `tops out near ${cap.toFixed(1)} m (${top1} m)`)
check(Math.hypot(m.pos.x - t.x, m.pos.z - t.z) < t.radius, 'stays on the mat when bouncing straight up')

a = bounce(m, 8)
console.log('no pumping', a)
check(a.at(-1)! < idle + 0.3, `without pumping it dies back down (${a.at(-1)} m)`)

// C stops on the next landing and stays put until you jump.
m.stopBounce = true
bounce(m, 3)
check(!m.bouncing && m.grounded && Math.abs(m.pos.y - top) < 0.1, `C stops you on the mat (y ${(m.pos.y - top).toFixed(2)} above mat, grounded ${m.grounded})`)
m.step(dt, { ...none, jump: true }); world.step()
a = bounce(m, 3)
check(m.bouncing || a.length > 0, 'jumping again starts bouncing')

// Walking into the side: blocked by the frame, can't get under.
m.collider.setEnabled(false)
const w = new PlayerMotor(R, world, hm, new THREE.Vector3(t.x + 6, sampleHeight(hm, t.x + 6, t.z) + 0.3, t.z))
for (let i = 0; i < 4 / dt; i++) { w.step(dt, { ...none, wishX: -1 }); world.step() }
const d = Math.hypot(w.pos.x - t.x, w.pos.z - t.z)
check(d > t.radius && w.pos.y < top - 0.3, `walking into it stops at the frame (${d.toFixed(2)} m from centre)`)
// Each character test leaves its capsule behind: take the old ones out of the way.
m.collider.setEnabled(false)
w.collider.setEnabled(false)
// A running jump gets you on.
const j = new PlayerMotor(R, world, hm, new THREE.Vector3(t.x + 6, sampleHeight(hm, t.x + 6, t.z) + 0.3, t.z))
for (let i = 0; i < 2 / dt; i++) {
  const near = Math.hypot(j.pos.x - t.x, j.pos.z - t.z) < t.radius + 1.6
  j.step(dt, { ...none, wishX: near && j.pos.y < top - 0.2 ? -1 : (j.bouncing ? 0 : -1), jump: near && j.grounded }); world.step()
}
check(j.bouncing, 'a running jump gets you on and bouncing')

console.log(failed ? `${failed} failed` : 'all passed')
if (failed) process.exitCode = 1
