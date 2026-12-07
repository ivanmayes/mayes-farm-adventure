/**
 * Headless check of Haw's drone (src/games/drone/) on the real farm data:
 * Easy and Pro handling, bumps, the height and range limits, the courses and
 * their tree-free corridors, an autopilot flying every course, landing, the
 * pad layout, and balloon pop with foam darts.
 *   npm run check:drone
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { existsSync, readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight, type Heightmap } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { placeTrees } from '../src/scene/Forest.tsx'
import { VEHICLE_GROUPS } from '../src/vehicles/sim.ts'
import { bluffRocks } from '../src/scene/Bluffs.tsx'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { performance: unknown }).performance ??= { now: () => Date.now() }

const { DroneSim, DRONE, NO_CONTROLS, crownIndex } = await import('../src/games/drone/sim.ts')
const { DRONE_COURSES, PAD, RING_RADIUS, CORRIDOR_HALF_WIDTH, CORRIDOR_BELOW, courseLegs, droneCourse, nearestOnLeg, legAboveGround } = await import('../src/games/drone/courses.ts')
const { pilot } = await import('../src/games/drone/pilot.ts')
const { registerDroneGames, droneRun, droneShooting, startSpot, START_RING_RADIUS, fireDart } = await import('../src/games/drone/droneGames.ts')
const { ASSIST_SIGN, setDroneAssist } = await import('../src/games/drone/assist.ts')
const { startActivity, tickActivities, activityState, bestFor, quitActivity, listActivities } = await import('../src/games/activities.ts')
const { gateCentre, travelDir, crosses, CourseRun } = await import('../src/games/course.ts')
const { allInteractables } = await import('../src/games/interact.ts')
const { initProjectiles, tickProjectiles } = await import('../src/games/projectiles.ts')
const { listTargets } = await import('../src/games/targets.ts')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm: Heightmap = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
// The real forest, as the game loads it (heightmap.ts): tree cover from the aerial and where the cedars are.
// Without these the scatter is a made-up forest and the corridor checks test the wrong trees.
if (existsSync('public/terrain/trees.bin')) hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
if (existsSync('public/terrain/cedar.bin')) hm.cedar = new Uint8Array(readFileSync('public/terrain/cedar.bin'))
const spots = treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
const statics = buildStaticColliders(R, world, hm)
const sim = new DroneSim(R, world, hm, PAD)
world.step()
// Darts must not hit the drone that fires them (Games.tsx does the same while piloting).
initProjectiles(R, world, hm, () => sim.collider)

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const r1 = (n: number) => Math.round(n * 10) / 10
const DT = 1 / 60
type Ctl = typeof NO_CONTROLS
/** Fly for `secs`; `ctl` gives the controls each step. Returns the step count. */
function fly(secs: number, ctl: Ctl | ((t: number) => Ctl), assist: 'easy' | 'pro' = 'easy', each?: () => boolean | void) {
  for (let i = 0; i < secs / DT; i++) {
    sim.step(DT, typeof ctl === 'function' ? ctl(i * DT) : ctl, assist)
    if (each?.()) return i
  }
  return -1
}
const ctl = (o: Partial<Ctl>): Ctl => ({ ...NO_CONTROLS, ...o })
const openSpot = { x: 60, z: -470 } // the hay field, nothing to hit

// ---- Handling ----
sim.place(openSpot.x, openSpot.z, 0, 10)
fly(2, ctl({ moveY: 1 }))
const before = sim.pos.y
let t = 0
fly(3, NO_CONTROLS, 'easy', () => { t += DT; return sim.speed < 0.5 })
check(t < 1.5 && Math.abs(sim.pos.y - before) < 0.3, `Easy: let go and it stops within 1.5 s (${r1(t)} s), holding height (${r1(sim.pos.y - before)} m)`)

sim.place(openSpot.x, openSpot.z, 0, 10)
fly(2, ctl({ moveY: 1 }), 'pro')
fly(1, NO_CONTROLS, 'pro')
check(Math.hypot(sim.vel.x, sim.vel.z) > 3, `Pro: still drifting 1 s after letting go (${r1(Math.hypot(sim.vel.x, sim.vel.z))} m/s)`)

sim.place(PAD.x, PAD.z, 0)
const padY = sim.pos.y
fly(3, ctl({ vertical: 1 }))
check(sim.pos.y - padY > 10 && sim.pos.y - padY < 14, `Easy: holding up for 3 s climbs ~12 m (${r1(sim.pos.y - padY)} m)`)

sim.place(openSpot.x, openSpot.z, 0, 5)
let landSpeed = 0
fly(8, ctl({ vertical: -1 }), 'easy', () => { if (sim.aboveGround < 0.3) landSpeed = Math.max(landSpeed, -sim.vel.y); return sim.grounded })
check(sim.grounded && sim.bumps === 0 && landSpeed <= 2, `Easy: holding down from 5 m touches down softly (${r1(landSpeed)} m/s, ${sim.bumps} bumps)`)

// Pro: setting down while still drifting, it stops on the ground instead of skating off.
sim.place(openSpot.x, openSpot.z, 0, 0.3)
sim.vel.set(0, -0.5, -6)
const slideFrom = sim.pos.clone()
fly(2, NO_CONTROLS, 'pro')
check(sim.grounded && Math.hypot(sim.pos.x - slideFrom.x, sim.pos.z - slideFrom.z) < 5, `Pro: touching down while drifting, it stops (${r1(Math.hypot(sim.pos.x - slideFrom.x, sim.pos.z - slideFrom.z))} m) and is landed`)

// Straight down into the ground at speed (Pro, boosted).
sim.place(openSpot.x, openSpot.z, 0, 30)
let minAbove = Infinity
const b0 = sim.bumps
fly(5, (tt) => (tt < 3 ? ctl({ vertical: -1, moveY: 1, boost: true }) : NO_CONTROLS), 'pro', () => { minAbove = Math.min(minAbove, sim.aboveGround) })
check(minAbove > -0.05 && sim.bumps - b0 === 1, `diving into the ground: stays above it (${r1(minAbove)} m) with one bump (${sim.bumps - b0})`)

// At a tree trunk, 2 m up.
const trees = placeTrees(spots)
const trunk = trees.find((tr) => tr.spot.scale > 1 && !tr.spot.conifer && Math.hypot(tr.spot.x - 0, tr.spot.z + 300) < 300 &&
  !trees.some((o) => o !== tr && Math.hypot(o.spot.x - tr.spot.x, o.spot.z - tr.spot.z) < 9))!
sim.place(trunk.spot.x, trunk.spot.z + 12, 0, 1.5)
const b1 = sim.bumps
let closest = Infinity
fly(3, ctl({ moveY: 0.8 }), 'easy', () => { closest = Math.min(closest, Math.hypot(sim.pos.x - trunk.spot.x, sim.pos.z - trunk.spot.z)) })
check(closest > 0.5 && sim.bumps > b1, `flying at a trunk: stops short of it (${r1(closest)} m from its centre) and bumps (${sim.bumps - b1})`)

// Close shaves: whizz past that trunk just clear of it and it counts; well clear doesn't.
{
  let counted = -1, offset = 0
  for (let off = 0.5; off <= 2.2 && counted < 0; off += 0.1) {
    sim.place(trunk.spot.x + off, trunk.spot.z + 12, 0, 1.5)
    const b0 = sim.bumps, c0s = sim.closeShaves
    fly(2.5, ctl({ moveY: 1 }))
    if (sim.bumps === b0) { counted = sim.closeShaves - c0s; offset = off }
  }
  sim.place(trunk.spot.x + 5, trunk.spot.z + 12, 0, 1.5)
  const c1s = sim.closeShaves
  fly(2.5, ctl({ moveY: 1 }))
  check(counted === 1 && sim.closeShaves === c1s, `close shave: past a trunk ${r1(offset)} m off its centre without a bump counts once; 5 m off doesn't`)
}

// A parked vehicle: the drone hits vehicles too.
const box = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(openSpot.x, sampleHeight(hm, openSpot.x, openSpot.z) + 1, openSpot.z - 15))
world.createCollider(R.ColliderDesc.cuboid(2, 1, 1).setCollisionGroups(VEHICLE_GROUPS), box) // the real vehicle filter
world.step()
sim.place(openSpot.x, openSpot.z, 0, 0.8)
const b2 = sim.bumps
fly(3, ctl({ moveY: 1 }))
check(sim.bumps > b2 && sim.pos.z > openSpot.z - 14, `flying at a vehicle: bumps off it (z ${r1(sim.pos.z - openSpot.z)})`)
world.removeRigidBody(box)

sim.place(openSpot.x, openSpot.z, 0)
let topAgl = 0
fly(40, ctl({ vertical: 1, boost: true }), 'easy', () => { topAgl = Math.max(topAgl, sim.aboveGround) })
check(topAgl <= DRONE.ceiling + 0.1 && topAgl > DRONE.ceiling - 2, `height limit: never more than ${DRONE.ceiling} m up (${r1(topAgl)} m)`)

sim.place(PAD.x, PAD.z, Math.PI / 2, 10) // facing west, out over the woods
let far = 0
fly(90, ctl({ moveY: 1, boost: true }), 'easy', () => { far = Math.max(far, sim.fromHome) })
check(far < DRONE.range + 10 && far > DRONE.range - 5, `range: turns back at ${DRONE.range} m from the pad (furthest ${r1(far)} m)`)

// ---- Courses and corridors ----
const legsByCourse = DRONE_COURSES.map((c) => ({ c, legs: courseLegs(hm, c) }))
check(DRONE_COURSES.map((c) => c.rings.length).join(',') === '8,12,16', 'rings per course: Hay 8, Creek 12, Bluff 16')
let worstGate = Infinity
for (const c of DRONE_COURSES) for (const [x, z] of c.rings) worstGate = Math.min(worstGate, DRONE.range - Math.hypot(x - PAD.x, z - PAD.z))
check(worstGate >= 20, `every ring is at least 20 m inside the range (closest ${r1(worstGate)} m)`)
for (const radius of [RING_RADIUS.easy, RING_RADIUS.pro]) {
  let low = Infinity
  for (const c of DRONE_COURSES) for (const g of droneCourse(c, radius, hm).gates) low = Math.min(low, (g.above ?? 0) - radius)
  check(low >= 0.4, `rings clear the ground at radius ${radius} m (lowest edge ${r1(low)} m up)`)
}
// The rings follow whatever terrain is loaded (bluff stretch included): no part of a ring, or the 4 m
// either side of it, is in the ground, and no leg dips into it.
for (const radius of [RING_RADIUS.easy, RING_RADIUS.pro]) {
  let worst = Infinity, where = ''
  for (const c of DRONE_COURSES) droneCourse(c, radius, hm).gates.forEach((g, i) => {
    const cc = gateCentre(hm, g), dir = travelDir(g.heading), side = new THREE.Vector3(-dir.z, 0, dir.x)
    for (let k = 0; k < 24; k++) for (const f of [-4, 0, 4]) {
      const an = (k / 24) * Math.PI * 2
      const p = cc.clone().addScaledVector(side, Math.cos(an) * radius).addScaledVector(dir, f)
      const gap = p.y + Math.sin(an) * radius - sampleHeight(hm, p.x, p.z)
      if (gap < worst) { worst = gap; where = `${c.name} ring ${i + 1}` }
    }
  })
  check(worst >= 0.4, `radius ${radius} m: every ring clears the terrain around it (closest ${r1(worst)} m, ${where})`)
}
{
  let worst = Infinity, where = ''
  for (const { c, legs } of legsByCourse) legs.forEach((l, i) => {
    for (let t = 0; t <= 1; t += 0.02) {
      const gap = legAboveGround(hm, l, t)
      if (gap < worst) { worst = gap; where = `${c.name} leg ${i + 1}` }
    }
  })
  check(worst >= 1, `every leg flies at least 1 m over the terrain (lowest ${r1(worst)} m, ${where})`)
}
let inCorridor = 0
for (const { c, legs } of legsByCourse) {
  if (c.id === 'hay') continue
  for (const s of spots) for (const l of legs) {
    const n = nearestOnLeg(l, s.x, s.z)
    if (n.side < CORRIDOR_HALF_WIDTH && legAboveGround(hm, l, n.t) < CORRIDOR_BELOW) inCorridor++
  }
}
check(inCorridor === 0, `no tree trunk inside a low flight corridor on Creek Tunnel and Bluff Line (${inCorridor})`)

// Bluff rocks, at the size they're drawn (the colliders are smaller): 1 m clear of every leg and ring opening.
const pos = new THREE.Vector3(), scl = new THREE.Vector3(), q = new THREE.Quaternion(), v = new THREE.Vector3()
const boxes = bluffRocks(hm).matrices.map((m) => { m.decompose(pos, q, scl); return { p: pos.clone(), inv: q.clone().invert(), h: scl.clone().multiplyScalar(1.15), R: scl.length() * 1.2 } })
const rockGap = (pt: THREE.Vector3) => {
  let best = Infinity
  for (const bx of boxes) {
    if (pt.distanceTo(bx.p) - bx.R > best) continue
    v.copy(pt).sub(bx.p).applyQuaternion(bx.inv)
    best = Math.min(best, Math.hypot(Math.max(Math.abs(v.x) - bx.h.x, 0), Math.max(Math.abs(v.y) - bx.h.y, 0), Math.max(Math.abs(v.z) - bx.h.z, 0)))
  }
  return best
}
for (const c of DRONE_COURSES.filter((c) => c.id !== 'hay')) {
  let gap = Infinity
  for (const l of courseLegs(hm, c)) {
    const a = new THREE.Vector3(l.ax, l.ay, l.az), e = new THREE.Vector3(l.bx, l.by, l.bz), n = Math.ceil(a.distanceTo(e) / 0.5)
    for (let k = 0; k <= n; k++) gap = Math.min(gap, rockGap(a.clone().lerp(e, k / n)))
  }
  for (const g of droneCourse(c, RING_RADIUS.easy, hm).gates) {
    const cc = gateCentre(hm, g), dir = travelDir(g.heading), side = new THREE.Vector3(-dir.z, 0, dir.x)
    for (let k = 0; k < 24; k++) {
      const an = (k / 24) * Math.PI * 2
      gap = Math.min(gap, rockGap(cc.clone().addScaledVector(side, Math.cos(an) * RING_RADIUS.easy).add(new THREE.Vector3(0, Math.sin(an) * RING_RADIUS.easy, 0))))
    }
  }
  check(gap >= 1, `${c.name}: the drawn bluff rocks stay 1 m clear of every leg and ring (closest ${r1(gap)} m)`)
}

// Limestone ledges on the bluff faces (BluffLedges.tsx, drawn only): legs and rings stay clear of them too.
// Each ledge point is taken as a slab reaching 1.3 m out from its line and 1.6 m down from its top.
const ledgeRuns = (JSON.parse(readFileSync('public/terrain/bluffs.json', 'utf8')).runs as { y: number; p: number[] }[])
const ledgePts: number[][] = []
for (const r of ledgeRuns) for (let i = 0; i < r.p.length; i += 4) ledgePts.push([r.p[i], r.y, r.p[i + 1]])
const ledgeGap = (pt: THREE.Vector3) => {
  let best = Infinity
  for (const [x, y, z] of ledgePts) {
    const dxz = Math.max(0, Math.hypot(pt.x - x, pt.z - z) - 1.3)
    if (dxz > best) continue
    const dy = pt.y > y + 0.2 ? pt.y - y - 0.2 : pt.y < y - 1.6 ? y - 1.6 - pt.y : 0
    best = Math.min(best, Math.hypot(dxz, dy))
  }
  return best
}
for (const c of DRONE_COURSES.filter((c) => c.id !== 'hay')) {
  let gap = Infinity
  for (const l of courseLegs(hm, c)) {
    const a = new THREE.Vector3(l.ax, l.ay, l.az), e = new THREE.Vector3(l.bx, l.by, l.bz), n = Math.ceil(a.distanceTo(e) / 0.5)
    for (let k = 0; k <= n; k++) gap = Math.min(gap, ledgeGap(a.clone().lerp(e, k / n)))
  }
  for (const g of droneCourse(c, RING_RADIUS.easy, hm).gates) {
    const cc = gateCentre(hm, g), dir = travelDir(g.heading), side = new THREE.Vector3(-dir.z, 0, dir.x)
    for (let k = 0; k < 24; k++) {
      const an = (k / 24) * Math.PI * 2
      gap = Math.min(gap, ledgeGap(cc.clone().addScaledVector(side, Math.cos(an) * RING_RADIUS.easy).add(new THREE.Vector3(0, Math.sin(an) * RING_RADIUS.easy, 0))))
    }
  }
  check(gap >= 0.5, `${c.name}: legs and rings stay 0.5 m clear of the bluff ledges (closest ${r1(gap)} m)`)
}

// The corridors only take a few trees out of the woods.
console.log(`     trees on the map: ${spots.length}; colliders ${JSON.stringify(statics.counts)}`)

// ---- Autopilot: fly every course gate to gate through the Easy sim ----
/** Steers toward the next ring (or the pad), slowing so the climb keeps up. */
function autopilot(target: THREE.Vector3, after: THREE.Vector3 | null): Ctl {
  // Aim at a point just past the ring along the way out, so the drone goes through it, not to it.
  const aim = target.clone()
  const dx = aim.x - sim.pos.x, dz = aim.z - sim.pos.z, horiz = Math.hypot(dx, dz)
  if (after && horiz < 4) aim.lerp(after, 0.08)
  const want = Math.atan2(-(aim.x - sim.pos.x), -(aim.z - sim.pos.z))
  const turn = Math.atan2(Math.sin(want - sim.yaw), Math.cos(want - sim.yaw))
  const dy = aim.y - sim.pos.y
  const climbTime = Math.abs(dy) / DRONE.easy.climb
  const forward = THREE.MathUtils.clamp(horiz / Math.max(0.2, climbTime) / DRONE.easy.speed, 0.15, 1) * (Math.abs(turn) > 0.6 ? 0.2 : 1)
  return ctl({ moveY: forward, turn: THREE.MathUtils.clamp(turn, -0.08, 0.08), vertical: THREE.MathUtils.clamp(dy / 1.5, -1, 1) })
}

const { guideTarget } = await import('../src/games/drone/droneGames.ts')
pilot.sim = sim
// Bests from before the split by level: Easy was `<id>`, Pro `<id>-pro`.
mem.set('farm-adventure:best:drone-balloons', '120')
mem.set('farm-adventure:best:drone-balloons-pro', '90')
const offGames = registerDroneGames(hm)
check(bestFor('drone-balloons', 'easy') === 120 && bestFor('drone-balloons', 'pro') === 90 && !mem.has('farm-adventure:best:drone-balloons-pro') && !mem.has('farm-adventure:best:drone-balloons'),
  'old Easy and Pro bests move onto their levels')
mem.delete('farm-adventure:best:drone-balloons@easy')
mem.delete('farm-adventure:best:drone-balloons@pro')
const tick = (secs: number, ctlFn: () => Ctl, assist: 'easy' | 'pro' = 'easy', stop?: () => boolean) => {
  for (let i = 0; i < secs / DT; i++) {
    const running = activityState().running?.phase === 'running'
    sim.step(DT, running ? ctlFn() : NO_CONTROLS, assist)
    tickActivities(DT)
    tickProjectiles(DT)
    if (stop?.()) return
  }
}
const autoCtl = () => {
  const target = guideTarget(hm)
  if (!target) return NO_CONTROLS
  if (droneRun.landing) {
    // Over the pad: come straight down.
    const d = Math.hypot(target.x - sim.pos.x, target.z - sim.pos.z)
    if (d < 1.2) return ctl({ vertical: -1 })
    const c = autopilot(target.clone().setY(sim.pos.y), null)
    return { ...c, moveY: Math.min(c.moveY, d / 10) }
  }
  const cr = droneRun.course!
  const after = cr.next + 1 < cr.course.gates.length ? cr.centre(cr.next + 1) : null
  return autopilot(target, after)
}
for (const c of DRONE_COURSES) {
  const id = `drone-${c.id}`
  const b3 = sim.bumps
  startActivity(id)
  let maxPassed = 0
  tick(200, autoCtl, 'easy', () => { maxPassed = Math.max(maxPassed, droneRun.course?.passed ?? maxPassed); return activityState().running === null })
  const res = activityState().lastResult
  check(!!res?.completed && bestFor(id) !== null && (c.id === 'hay' || sim.bumps === b3),
    `autopilot flies ${c.name} through every ring${c.land ? ' and lands' : ''} (${res?.completed ? `${r1(res.value)} s` : `stuck at ring ${maxPassed + 1}`}, ${sim.bumps - b3} bumps)`)
  check(!pilot.active && Math.hypot(sim.pos.x - PAD.x, sim.pos.z - PAD.z) < 0.1, `${c.name}: after the run the drone is back on the pad and nobody is flying it`)
}

// Hay Field Hop does not finish without the landing.
startActivity('drone-hay')
tick(120, autoCtl, 'easy', () => droneRun.landing)
tick(5, () => ctl({ vertical: 0.3 }))
check(droneRun.landing && activityState().running?.id === 'drone-hay', 'Hay Field Hop: after the last ring the clock keeps running until you land')
quitActivity()

// Quitting mid-run.
startActivity('drone-creek')
tick(6, autoCtl)
check(pilot.active && sim.aboveGround > 1, 'mid-run: piloting, drone in the air')
quitActivity()
check(!pilot.active && Math.hypot(sim.pos.x - PAD.x, sim.pos.z - PAD.z) < 0.1 && sim.aboveGround < 0.1, 'R mid-run: stops piloting and the drone is back on the pad')

// Pro: the same ids with Pro rules, a best of its own, bumps cost time.
const easyBest = bestFor('drone-hay', 'easy')
setDroneAssist('pro')
const proHay = listActivities().find((a) => a.id === 'drone-hay')
check(!!proHay && !listActivities().some((a) => a.id.endsWith('-pro')) && !!proHay.rules?.some((r) => r.startsWith('Pro')), 'Pro sign: the same games re-register with Pro rules')
startActivity('drone-hay')
check(activityState().running?.level === 'pro', 'a run started on Pro is a Pro run')
tick(3.2, () => NO_CONTROLS)
const e0 = activityState().running!.elapsed
sim.bumps++ // as if it just hit something
tick(DT, () => NO_CONTROLS)
check(activityState().running!.elapsed - e0 > 1.9, `Pro: a bump adds 2 s to the clock (+${r1(activityState().running!.elapsed - e0)} s)`)
quitActivity()
check(bestFor('drone-hay', 'easy') === easyBest && bestFor('drone-hay', 'pro') === null && bestFor('drone-hay') === null, 'Pro runs leave the Easy best alone')
setDroneAssist('easy')

// Pad layout: nothing you press E at overlaps anything else, and none sit on the pad.
const pad = allInteractables().filter((i) => Math.hypot(i.x - PAD.x, i.z - PAD.z) < 12)
let overlap = false
for (const a of pad) {
  if (Math.hypot(a.x - PAD.x, a.z - PAD.z) < a.radius + PAD.radius) overlap = true
  for (const o of pad) if (o !== a && Math.hypot(a.x - o.x, a.z - o.z) < a.radius + o.radius) overlap = true
}
check(pad.length === 5 && !overlap, `pad: 4 start rings and the Easy/Pro sign, none overlapping each other or the pad (${pad.length})`)
check(Math.abs(startSpot('hay').radius - START_RING_RADIUS) < 1e-6 && Math.hypot(ASSIST_SIGN.x - PAD.x, ASSIST_SIGN.z - PAD.z) > 5, 'sign stands clear of the pad')

// ---- Leaves ----
const crowns = crownIndex(hm)
const leafy = trees.find((tr) => tr.model < 5)!
const h = 7 * leafy.scale
check(crowns.inside(leafy.spot.x, leafy.spot.y + h * 0.68, leafy.spot.z) && !crowns.inside(leafy.spot.x, leafy.spot.y + h + 10, leafy.spot.z), 'crowns: inside a known crown, not 10 m above it')
check(!crowns.inside(leafy.spot.x, leafy.spot.y + h * 0.68, leafy.spot.z, true), 'crowns: in winter a bare hardwood has no leaves to slow the drone')
sim.place(leafy.spot.x + 12, leafy.spot.z, Math.PI / 2, h * 0.68 - 0.3) // facing west, at crown height
let slowest = Infinity, hits = sim.leafHits
fly(3, ctl({ moveY: 1 }), 'easy', () => { if (sim.inLeaves) slowest = Math.min(slowest, Math.hypot(sim.vel.x, sim.vel.z)) })
check(sim.leafHits > hits && slowest < DRONE.easy.speed * 0.6, `flying into a crown: in the leaves, slowed to ${r1(slowest)} m/s`)

// ---- Balloon pop ----
startActivity('drone-balloons')
tick(3.2, () => NO_CONTROLS)
const s0 = activityState().running!.score
const mine = listTargets().find((tt) => tt.id.startsWith('drone-balloon-') && tt.up)!
sim.place(mine.x + 20, mine.z, Math.PI / 2, mine.y - sampleHeight(hm, mine.x + 20, mine.z) - DRONE.radius - 0.02)
sim.pitch = THREE.MathUtils.degToRad(-30) // Pro tilt must not matter: darts follow the camera pitch
fireDart(sim, 0, 'pro')
tick(1, () => NO_CONTROLS)
check(activityState().running!.score === s0 + 10 && !mine.up, `a dart from the nose pops a balloon 20 m ahead and scores 10 (${activityState().running!.score - s0})`)
const s1 = activityState().running!.score
// Out past the balloons, facing away from them.
sim.place(PAD.x + 75, PAD.z, -Math.PI / 2, 3)
fireDart(sim, 0, 'easy')
tick(1, () => NO_CONTROLS)
check(activityState().running!.score === s1, 'a dart fired away from every balloon scores nothing')
const easyMark = listTargets().find((tt) => tt.id.startsWith('drone-balloon-') && tt.up)!
const off4 = THREE.MathUtils.degToRad(4)
const ex = easyMark.x + 20 * Math.cos(off4), ez = easyMark.z + 20 * Math.sin(off4)
sim.place(ex, ez, Math.PI / 2, easyMark.y - sampleHeight(hm, ex, ez) - DRONE.radius - 0.02)
const s2 = activityState().running!.score
fireDart(sim, 0, 'easy')
tick(1, () => NO_CONTROLS)
check(activityState().running!.score === s2 + 10, 'Easy: a shot 4 degrees off a balloon still pops one')
droneShooting.held = true
tick(1, () => NO_CONTROLS)
droneShooting.held = false
tick(60, () => NO_CONTROLS)
const last = activityState().lastResult
check(activityState().running === null && last?.completed === true && listTargets().filter((tt) => tt.id.startsWith('drone-balloon-')).length === 0,
  `the round ends at 60 s with the score (${last?.value} points) and the balloons are cleared`)
offGames()

// ---- Boosts, tilt, records ----
{
  const { boostSpots, resetBoosts, tickBoosts, droneBoosts, clearBoosts, BOOST } = await import('../src/games/drone/boosts.ts')
  const { saveIfBest, loadBestRun, ghostAt, splitText, medalFor } = await import('../src/games/drone/records.ts')
  const crowns2 = crownIndex(hm)
  let total = 0, bad: string[] = []
  for (const c of DRONE_COURSES) {
    for (const p of boostSpots(hm, c)) {
      total++
      const trunk = Math.min(...trees.filter((tr) => Math.abs(tr.spot.x - p.x) < 6 && Math.abs(tr.spot.z - p.z) < 6).map((tr) => Math.hypot(tr.spot.x - p.x, tr.spot.z - p.z)), 99)
      const agl = p.y - sampleHeight(hm, p.x, p.z)
      if (trunk < 1.5 || agl < 1.5 || crowns2.inside(p.x, p.y, p.z)) bad.push(`${c.id} (${r1(p.x)},${r1(p.z)}) trunk ${r1(trunk)} m, ${r1(agl)} m up${crowns2.inside(p.x, p.y, p.z) ? ', in leaves' : ''}`)
    }
  }
  check(total >= 6 && bad.length === 0, `boost orbs: ${total} on the courses, all clear of trunks and leaves and off the ground${bad.length ? `: ${bad.join('; ')}` : ''}`)
  const hayBoosts = boostSpots(hm, DRONE_COURSES[0])
  const line = courseLegs(hm, DRONE_COURSES[0]).map((l) => nearestOnLeg(l, hayBoosts[0].x, hayBoosts[0].z).side)
  check(Math.min(...line) > RING_RADIUS.easy, `boost orbs sit off the racing line (${r1(Math.min(...line))} m from it, outside a ring's radius)`)

  // Grab one: a few seconds of fast forward flight, and turning is stiff while it lasts.
  resetBoosts([new THREE.Vector3(openSpot.x, sampleHeight(hm, openSpot.x, openSpot.z) + 10, openSpot.z - 6)])
  sim.place(openSpot.x, openSpot.z, 0, 10)
  let got = false, top = 0
  fly(3, ctl({ moveY: 0.5 }), 'easy', () => { if (tickBoosts(sim, DT)) got = true; top = Math.max(top, sim.speed) })
  check(got && droneBoosts.list[0].away > 0 && top > DRONE.easy.boost, `flying through an orb: boost (top ${r1(top)} m/s, Shift alone gives ${DRONE.easy.boost}) and the orb goes away for ${BOOST.respawn} s`)
  clearBoosts()
  sim.place(openSpot.x, openSpot.z, 0, 10)
  fly(1, ctl({ moveY: 1, turn: 0.02 }))
  const y0 = sim.yaw
  fly(1, ctl({ moveY: 1, turn: 0.02 }))
  const normalTurn = sim.yaw - y0
  const y1 = sim.yaw
  fly(1, ctl({ moveY: 1, turn: 0.02, boost: true }))
  const boostTurn = sim.yaw - y1
  check(Math.abs(boostTurn / normalTurn - DRONE.boostTurn) < 0.05, `boosting turns stiffly: ${r1((boostTurn / normalTurn) * 100)}% of the normal turn`)

  // The boost battery: Shift drains it in a few seconds, then no more boost until it refills; an orb fills it.
  sim.place(openSpot.x, openSpot.z, 0, 10)
  fly(DRONE.battery.drain + 0.5, ctl({ moveY: 1, boost: true }))
  const emptyBoost = sim.boosting
  fly(2, ctl({ moveY: 1, boost: true }))
  const emptySpeed = sim.speed
  const refilling = sim.battery
  check(!emptyBoost && emptySpeed <= DRONE.easy.speed + 0.5 && refilling > 0 && refilling < 0.5, `boost battery: empty after ${DRONE.battery.drain} s of boost, then Shift does nothing (${r1(emptySpeed)} m/s) while it slowly refills (${Math.round(refilling * 100)}%)`)
  resetBoosts([new THREE.Vector3(sim.pos.x, sim.pos.y, sim.pos.z - 2)])
  sim.battery = 0.1
  fly(0.5, ctl({ moveY: 1 }), 'easy', () => { tickBoosts(sim, DT) })
  check(sim.battery === 1 && sim.turboT > 0, 'an orb fills the boost battery as well as boosting')
  clearBoosts()

  // The model leans with the stick, harder on boost, and banks into turns.
  sim.place(openSpot.x, openSpot.z, 0, 10)
  fly(1, ctl({ moveY: 1 }))
  const leanFwd = sim.pitch
  fly(1, ctl({ moveY: 1, turn: 0.03 }))
  check(leanFwd < -0.3 && sim.roll > 0.08, `tilt: nose down flying forward (${r1(THREE.MathUtils.radToDeg(leanFwd))} deg), banks into a left turn (${r1(THREE.MathUtils.radToDeg(sim.roll))} deg)`)

  // Records: the best run's splits and ghost path are kept per level, only when beaten.
  check(saveIfBest('drone-test', 'easy', { time: 50, splits: [5, 10], path: [0, 0, 0, 0, 10, 0, 0, 0] }) && !saveIfBest('drone-test', 'easy', { time: 60, splits: [], path: [] }) &&
    loadBestRun('drone-test', 'easy')?.time === 50 && loadBestRun('drone-test', 'pro') === null, 'best run: saved when beaten, kept per level')
  const at = ghostAt([0, 0, 0, 0, 10, 0, 0, 0], 0.05, [0, 0, 0, 0])
  check(at !== null && Math.abs(at[0] - 5) < 0.01, 'ghost: halfway between samples at half a tick')
  check(splitText(9, 10) === '−1.0' && splitText(11, 10) === '+1.0' && splitText(5, undefined) === '', 'ring splits: ahead is minus, behind is plus')
  check(medalFor('drone-hay', 'easy', 45) === 'gold' && medalFor('drone-hay', 'easy', 70) === 'bronze' && medalFor('drone-hay', 'easy', 500) === null, 'medals: gold, bronze, none')
}

// Ring crossings: through the hole from either side counts, the body's edge counts, around the outside doesn't.
const hay = droneCourse(DRONE_COURSES[0], RING_RADIUS.easy)
const g0 = hay.gates[0], c0 = gateCentre(hm, g0), d0 = travelDir(g0.heading)
const side0 = new THREE.Vector3(-d0.z, 0, d0.x)
const pass = (off: number, dir = 1, up = 0) => {
  const a = c0.clone().addScaledVector(side0, off).addScaledVector(d0, -2 * dir); a.y += up
  const b = c0.clone().addScaledVector(side0, off).addScaledVector(d0, 2 * dir); b.y += up
  return crosses(g0, c0, a, b)
}
check(pass(0) && pass(0, -1), 'rings count flown through either way (turned round and came back through)')
check(pass(RING_RADIUS.easy + 0.3) && pass(0, 1, RING_RADIUS.easy + 0.3), "rings count when the drone's body clips the inside of the tube")
check(!pass(RING_RADIUS.easy + 1) && !pass(0, 1, -(RING_RADIUS.easy + 1)), 'rings don\'t count around the outside')
{
  const run = new CourseRun(hay, hm)
  const a = c0.clone().addScaledVector(side0, RING_RADIUS.easy + 1.5).addScaledVector(d0, -2)
  const b = c0.clone().addScaledVector(side0, RING_RADIUS.easy + 1.5).addScaledVector(d0, 2)
  const e1 = run.update(a, b)
  const e2 = run.update(c0.clone().addScaledVector(d0, 2), c0.clone().addScaledVector(d0, -2))
  check(e1 === 'miss' && e2 === 'gate' && run.next === 1, `just around the outside is a 'miss' (said out loud); back through the hole counts (${e1}, ${e2})`)
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall drone checks passed')
process.exit(failed ? 1 : 0)
