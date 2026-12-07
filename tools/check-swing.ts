/**
 * Headless check of the tree swing on the real farm data: the pendulum (pumping,
 * caps, decay, dragging feet), the seat's clearance from the trunk and the cedar,
 * a release flying the right distance, the tabbed start card, and the three games
 * (Free swing, Swing Jump, Shoe Kick) played start to finish.
 *   npm run check:swing
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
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

const { PlayerMotor, player } = await import('../src/player/motor.ts')
const { SWING, seatAt, restPoint, ringOf, launchPoint } = await import('../src/world/swings.ts')
const P = await import('../src/games/swing/pendulum.ts')
const rider = await import('../src/games/swing/rider.ts')
const A = await import('../src/games/activities.ts')
const { nearestInteractable, allInteractables } = await import('../src/games/interact.ts')
const { initProjectiles, tickProjectiles } = await import('../src/games/projectiles.ts')
const { onGameEvent } = await import('../src/games/events.ts')
const { registerSwing } = await import('../src/games/swing/registerSwing.ts')
const { swingScene } = await import('../src/games/swing/shared.ts')
const { BALE, baleSpot } = await import('../src/games/swing/shoeKick.ts')
const { setSwingLevel, swingLevel } = await import('../src/games/swing/level.ts')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) } as Parameters<typeof treeSpots>[0]
// The game loads trees.bin; without it the yard trees (the swing tree among them) aren't there.
;(hm as { treeCover?: Float32Array }).treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
const trees = treeSpots(hm)
bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
world.step()

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const deg = (r: number) => (r * 180) / Math.PI
const rad = (d: number) => (d * Math.PI) / 180
const dt = 1 / 60

// ---- Pendulum ----
{
  // Perfect pumps: press at each turnaround.
  const s = P.newSwing()
  P.pumpSwing(s, 'pro')
  let swings = 0, prev = Math.sign(s.omega), reached = -1
  for (let i = 0; i < 60 * 40 && reached < 0; i++) {
    P.stepSwing(s, dt)
    if (Math.sign(s.omega) !== prev) { prev = Math.sign(s.omega); swings += 0.5; P.pumpSwing(s, 'pro') }
    if (P.amplitude(s) >= rad(60)) reached = swings
  }
  check(reached >= 0 && reached <= 12, `perfect pumps reach 60 deg within 12 swings (${reached} swings)`)

  // Easy: mash every 0.2 s.
  const e = P.newSwing()
  let maxAmp = 0
  for (let i = 0; i < 60 * 40; i++) {
    if (i % 12 === 0) P.pumpSwing(e, 'easy')
    P.stepSwing(e, dt)
    maxAmp = Math.max(maxAmp, Math.abs(e.theta))
  }
  check(maxAmp >= rad(30) && maxAmp <= rad(75.5), `Easy mashing gets going (>= 30) but never past 75 deg (${deg(maxAmp).toFixed(1)})`)

  // Decay.
  const d = P.newSwing(); d.theta = rad(70)
  let t = 0
  while (P.amplitude(d) > rad(30) && t < 60) { P.stepSwing(d, dt); t += dt }
  check(t < 30 && t > 10, `with no pumping 70 deg dies below 30 in ${t.toFixed(1)} s (under 30, over 10)`)

  // Drag feet.
  const f = P.newSwing(); f.theta = rad(60)
  t = 0
  while (P.amplitude(f) > rad(5) && t < 10) { P.stepSwing(f, dt, { drag: true }); t += dt }
  check(t < 4, `dragging feet stops a 60 deg swing in ${t.toFixed(1)} s`)

  // Pro: a press in the middle of the swing does nothing.
  const p = P.newSwing(); p.theta = rad(50)
  for (let i = 0; i < 1000 && p.theta > rad(5); i++) P.stepSwing(p, 1 / 240)
  const before = P.energy(p)
  check(P.pumpSwing(p, 'pro') === 'early' && P.energy(p) === before, 'Pro: a press near the bottom adds nothing')
  // One pump per half swing.
  const o = P.newSwing(); o.theta = rad(40)
  check(P.pumpSwing(o, 'easy') === 'perfect' && P.pumpSwing(o, 'easy') === 'spent', 'one pump per half swing')
  // Release window: forward only, 25-40 past the bottom.
  check(P.inReleaseWindow({ theta: rad(30), omega: 1, pumpedSide: 0 }) && !P.inReleaseWindow({ theta: rad(30), omega: -1, pumpedSide: 0 })
    && !P.inReleaseWindow({ theta: rad(15), omega: 1, pumpedSide: 0 }), 'release window: forward swing, 25-40 deg')
  // Pro slack.
  const k = P.newSwing(); k.theta = rad(88); k.omega = 0.1
  check(P.ropeSlack(k, 'pro') && !P.ropeSlack(k, 'easy'), 'Pro: over 86 deg the rope goes slack at the top')
}

// ---- Geometry ----
{
  const rest = seatAt(hm, 0)
  check(Math.abs(rest.y - sampleHeight(hm, rest.x, rest.z) - SWING.seatHeight) < 0.01, `seat rests ${SWING.seatHeight} m above the ground`)
  const swingTree = trees.reduce((a, t) => (Math.hypot(t.x - SWING.trunk.x, t.z - SWING.trunk.z) < Math.hypot(a.x - SWING.trunk.x, a.z - SWING.trunk.z) ? t : a))
  check(Math.hypot(swingTree.x - SWING.trunk.x, swingTree.z - SWING.trunk.z) < 0.3, `the swing tree is in trees.bin (${swingTree.x.toFixed(1)}, ${swingTree.z.toFixed(1)})`)
  let minTrunk = Infinity, minOther = Infinity, other = ''
  for (let a = -95; a <= 95; a += 1) {
    const p = seatAt(hm, rad(a))
    minTrunk = Math.min(minTrunk, Math.hypot(p.x - SWING.trunk.x, p.z - SWING.trunk.z))
    for (const t of trees) {
      if (t === swingTree) continue
      const dd = Math.hypot(p.x - t.x, p.z - t.z)
      if (dd < minOther) { minOther = dd; other = `${t.x.toFixed(1)}, ${t.z.toFixed(1)}` }
    }
  }
  check(minTrunk > 1.0, `the seat clears the trunk at every angle (closest ${minTrunk.toFixed(2)} m)`)
  check(minOther > 2.5, `...and every other tree, the cedar too (closest ${minOther.toFixed(2)} m, tree at ${other})`)
  const ring = ringOf()
  check(Math.hypot(ring.x - restPoint().x, ring.z - restPoint().z) > ring.radius + 1, 'the start ring is clear of the seat')
}

// ---- Flying off ----
const motor = new PlayerMotor(R, world, hm, new THREE.Vector3(ringOf().x, sampleHeight(hm, ringOf().x, ringOf().z) + 0.3, ringOf().z))
player.motor = motor
rider.initSwing(hm)
initProjectiles(R, world, hm, () => motor.collider)
const none = { wishX: 0, wishZ: 0, up: false, down: false, sprint: false, jump: false, toggleFly: false, analog: false }
const NO = rider.NO_SWING_INPUT

/** One game frame: the motor (unless seated), the swing, activities, projectiles. */
function frame(inp: Partial<typeof NO> = {}) {
  if (!rider.swingRider.seated) motor.step(dt, none)
  rider.tickSwing(dt, { ...NO, ...inp })
  A.tickActivities(dt, { x: motor.pos.x, z: motor.pos.z })
  tickProjectiles(dt)
  world.step()
}
/** Set the swing going at `amp` degrees, at the back end. */
function swingAt(ampDeg: number) {
  rider.swingRider.state.theta = -rad(ampDeg)
  rider.swingRider.state.omega = 0
}
/** Frames until the seat is `at` degrees forward on the way out. */
function untilForward(at: number) {
  for (let i = 0; i < 600; i++) {
    const s = rider.swingRider.state
    if (s.omega > 0 && s.theta >= rad(at)) return true
    frame()
  }
  return false
}
function flyUntilLanded(max = 5) {
  for (let i = 0; i < max / dt && rider.swingRider.inFlight; i++) frame()
  return !rider.swingRider.inFlight
}

{
  rider.seatRider('jump', 'easy')
  check(motor.collider.isEnabled() === false, 'seated: the character collider is off')
  swingAt(75)
  untilForward(37)
  const startY = motor.pos.y
  rider.releaseRider()
  check(motor.ballistic && rider.swingRider.inFlight, 'let go: flying, ballistic')
  let apex = startY
  for (let i = 0; i < 5 / dt && rider.swingRider.inFlight; i++) { frame(); apex = Math.max(apex, motor.pos.y) }
  const d = rider.swingRider.lastDistance ?? 0
  console.log(`  released at 37 deg from 75: ${d.toFixed(2)} m, apex ${(apex - startY).toFixed(2)} m above the seat`)
  check(d > 5.5 && d < 7, `lands 5.5-7 m out along the launch line (${d.toFixed(2)} m)`)
  check(!motor.ballistic && motor.grounded, 'ballistic clears on landing')

  // Pro at full height for the record (and to set medal numbers against the real ground).
  rider.seatRider('jump', 'pro')
  swingAt(85)
  untilForward(37)
  rider.releaseRider()
  flyUntilLanded()
  console.log(`  released at 37 deg from 85: ${rider.swingRider.lastDistance?.toFixed(2)} m`)
  rider.standUp()

  // Let-go timing: 32-42 deg is perfect (a little push and a slow-motion moment), early and late get hints.
  const g = (d: number) => P.gradeRelease((d * Math.PI) / 180)
  check(g(37) === 'perfect' && g(28) === 'good' && g(15) === 'early' && g(55) === 'late', 'let-go grades: 37 perfect, 28 good, 15 early, 55 late')
  check(rider.swingRider.releaseGrade === 'perfect' && rider.swingRider.slowMo > 0, 'a let-go at 37 deg is perfect and starts the slow-motion moment')
  rider.swingRider.slowMo = 0.55
  const first = rider.swingTimeScale(1 / 60)
  let after = 1
  for (let i = 0; i < 60; i++) after = rider.swingTimeScale(1 / 60)
  check(first < 0.4 && after === 1, `slow motion starts slow (${first.toFixed(2)}) and is back to normal within a second`)
}

// ---- Tabbed start card ----
const off = registerSwing(hm)
{
  const ring = ringOf()
  const groupItems = allInteractables().filter((i) => i.id.includes('swing'))
  check(groupItems.length === 1, `three swing games share one start interactable (${groupItems.map((i) => i.id).join(', ')})`)
  check(nearestInteractable(ring.x, ring.z)?.label === 'start Tree swing', 'the ring says "start Tree swing"')
  nearestInteractable(ring.x, ring.z)!.item.use()
  check(A.useActivityHud.getState().briefing === 'swing-free', 'first time the card opens on Free swing')
  A.cycleBriefing(-1)
  check(A.useActivityHud.getState().briefing === 'swing-shoe-kick', 'LB from the first tab wraps to Shoe Kick')
  A.cycleBriefing(1); A.cycleBriefing(1)
  check(A.useActivityHud.getState().briefing === 'swing-jump', 'RB twice: Swing Jump')
  setSwingLevel('easy')
  A.cycleCardOption()
  check(swingLevel() === 'pro' && mem.get('farm-adventure:swing:level') === 'pro', 'X on the card: Pro, remembered')
  A.cycleCardOption()
  A.closeBriefing()
  nearestInteractable(ring.x, ring.z)!.item.use()
  check(A.useActivityHud.getState().briefing === 'swing-jump', 'the card reopens on the last tab')
  A.closeBriefing()
  check(A.formatValue({ scoring: 'points', units: 'm', decimals: 1 }, 5.27) === '5.3 m', 'formatValue with decimals: 5.3 m')
  check(A.formatValue({ scoring: 'points', units: 'pts' }, 5.27) === '5 pts', '...and without, as before')
}

// ---- Free swing ----
{
  A.openBriefing('swing-free')
  A.confirmBriefing()
  check(rider.swingRider.seated && A.activityState().running?.id === 'swing-free', 'Free swing: seated straight away, no countdown')
  for (let i = 0; i < 40; i++) frame()
  frame({ getOff: true })
  check(!rider.swingRider.seated && A.activityState().running === null && A.activityState().lastResult === null, 'E gets you off and ends it, no result card')
  check(motor.collider.isEnabled(), '...standing again')
}

// ---- Swing Jump ----
{
  const landings: number[] = []
  const trails: number[] = []
  const offL = onGameEvent('swing:landed', (e) => { landings.push(e.distance); trails.push(e.trail.length / 3) })
  // Each landing leaves a peg, and the best jump's path is kept to beat.
  let pegsSeen = 0, bestTrailSeen = 0

  A.startActivity('swing-jump')
  for (let i = 0; i < 3.2 / dt; i++) frame()
  check(A.activityState().running?.phase === 'running' && rider.swingRider.seated, 'Swing Jump: seated, running after the countdown')
  for (let jump = 0; jump < 3; jump++) {
    // Pump at each turnaround until it's high, then let go in the window.
    let prev = Math.sign(rider.swingRider.state.omega)
    frame({ pump: true })
    for (let i = 0; i < 30 / dt && P.amplitude(rider.swingRider.state) < rad(70); i++) {
      const s = Math.sign(rider.swingRider.state.omega)
      frame({ pump: s !== prev })
      prev = s
    }
    untilForward(30 + jump * 3)
    frame({ release: true })
    flyUntilLanded()
    pegsSeen = Math.max(pegsSeen, swingScene.pegs.length)
    bestTrailSeen = Math.max(bestTrailSeen, swingScene.bestTrail?.length ?? 0)
    for (let i = 0; i < 1.6 / dt && !rider.swingRider.seated && A.activityState().running; i++) frame()
  }
  offL()
  const r = A.activityState()
  console.log('  jumps', landings.map((d) => d.toFixed(2)).join(', '))
  check(landings.length === 3, 'three jumps')
  check(trails.every((n) => n > 10), `each flight's path is recorded (${trails.join(', ')} points)`)
  check(pegsSeen >= 2 && bestTrailSeen > 30, `landing pegs (${pegsSeen}) and the best jump's arc (${bestTrailSeen / 3} points) are shown`)
  check(r.running === null && r.lastResult?.completed === true, 'finishes after the third landing')
  const best = Math.round(Math.max(...landings) * 10) / 10
  check(r.lastResult?.value === best && A.bestFor('swing-jump') === best, `score is the best jump, saved (${r.lastResult?.value} m)`)
  check(!rider.swingRider.seated && swingScene.lines === false, 'cleaned up: off the swing, no lines')
}

// ---- Shoe Kick ----
{
  A.startActivity('swing-shoe-kick')
  for (let i = 0; i < 3.2 / dt; i++) frame()
  check(swingScene.bale === BALE.start, `Shoe Kick: bale at ${BALE.start} m`)
  const b0 = baleSpot()
  const top = b0.y + BALE.height
  const kick = (pos: THREE.Vector3Like, vel: THREE.Vector3Like) => {
    rider.swingRider.onKick!(pos, vel)
    for (let i = 0; i < 2 / dt; i++) frame()
  }
  const score = () => A.activityState().running?.score ?? A.activityState().lastResult?.value
  kick({ x: b0.x, y: top + 1.5, z: b0.z }, { x: 0, y: -2, z: 0 })
  check(score() === 3 && swingScene.bale === BALE.start + 1 && swingScene.bootsOnTop === 1, `on top: 3 points, bale moves to ${BALE.start + 1} m (score ${score()}, bale ${swingScene.bale})`)
  const b1 = baleSpot()
  const back = launchPoint((swingScene.bale ?? 0) - 2.5)
  kick({ x: back.x, y: b1.y + 0.6, z: back.z }, { x: (b1.x - back.x) * 4, y: 1, z: (b1.z - back.z) * 4 })
  check(score() === 5, `side of the bale: +2 (score ${score()})`)
  const near = launchPoint((swingScene.bale ?? 0) - BALE.radius - 1)
  kick({ x: near.x, y: sampleHeight(hm, near.x, near.z) + 1, z: near.z }, { x: 0, y: -3, z: 0 })
  check(score() === 6, `1 m short of the bale: +1 (score ${score()})`)
  const far = launchPoint(1)
  kick({ x: far.x, y: sampleHeight(hm, far.x, far.z) + 1, z: far.z }, { x: 0, y: -3, z: 0 })
  check(score() === 6, `well short: nothing (score ${score()})`)
  check(A.activityState().running !== null, 'still running after 4 boots')
  // The fifth, for real off the swing: pump up and kick in the window.
  let prev = Math.sign(rider.swingRider.state.omega)
  frame({ pump: true })
  for (let i = 0; i < 30 / dt && P.amplitude(rider.swingRider.state) < rad(60); i++) {
    const s = Math.sign(rider.swingRider.state.omega)
    frame({ pump: s !== prev })
    prev = s
  }
  untilForward(30)
  frame({ release: true })
  check(rider.swingRider.seated, 'kicking keeps you on the swing')
  for (let i = 0; i < 4 / dt && A.activityState().running; i++) frame()
  const res = A.activityState().lastResult
  check(res?.completed === true && A.activityState().running === null, `finishes after the 5th boot comes down (${res?.value} pts)`)
  check(swingScene.bale === null && !rider.swingRider.seated, 'cleaned up: no bale, off the swing')
}

// ---- Pro: the slack rope drops you, and you're put back on ----
{
  A.startActivity('swing-shoe-kick')
  for (let i = 0; i < 3.2 / dt; i++) frame()
  rider.swingRider.level = 'pro'
  rider.swingRider.state.theta = rad(88)
  rider.swingRider.state.omega = 0
  frame()
  check(rider.swingRider.inFlight && !rider.swingRider.seated, 'Pro Shoe Kick: past 86 deg the slack rope drops you')
  flyUntilLanded()
  for (let i = 0; i < 1.7 / dt; i++) frame()
  check(rider.swingRider.seated && A.activityState().running?.id === 'swing-shoe-kick', '...and you are back on the seat to keep kicking')
  rider.dropRider()
  check(A.activityState().running === null && motor.collider.isEnabled(), 'fast travel off the swing stops the game')
}

// ---- Quit ----
{
  A.startActivity('swing-jump')
  for (let i = 0; i < 10; i++) frame()
  A.quitActivity()
  check(!rider.swingRider.seated && A.activityState().running === null && motor.collider.isEnabled(), 'quit mid-run: off the swing, nothing running')
}

off()
console.log(failed ? `${failed} failed` : 'all passed')
if (failed) process.exitCode = 1
