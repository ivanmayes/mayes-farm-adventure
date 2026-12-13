/**
 * Headless check of bluff climbing on the real farm data: the stretched climbing bluff in the north woods (height,
 * rock never under the terrain), every route built and climbable as its grade promises, the
 * rules (grip, rests, top rope, jumps, loose blocks, chalk) and every route's game played to the
 * top by a bot on both levels, through the activity framework and the character motor, ending
 * stood on top. Also the Bluff Run from the pasture, and the west bluff left at its real height.
 *   npm run check:climbing
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight, slopeDegrees } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { stretchBluffs, STRETCH, raiseAt, setStretched, useStretch } from '../src/world/bluffStretch.ts'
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
const A = await import('../src/games/activities.ts')
const { face, facePoint } = await import('../src/games/climbing/face.ts')
const { routes, solve, routeStart, routePoint } = await import('../src/games/climbing/routes.ts')
const C = await import('../src/games/climbing/climb.ts')
const { climber, tickClimber, NO_CLIMB_INPUT } = await import('../src/games/climbing/climber.ts')
const { tickRaise } = await import('../src/games/climbing/raise.ts')
const { registerClimbing, CLIMB_DIFFICULTY, BLUFF_RUN, CAIRN, bluffLog } = await import('../src/games/climbing/climbingGames.ts')
const Coach = await import('../src/games/climbing/coach.ts')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) } as Parameters<typeof treeSpots>[0]
;(hm as { treeCover?: Float32Array }).treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
const sw = buildStaticColliders(R, world, hm)
// The climbing bluff rises and falls during play: the physics ground follows (as Player.tsx does).
useStretch.subscribe(() => sw.refreshTerrain())
world.step()
const real = hm.heights.slice()

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const dt = 1 / 60

const off = registerClimbing(hm)

// ---- Raised only during a climb (Ivan, 2026-12-07) ----
{
  let same = true
  for (let i = 0; i < real.length; i++) if (Math.abs(hm.heights[i] - real[i]) > 1e-3) { same = false; break }
  check(same && !useStretch.getState().on, 'the open world keeps the real bluff (nothing raised after loading)')
  setStretched(hm, true)
  check(sampleHeight(hm, 535, 43) > sampleHeight({ meta, heights: real } as typeof hm, 535, 43) + 10, 'raised for a climb: the ground behind Phoebe Ledge is 10+ m up')
}

// ---- The face ----
{
  check(face.ready && face.length > 290, `climbing bluff face traced (${face.length.toFixed(0)} m)`)
  let poke = 0, n = 0, maxH = 0
  for (const c of face.cols) {
    const h = c.top.y - c.foot.y
    maxH = Math.max(maxH, h)
    for (let f = 0.05; f < 1; f += 0.05) { const p = facePoint(c.s, f * h); n++; if (sampleHeight(hm, p.x, p.z) > p.y + 0.05) poke++ }
  }
  check(poke === 0, `the rock is never under the terrain (${poke} of ${n} samples)`)
  check(maxH > 25 && maxH < 40, `stretched x${STRETCH}: tallest face ${maxH.toFixed(1)} m (25..40)`)
}

// ---- The west bluff stays real (Ivan, 2026-12-07: the stretch spoiled the view, so the game moved) ----
{
  let moved = 0
  for (let x = -460; x <= -120; x += 2) for (let z = -260; z <= 160; z += 2) if (raiseAt(x, z) !== 0) moved++
  check(moved === 0, `the west bluff is not stretched (${moved} spots raised)`)
}

// ---- Routes ----
{
  check(routes.length === 5, `5 routes (${routes.map((r) => r.id).join(', ')})`)
  for (const r of routes) {
    const easy = r.grade === 'green' || r.grade === 'blue'
    const noJump = solve(r.holds, { dyno: false, loose: r.grade === 'blue' })
    const withJump = solve(r.holds, { dyno: true, loose: true })
    if (easy) check(noJump > 0, `${r.id} (${r.grade}, ${r.height.toFixed(1)} m) climbs without a jump in ${noJump} moves`)
    else check(noJump < 0 && withJump > 0, `${r.id} (${r.grade}, ${r.height.toFixed(1)} m) needs its jumps (${withJump} moves with them)`)
    check(r.holds.filter((h) => h.fossil).length === 3, `${r.id} has 3 fossils`)
    check(r.rests.length >= (r.grade === 'black' ? 3 : 4), `${r.id} has ${r.rests.length} rest ledges`)
    const st = routeStart(r)
    const slope = slopeDegrees(hm, st.x, st.z, 1.5)
    check(slope < 33, `${r.id} start ring on walkable ground (${slope.toFixed(0)} deg)`)
  }
}

// ---- Rules ----
{
  const r = routes.find((x) => x.id === 'phoebe')!
  const s = C.newClimb(r, 'climber')
  // Hanging off two crimps drains grip and the top rope brings you back to the start ledge.
  const crimps = r.holds.map((h, i) => [h, i] as const).filter(([h]) => h.type === 'crimp')
  s.l = crimps[0][1]; s.r = crimps[1][1]
  let t = 0
  while (s.falls === 0 && t < 60) { C.stepClimb(s, dt); t += dt }
  check(s.falls === 1 && s.l === s.checkpoint[0], `out of grip on crimps after ${t.toFixed(1)} s: the rope lowers you to the rest ledge`)
  // Resting on two ledges gets it back.
  const k = C.newClimb(r, 'kid')
  const rest = r.rests[1]
  k.l = rest[0]; k.r = rest[1]; k.grip = 30
  for (let i = 0; i < 60; i++) C.stepClimb(k, dt)
  check(k.grip > 45, `resting on a ledge pair refills grip (30 -> ${k.grip.toFixed(0)} in 1 s)`)
  // Chalk.
  const c = C.newClimb(r, 'kid'); c.grip = 50
  check(C.useChalk(c) && c.grip === 80 && c.chalk === 2, 'chalk: +30 grip, 3 uses')
  // A jump caught in the window, a jump missed, an early press remembered.
  const red = routes.find((x) => x.id === 'cedar')!
  for (const [when, expect] of [[0.7, 'catch'], [0.15, 'fall'], [0.42, 'catch']] as const) {
    const j = C.newClimb(red, 'climber')
    // Find a pair of holds where some hold is only a jump away.
    let found = false
    for (let a = 0; a < red.holds.length && !found; a++) for (let bb = 0; bb < red.holds.length && !found; bb++) {
      if (a === bb) continue
      j.l = a; j.r = bb
      const target = red.holds.findIndex((_, i) => C.reach(j, 'l', i) === 2)
      if (target < 0) continue
      found = true
      C.tryMove(j, target, 'l')
      while (j.dyno && j.dyno.p < when) C.stepClimb(j, 1 / 120)
      C.catchDyno(j)
      for (let i = 0; i < 30; i++) C.stepClimb(j, 1 / 120)
      const caught = j.l === target && j.r === target
      check(expect === 'catch' ? caught : j.falls === 1, `jump pressed at ${when}: ${expect === 'catch' ? 'caught' : 'missed, caught by the rope'}`)
    }
  }
  // Loose block (Climber) breaks after 2 s; (Kid) holds.
  const blue = routes.find((x) => x.id === 'phoebe')!
  const li = blue.holds.findIndex((h) => h.type === 'loose')
  if (li >= 0) {
    for (const lv of ['climber', 'kid'] as const) {
      const s2 = C.newClimb(blue, lv)
      s2.l = li; s2.r = 2
      for (let i = 0; i < 60 * 3; i++) C.stepClimb(s2, dt)
      const broke = s2.events.some((e) => e.kind === 'loose')
      check(lv === 'climber' ? broke : !broke, `loose block on ${lv}: ${broke ? 'breaks' : 'holds'}`)
    }
  }
}

// ---- Every route's game, both levels, played by a bot to the top ----
const motor = new PlayerMotor(R, world, hm, new THREE.Vector3(506, sampleHeight(hm, 506, 47) + 0.3, 47))
player.motor = motor

/** One frame like the game: the player (motor or climber), then the activities. */
function frame(inp = NO_CLIMB_INPUT, wish?: THREE.Vector3) {
  if (climber.on) tickClimber(dt, inp)
  else motor.step(dt, { wishX: wish?.x ?? 0, wishZ: wish?.z ?? 0, up: false, down: false, sprint: true, jump: false, toggleFly: false, analog: true })
  world.step()
  A.tickActivities(dt, { x: motor.pos.x, z: motor.pos.z })
}

/** Plays like a player who only presses "reach" (Space / A), chalking when low, catching jumps mid-window. */
function botClimb(maxS: number) {
  let t = 0, wait = 0
  while (climber.on && t < maxS) {
    t += dt
    const s = climber.state
    let inp = NO_CLIMB_INPUT
    wait -= dt
    if (s && climber.phase === 'climb' && !climber.locked && wait <= 0) {
      const [lo, hi] = C.JUMP_WINDOW[s.level]
      if (s.dyno) { if (s.dyno.p > (lo + hi) / 2) { inp = { ...NO_CLIMB_INPUT, reach: true }; wait = 0.1 } }
      else if (s.busy === 0 && s.falling === 0) {
        if (C.resting(s) && s.grip < 85) { /* rest */ }
        else if (s.grip < 22 && s.chalk > 0) { inp = { ...NO_CLIMB_INPUT, chalk: true }; wait = 0.2 }
        else { inp = { ...NO_CLIMB_INPUT, reach: true }; wait = 0.25 }
      }
    }
    frame(inp)
  }
  return t
}

// ---- The lesson on a first climb (Ivan, 2026-12-13): it stops, waits for each thing, then lets go ----
{
  CLIMB_DIFFICULTY.set('kid')
  const r = routes.find((x) => x.id === 'notch')!
  const st = routeStart(r)
  motor.teleport(new THREE.Vector3(st.x, sampleHeight(hm, st.x, st.z) + 0.2, st.z))
  for (let i = 0; i < 10; i++) frame()
  A.startActivity('climb-notch')
  for (let i = 0; i < 60 * 3.5; i++) frame()
  const snap = () => Coach.coachSnapshot()
  check(snap().step === 'reach' && snap().left === 5, `lesson: first step up after Go (${snap().step}, ${snap().left} to go)`)
  const g0 = climber.state!.grip
  for (let i = 0; i < 60 * 3; i++) frame()
  check(A.activeRun()!.elapsed === 0 && climber.state!.grip === g0 && climber.state!.time === 0, 'lesson: the clock and the grip stand still while it waits')
  const order: string[] = [snap().step!]
  for (let k = 0; k < 12 && snap().step; k++) {
    frame({ ...NO_CLIMB_INPUT, reach: true })
    for (let i = 0; i < 40; i++) frame()
    if (snap().step && snap().step !== order[order.length - 1]) order.push(snap().step!)
  }
  check(order.join(',') === 'reach,stick,holds,grip,height,stars', `lesson: steps in order (${order.join(',')})`)
  check(climber.state!.l + climber.state!.r > 1 && !snap().learned, 'lesson: two moves made; not learned until a top')
  for (let i = 0; i < 60; i++) frame()
  check(A.activeRun()!.elapsed > 0.9, `lesson over: the clock runs (${A.activeRun()!.elapsed.toFixed(2)} s)`)
  A.cancelActivity()
  for (let i = 0; i < 10; i++) frame()
  check(!climber.on && !Coach.useClimbCoach.getState().step, 'quit mid-climb: off the wall, no coach card left up')
  // The timed bot climbs below play without the coach.
  Coach.coachSettings.enabled = false
}

for (const r of routes) {
  for (const lv of ['kid', 'climber'] as const) {
    CLIMB_DIFFICULTY.set(lv)
    const st = routeStart(r)
    motor.teleport(new THREE.Vector3(st.x, sampleHeight(hm, st.x, st.z) + 0.2, st.z))
    for (let i = 0; i < 10; i++) frame()
    A.startActivity(`climb-${r.id}`)
    check(climber.on && climber.locked, `${r.id} ${lv}: on the wall and waiting for Go`)
    const t = botClimb(240)
    const res = A.useActivityHud.getState().result
    // Two seconds stood still: still up there (not slid back off the lip).
    for (let i = 0; i < 120; i++) frame()
    const standY = motor.pos.y, ground = sampleHeight(hm, motor.pos.x, motor.pos.z)
    const s = climber.lastState!
    check(!!res?.completed && !climber.on && Math.abs(standY - ground) < 0.4 && ground > r.holds[0].y + r.height * 0.6 + (routePoint(r, 0, 0).y - 1),
      `${r.id} ${lv}: topped out in ${res?.value.toFixed(1)} s (bot ${t.toFixed(0)} s, ${s.falls} falls, ${s.fossils.size} fossils, best streak ${s.bestStreak}) and stood on top at ${standY.toFixed(1)} m`)
  }
}

// Letting go lowers you to the ground and ends the run.
{
  CLIMB_DIFFICULTY.set('kid')
  const r = routes.find((x) => x.id === 'notch')!
  const st = routeStart(r)
  motor.teleport(new THREE.Vector3(st.x, sampleHeight(hm, st.x, st.z) + 0.2, st.z))
  A.startActivity('climb-notch')
  for (let i = 0; i < 60 * 4; i++) frame()
  for (let i = 0; i < 12; i++) { frame({ ...NO_CLIMB_INPUT, reach: true }); for (let k = 0; k < 40; k++) frame() }
  const hi = climber.state ? Math.max(r.holds[climber.state.l].y, r.holds[climber.state.r].y) : 0
  for (let i = 0; i < 60 * 1.2; i++) frame({ ...NO_CLIMB_INPUT, letGo: true })
  for (let i = 0; i < 60 * 6 && climber.on; i++) frame()
  const res = A.useActivityHud.getState().result
  check(!climber.on && res !== null && !res.completed && Math.abs(motor.pos.y - sampleHeight(hm, motor.pos.x, motor.pos.z)) < 0.4,
    `hold let-go at ${hi.toFixed(1)} m: lowered to the ground, run ended`)
}

// ---- Bluff Run: creek -> Phoebe Ledge -> cairn ----
{
  CLIMB_DIFFICULTY.set('kid')
  motor.teleport(new THREE.Vector3(BLUFF_RUN.start.x, sampleHeight(hm, BLUFF_RUN.start.x, BLUFF_RUN.start.z) + 0.2, BLUFF_RUN.start.z))
  const slope = slopeDegrees(hm, BLUFF_RUN.start.x, BLUFF_RUN.start.z, 2)
  check(slope < 10, `Bluff Run starts on flat ground (${slope.toFixed(0)} deg)`)
  A.startActivity('bluff-run')
  for (let i = 0; i < 60 * 3.2; i++) frame()
  // Steer straight at the target (the run's pathing is the player's job; the bot is helped by teleporting near the foot).
  const phoebe = routes.find((x) => x.id === 'phoebe')!
  const foot = routeStart(phoebe)
  motor.teleport(new THREE.Vector3(foot.x + 1, sampleHeight(hm, foot.x + 1, foot.z) + 0.2, foot.z))
  for (let i = 0; i < 20 && !climber.on; i++) frame()
  check(climber.on, 'Bluff Run: grabbed Phoebe Ledge at its foot')
  botClimb(240)
  check(!climber.on && A.activeRun()?.spec.id === 'bluff-run', 'Bluff Run: over the top, the run goes on to the cairn')
  const w = new THREE.Vector3()
  for (let i = 0; i < 60 * 60 && A.activeRun(); i++) {
    w.set(CAIRN.x - motor.pos.x, 0, CAIRN.z - motor.pos.z).normalize()
    frame(NO_CLIMB_INPUT, w)
  }
  const res = A.useActivityHud.getState().result
  check(!!res?.completed && res.name === 'Bluff Run', `Bluff Run finished at the cairn in ${res?.value.toFixed(1)} s`)
  check(bluffLog.tops >= 11, `the cairn grew a stone for every top (${bluffLog.tops})`)
}

// ---- Walk away after the climbing: it goes back to the real bluff, and you with it ----
{
  check(useStretch.getState().on, 'still raised right after the Bluff Run (you are on top)')
  const yOnTop = motor.pos.y, dyHere = raiseAt(motor.pos.x, motor.pos.z)
  tickRaise()
  check(useStretch.getState().on, 'stays raised while you are near the face')
  // Walk off east, along the top, then far away.
  motor.teleport(new THREE.Vector3(CAIRN.x + 80, sampleHeight(hm, CAIRN.x + 80, CAIRN.z) + 0.1, CAIRN.z))
  const dy = raiseAt(motor.pos.x, motor.pos.z), y0 = motor.pos.y
  tickRaise()
  let same = true
  for (let i = 0; i < real.length; i++) if (Math.abs(hm.heights[i] - real[i]) > 1e-3) { same = false; break }
  check(!useStretch.getState().on && same, `lowered once you walk away; the ground is the survey again (on top it was ${dyHere.toFixed(1)} m up at ${yOnTop.toFixed(1)} m)`)
  check(Math.abs(motor.pos.y - (y0 - dy)) < 0.05, `and you went down with it (${dy.toFixed(1)} m)`)
}

off()
console.log(failed ? `\n${failed} check(s) failed` : '\nall climbing checks passed')
if (failed) process.exitCode = 1
