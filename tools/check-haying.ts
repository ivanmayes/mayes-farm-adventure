/**
 * Headless check of Bale Dash (src/games/haying/) on the real farm data and real physics:
 *   spots    the bales lie inside the traced north hay field, on flat dry open ground; the row by
 *            the hay shed, the start ring and the tractor's start are clear and flat
 *   spear    the tractor backs into every bale from 10 m out and picks it up before the spear stalls
 *            on the bale (each level's reach and aim), and misses when it's lined up wrong on Pro
 *   stack    a carried bale backed along the row drops into the next slot; a run on each level
 *            finishes, and bests are kept per level
 *   npm run check:haying            # everything
 *   npm run check:haying -- spots   # one part
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { existsSync, readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight, slopeDegrees, type Heightmap } from '../src/terrain/heightmap.ts'
import { prepareWater, waterLevelAt } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { performance: unknown }).performance ??= { now: () => Date.now() }

const { VehicleSim, NO_CONTROLS } = await import('../src/vehicles/sim.ts')
const { SPECS } = await import('../src/vehicles/specs.ts')
const { layout } = await import('../src/world/layout.ts')
const { fieldDistance } = await import('../src/world/geometry.ts')
const { BALES, SLOTS, RING, TRACTOR_START, RULES, SPEAR_TIP, BALE_R, axisOff } = await import('../src/games/haying/spots.ts')
const { registerBaleDash, hay, tickBaleDash, HAY_DIFFICULTY, hayRestart, tickHayFree, tickHayReturn } = await import('../src/games/haying/baleDash.ts')
const { juiceState } = await import('../src/games/fx.ts')
const { baleColliders } = await import('../src/games/haying/baleColliders.ts')
const act = await import('../src/games/activities.ts')
const { garage, driveHelp } = await import('../src/vehicles/garage.ts')
const { angleDiff } = await import('../src/games/race/courses.ts')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm: Heightmap = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
if (existsSync('public/terrain/trees.bin')) hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
if (existsSync('public/terrain/cedar.bin')) hm.cedar = new Uint8Array(readFileSync('public/terrain/cedar.bin'))
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
world.timestep = 1 / 60
const statics = buildStaticColliders(R, world, hm, { stream: true })
world.step()

const part = process.argv.slice(3)[0]
let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const r1 = (n: number) => Math.round(n * 10) / 10
const ball = new R.Ball(1)
const blockedAt = (x: number, z: number, y = 1.3) => (statics.streamAround([{ x, z }]), !!world.intersectionWithShape({ x, y: sampleHeight(hm, x, z) + y, z }, { x: 0, y: 0, z: 0, w: 1 }, ball,
  undefined, undefined, undefined, undefined, (c) => c.shapeType() !== R.ShapeType.HeightField))
const field = layout.fields.find((f) => f.id === 'north-hay')!

if (!part || part === 'spots') {
  console.log('\n== spots ==')
  check(!!field.outline && !field.bales, 'north hay field has its traced outline and scatters no bales of its own')
  for (const [i, s] of BALES.entries()) {
    const edge = -fieldDistance([s.x, s.z], field)
    check(edge > 8 && slopeDegrees(hm, s.x, s.z, 2) < 8 && waterLevelAt(s.x, s.z) === -Infinity && !blockedAt(s.x, s.z),
      `bale ${i} (${s.x}, ${s.z}): ${r1(edge)} m inside the field, slope ${r1(slopeDegrees(hm, s.x, s.z, 2))} deg, dry and open`)
  }
  for (const [i, s] of SLOTS.entries()) {
    const sl = slopeDegrees(hm, s.x, s.z, 2), bl = blockedAt(s.x, s.z, 2.4)
    check(sl < 12 && !bl, `row slot ${i} (${r1(s.x)}, ${r1(s.z)}): slope ${r1(sl)} deg${bl ? ', BLOCKED' : ', clear'}`)
  }
  check(!blockedAt(RING.x, RING.z) && slopeDegrees(hm, RING.x, RING.z, 2) < 10, `start ring (${RING.x}, ${RING.z}) clear, slope ${r1(slopeDegrees(hm, RING.x, RING.z, 2))}`)
  check(!blockedAt(TRACTOR_START.x, TRACTOR_START.z), 'tractor start clear')
}

// ---- A tractor on real physics, and the bales' colliders ----
const tractor = new VehicleSim(R, world, hm, SPECS.tractor, TRACTOR_START.x, TRACTOR_START.z, TRACTOR_START.heading)
tractor.fourWD = true
garage.sims = [tractor]
garage.driving = tractor
const baleBody = world.createRigidBody(R.RigidBodyDesc.fixed())
let live: InstanceType<typeof R.Collider>[] = []
let seen = -1
const syncColliders = () => {
  if (seen === hay.version) return
  seen = hay.version
  for (const c of live) world.removeCollider(c, false)
  live = baleColliders(R, world, baleBody, hm, hay.bales)
}
const stepWorld = (ctl: typeof NO_CONTROLS, drop = false) => {
  statics.streamAround([tractor.pos])
  syncColliders()
  const c = driveHelp.fn ? driveHelp.fn(tractor, ctl) : ctl
  tractor.step(1 / 60, c)
  world.step()
  if (hay.running) tickBaleDash(hm, tractor, drop)
  else { hay.testDrop = drop; tickHayFree(hm) }
}
const settle = () => { for (let i = 0; i < 40; i++) stepWorld({ ...NO_CONTROLS, handbrake: true }) }

/** Back straight along a line into a point: the spear's tip toward `to`. Returns seconds it took, or null if it stalled. */
function backInto(to: { x: number; z: number }, stop: () => boolean, maxT = 20, speed = 1.6): number | null {
  let t = 0, slow = 0
  while (t < maxT) {
    const tip = tractor.toWorld(SPEAR_TIP, new THREE.Vector3())
    // Heading the rear should travel: from the tip to the target, as a vehicle heading (0 = north).
    const want = Math.atan2(-(to.x - tip.x), -(to.z - tip.z))
    const err = angleDiff(want, tractor.heading + Math.PI)
    const ctl = { ...NO_CONTROLS, steer: THREE.MathUtils.clamp(err * 2, -1, 1), brake: -tractor.speed < speed ? 0.5 : 0 }
    stepWorld(ctl)
    t += 1 / 60
    if (stop()) return t
    slow = Math.abs(tractor.speed) < 0.15 && t > 2 ? slow + 1 / 60 : 0
    if (slow > 2) return null
  }
  return null
}
/** Puts the tractor `dist` m out from (x, z) along a bale axis (rot), facing away, so reversing goes straight in. */
function stageOn(x: number, z: number, rot: number, dist: number, side = 1, skew = 0) {
  const ax = Math.cos(rot) * side, az = -Math.sin(rot) * side
  const px = x + ax * dist, pz = z + az * dist
  // Facing along +axis (away from the bale): forward (-sin h, -cos h) = (ax, az).
  tractor.place(px, pz, Math.atan2(-ax, -az) + skew)
  settle()
}
/** Which end of a bale has room to back in from: the side farther inside the field. */
const sideFor = (s: { x: number; z: number; rot: number }) => {
  const d = (k: number) => -fieldDistance([s.x + Math.cos(s.rot) * k * 10, s.z - Math.sin(s.rot) * k * 10], field)
  return d(1) >= d(-1) ? 1 : -1
}

function playLevel(lv: 'helper' | 'farmer' | 'pro') {
  HAY_DIFFICULTY.set(lv)
  act.startActivity('bale-dash')
  // The countdown: the tractor waits.
  for (let i = 0; i < 200; i++) { act.tickActivities(1 / 60, tractor.pos); stepWorld(NO_CONTROLS) }
  const n = RULES[lv].bales
  let picks = 0, stacks = 0
  for (let k = 0; k < n; k++) {
    const s = BALES[k]
    stageOn(s.x, s.z, s.rot, 10, sideFor(s))
    const tp = backInto(s, () => hay.bales[k].carried)
    if (tp !== null) picks++
    else { console.log(`    ${lv}: bale ${k} not picked; tip ${hay.bales[k].x},${hay.bales[k].z} tractor ${r1(tractor.pos.x)},${r1(tractor.pos.z)} v ${r1(tractor.speed)}`); continue }
    // To the row: 14 m east of the next slot along the row, facing east, then back in.
    const slot = SLOTS[hay.nextSlot!]
    stageOn(slot.x, slot.z, slot.rot, 14)
    const before = hay.stacked
    const ts = backInto(slot, () => {
      const c = hay.bales[k]
      const d = Math.hypot(c.x - slot.x, c.z - slot.z)
      if (!RULES[lv].autoDrop && d < RULES[lv].snap * 0.6) { hay.testDrop = true; tickBaleDash(hm, tractor, true) }
      return hay.stacked > before
    })
    if (ts !== null) stacks++
    else console.log(`    ${lv}: bale ${k} not stacked; bale at ${r1(hay.bales[k].x)},${r1(hay.bales[k].z)} slot ${r1(slot.x)},${r1(slot.z)} carried ${hay.bales[k].carried}`)
    act.tickActivities(1 / 60, tractor.pos)
  }
  for (let i = 0; i < 5; i++) act.tickActivities(1 / 60, tractor.pos)
  const res = act.useActivityHud.getState().result
  return { picks, stacks, n, completed: !!res?.completed, level: res?.level ?? null }
}

if (!part || part === 'spear' || part === 'stack') {
  const off = registerBaleDash(hm)
  console.log('\n== spear and stack, one run per level ==')
  for (const lv of ['helper', 'farmer', 'pro'] as const) {
    const r = playLevel(lv)
    check(r.picks === r.n, `${lv}: speared ${r.picks} / ${r.n} bales backing straight in`)
    check(r.stacks === r.n, `${lv}: stacked ${r.stacks} / ${r.n} in the row`)
    check(r.completed && r.level === lv, `${lv}: run finished and scored on ${lv}`)
    check(act.bestFor('bale-dash', lv) !== null, `${lv}: best saved under ${lv}`)
    // Game feel: hay flew, the combo ran (stacks came fast), and one press plays again.
    check(juiceState.count.clod > 0 && juiceState.count.shake > 0, `${lv}: spear and stack fired hay and a camera kick`)
    check(hay.combo >= 2 && hay.bonus > 0, `${lv}: fast stacks built a combo (x${hay.combo}, -${hay.bonus} s, ${hay.perfects} perfect)`)
    check(hay.canRestart && hayRestart() && act.activeRun()?.spec.id === 'bale-dash' && hay.stacked === 0, `${lv}: one press plays again from the results card`)
    // Bales go back to the field for the next run.
    act.cancelActivity()
  }
  check(act.bestsByLevel(act.listActivities().find((a) => a.id === 'bale-dash')!).every((row) => row.best !== null), 'score board has a best on every level')

  console.log('\n== backing in off-centre and fast ==')
  for (const lv of ['helper', 'farmer'] as const) {
    HAY_DIFFICULTY.set(lv)
    act.startActivity('bale-dash')
    for (let i = 0; i < 200; i++) { act.tickActivities(1 / 60, tractor.pos); stepWorld(NO_CONTROLS) }
    const off = lv === 'helper' ? 1.9 : 1.3
    const sp = lv === 'helper' ? 4.5 : 2
    let got = 0
    for (const k of [0, 1, 2]) {
      const b = BALES[k], side = sideFor(b)
      // Aim at a point beside the bale (across the approach line), so the tip passes it by `off`.
      const px = Math.sin(b.rot) * off, pz = Math.cos(b.rot) * off
      stageOn(b.x + px, b.z + pz, b.rot, 12, side)
      if (backInto({ x: b.x + px, z: b.z + pz }, () => hay.bales[k].carried, 10, sp) !== null) got++
      hay.bales[k].carried = false
      hay.version++
    }
    check(got === 3, `${lv}: backing in ${off} m off-centre at ${sp} m/s spears ${got} / 3`)
    act.cancelActivity()
  }

  console.log('\n== Pro is strict ==')
  HAY_DIFFICULTY.set('pro')
  act.startActivity('bale-dash')
  for (let i = 0; i < 200; i++) { act.tickActivities(1 / 60, tractor.pos); stepWorld(NO_CONTROLS) }
  const s = BALES[0]
  // 40 degrees off the bale's axis: Pro won't take it.
  stageOn(s.x, s.z, s.rot + (40 * Math.PI) / 180, 10, sideFor(s))
  const miss = backInto(s, () => hay.bales[0].carried, 8)
  check(miss === null, 'pro: a spear 40 deg off the bale does not pick it up')
  stageOn(s.x, s.z, s.rot, 10, sideFor(s))
  backInto(s, () => hay.bales[0].carried)
  check(hay.bales[0].carried, 'pro: lined up, it does')
  // Over 25 km/h with a bale up it shakes off.
  let t = 0
  while (t < 12 && hay.bales[0].carried) { stepWorld({ ...NO_CONTROLS, throttle: 1 }); t += 1 / 60 }
  check(!hay.bales[0].carried, `pro: the bale shakes off at speed (${r1(tractor.speed)} m/s after ${r1(t)} s)`)
  act.cancelActivity()

  // Free play: no game on, the spear still takes a bale (any way in) and Q drops it anywhere.
  console.log('\n== free play ==')
  garage.driving = null
  tickHayReturn(hm)
  garage.driving = tractor
  const f = BALES[1]
  stageOn(f.x, f.z, f.rot + (60 * Math.PI) / 180, 10, sideFor(f))
  backInto(f, () => hay.bales[1].carried)
  check(!hay.running && hay.bales[1].carried, 'free play: backing in 60 deg off spears the bale')
  for (let i = 0; i < 60; i++) stepWorld({ ...NO_CONTROLS, throttle: 0.6 })
  stepWorld({ ...NO_CONTROLS, handbrake: true }, true)
  check(!hay.bales[1].carried && Math.hypot(hay.bales[1].x - f.x, hay.bales[1].z - f.z) > 1, 'free play: Q drops it where you are')
  stageOn(f.x, f.z, f.rot, 10, sideFor(f))
  backInto(hay.bales[1], () => hay.bales[1].carried)
  garage.driving = null
  tickHayFree(hm)
  check(!hay.bales[1].carried, 'free play: getting out drops a carried bale')
  garage.driving = tractor
  off()
}

void BALE_R; void axisOff
console.log(failed ? `\n${failed} FAILED` : '\nall ok')
process.exit(failed ? 1 : 0)
