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
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { PlayerMotor, type MotorInput } from '../src/player/motor.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { TRAMPOLINES, BOUNCE, matTop, trampolineFx } from '../src/world/trampolines.ts'
import { newAir, canStartFlip, startFlip, startSeatDrop, stepTrick, landTrick, Streak, type AssistLevel, type TrickInput } from '../src/games/trampoline/tricks.ts'

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
treeSpots(hm)
bluffRocks(hm)
stretchBluffs(hm)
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

// A pump pressed a moment after leaving the mat still pumps (once), and can't start a flip then.
{
  bounce(m, 4)
  let i = 0
  while (!(m.bouncing && m.vel.y > 0 && m.time - m.lastBounceAt < 0.03) && i++ < 400) { m.step(dt, none); world.step() }
  const before = m.vel.y
  check(!m.lastPumped && !canStartFlip(newAir(), m.vel.y, 10, m.time - m.lastBounceAt, m.lastPumped), 'a press just after an unpumped landing is a late pump, not a flip')
  check(canStartFlip(newAir(), m.vel.y, 10, m.time - m.lastBounceAt, true), 'the same quick press after a pumped landing still flips')
  m.step(dt, { ...none, jump: true }); world.step()
  const after = m.vel.y
  m.step(dt, { ...none, jump: true }); world.step()
  check(after > before + BOUNCE.kick * 0.8 && m.vel.y < after, `a late pump adds the kick once (${before.toFixed(1)} -> ${after.toFixed(1)} -> ${m.vel.y.toFixed(1)} m/s)`)
  check(canStartFlip(newAir(), 6, 10, BOUNCE.late + 0.05, false), 'later on the way up a press starts a flip as before')
  bounce(m, 8)
}

// C stops on the next landing and stays put until you jump.
m.stopBounce = true
bounce(m, 3)
check(!m.bouncing && m.grounded && Math.abs(m.pos.y - top) < 0.1, `C stops you on the mat (y ${(m.pos.y - top).toFixed(2)} above mat, grounded ${m.grounded})`)
m.step(dt, { ...none, jump: true }); world.step()
a = bounce(m, 3)
check(m.bouncing || a.length > 0, 'jumping again starts bouncing')

// The next landing's outcome comes from how the body lands: a flop bounces low, a wobble lower than clean.
a = bounce(m, 4, { pump: 0.1 })
/** Height of the next bounce after the current one, metres above the mat. */
function nextBounceHeight(mm: PlayerMotor) {
  const n = trampolineFx.count
  while (trampolineFx.count === n) { mm.step(dt, none); world.step() }
  let peak = 0
  while (mm.vel.y > 0) { mm.step(dt, none); world.step(); peak = Math.max(peak, mm.pos.y - top) }
  return peak
}
m.landing = { scale: 1, speed: 4 }
let hb = nextBounceHeight(m)
check(Math.abs(hb - 16 / 44) < 0.1, `a flop bounces at 4 m/s (${hb.toFixed(2)} m)`)
bounce(m, 4, { pump: 0.1 })
const clean = nextBounceHeight(m)
m.landing = { scale: 0.75, speed: null }
hb = nextBounceHeight(m)
check(hb < clean * 0.75, `a wobbly landing bounces lower (${hb.toFixed(2)} m after ${clean.toFixed(2)} m)`)
// Holding the stick outward while bouncing: the soft wall keeps you on the mat.
for (let i = 0; i < 4 / dt; i++) {
  m.step(dt, { ...none, wishX: 1 }); world.step()
}
const out = Math.hypot(m.pos.x - t.x, m.pos.z - t.z)
check(m.bouncing && out < t.radius, `can't bounce off the edge (${out.toFixed(2)} m from centre)`)
m.stopBounce = true
bounce(m, 3)
for (let i = 0; i < 3 / dt; i++) { m.step(dt, { ...none, wishX: 1 }); world.step() }
check(Math.hypot(m.pos.x - t.x, m.pos.z - t.z) > t.radius, 'after stopping, you can walk off')

// Stopping with a flop pending forgets it: the next bounce from the mat is a normal one.
{
  const s = new PlayerMotor(R, world, hm, new THREE.Vector3(t.x, top + 0.5, t.z))
  bounce(s, 3)
  s.landing = { scale: 1, speed: 4 }
  s.stopBounce = true
  bounce(s, 3)
  s.step(dt, { ...none, jump: true }); world.step()
  const h = nextBounceHeight(s)
  check(h > 16 / 44 + 0.1, `after stopping mid-flop, the next bounce is not a flop (${h.toFixed(2)} m)`)
  // Respawning or fast travel while bouncing takes you there, not back to the mat.
  bounce(s, 2)
  const away = new THREE.Vector3(t.x + 30, sampleHeight(hm, t.x + 30, t.z) + 0.3, t.z)
  s.teleport(away)
  for (let i = 0; i < 30; i++) { s.step(dt, none); world.step() }
  check(!s.bouncing && Math.abs(s.pos.x - away.x) < 0.5, `teleporting while bouncing lands you at the target (x ${(s.pos.x - t.x).toFixed(1)} m from the mat)`)
  s.collider.setEnabled(false)
}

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

// ---- Tricks (pure maths): one bounce of `air` seconds, flip pressed at takeoff ----
function flight(airTime: number, level: AssistLevel, opts: { dir?: 1 | -1; tuckFor?: number; twistFor?: number; seat?: boolean }) {
  const air = newAir()
  const vy = (airTime * 22) / 2
  if (opts.seat) startSeatDrop(air)
  else if (opts.dir) startFlip(air, opts.dir, vy)
  const h = 1 / 240
  for (let t = 0; t < airTime; t += h) {
    const inp: TrickInput = { tuck: t < (opts.tuckFor ?? 0), twist: t < (opts.twistFor ?? 0) ? 1 : 0 }
    stepTrick(air, h, inp, level)
  }
  return landTrick(air, level)
}
let tr = flight(1.0, 'normal', { dir: 1, tuckFor: 0.3 })
check(tr.name === 'Front flip' && tr.grade === 'clean', `Normal: tuck 0.3 s then let go spots a clean front flip (${tr.name}, ${tr.grade})`)
tr = flight(1.0, 'normal', { dir: -1, tuckFor: 1.0 })
check(tr.name === 'Double back' && tr.grade === 'clean', `Normal: tuck held for a 1 s bounce is a double (${tr.name}, ${tr.grade})`)
tr = flight(0.8, 'normal', { dir: 1, tuckFor: 0.8 })
check(tr.grade === 'flop', `Normal: tuck held too long on a 0.8 s bounce over-rotates to a flop (${tr.grade})`)
tr = flight(0.6, 'normal', { dir: 1, tuckFor: 0.05 })
check(tr.grade !== 'clean', `Normal: letting go at once on a short bounce can't come round (${tr.grade})`)
tr = flight(1.41, 'normal', { dir: 1, tuckFor: 1.41 })
check(tr.grade === 'flop', `no triples: a full tuck at the top bounce is a flop (${tr.name}, ${tr.grade})`)
tr = flight(0.8, 'little', { dir: 1, tuckFor: 0.8 })
check(tr.name === 'Front flip' && tr.grade === 'clean', `Little bouncer: any flip lands clean (${tr.name}, ${tr.grade})`)
tr = flight(0.8, 'normal', { twistFor: 0.2 })
check(tr.name === 'Half turn' && tr.grade === 'clean', `a short twist finishes as a half turn (${tr.name}, ${tr.grade})`)
tr = flight(1.2, 'normal', { dir: -1, tuckFor: 0.25, twistFor: 0.55 })
check(tr.name === 'Full' && tr.grade === 'clean', `back flip + full twist is a Full (${tr.name}, ${tr.grade})`)
tr = flight(1.0, 'normal', { dir: 1, tuckFor: 0.25, twistFor: 0.2 })
check(tr.name === 'Twisty flip (Barani)', `front flip + half twist is a Barani (${tr.name})`)
tr = flight(0.8, 'pro', { seat: true })
check(tr.name === 'Seat drop' && tr.points === 30, `seat drop (${tr.name}, ${tr.points})`)

const sk = new Streak()
const front = { name: 'Front flip', grade: 'clean' as const, dir: 1 as const, flips: 1, halfTwists: 0, seat: false, points: 100 }
const back = { ...front, name: 'Back flip', dir: -1 as const, points: 120 }
const p1 = sk.land(front, 0), p2 = sk.land(front, 0), p3 = sk.land(front, 0)
check(p1 === 100 && p2 === 63 && p3 === 0, `streak: repeats score half then nothing, multiplier grows (${p1}, ${p2}, ${p3})`)
const p4 = sk.land(back, 0)
check(p4 === Math.round(120 * 1.75), `streak: a new trick scores with the x1.75 multiplier (${p4})`)
sk.land({ ...front, grade: 'wobbly' }, 0)
check(sk.mult === 1, 'streak: a wobbly landing resets the multiplier')

console.log(failed ? `${failed} failed` : 'all passed')
if (failed) process.exitCode = 1
