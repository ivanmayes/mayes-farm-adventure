/**
 * Headless check of Cross the Creek on the real farm data: the spot (water under the stones,
 * dry banks, clear of the west ford), every level's stones reachable, the balance rules
 * (an idle kid falls in on slippery stones, a steady one doesn't), saves, sinking stones,
 * falls back to the checkpoint, and bots crossing every level through the activity framework.
 *   npm run check:creek
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight } from '../src/terrain/heightmap.ts'
import { prepareWater, waterLevelAt } from '../src/world/water.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { layout } from '../src/world/layout.ts'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { performance: unknown }).performance ??= { now: () => Date.now() }

const { PlayerMotor, player } = await import('../src/player/motor.ts')
const A = await import('../src/games/activities.ts')
const B = await import('../src/games/creek/balance.ts')
const C = await import('../src/games/creek/course.ts')
const X = await import('../src/games/creek/cross.ts')
const { crosser, dropCrosser, tickCrosser } = await import('../src/games/creek/crosser.ts')
const { registerCreek, CREEK_DIFFICULTY, CATCH_MEDALS, courseFor } = await import('../src/games/creek/creek.ts')
const G = await import('../src/games/creek/ghost.ts')
const { placeById } = await import('../src/world/places.ts')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) } as Parameters<typeof treeSpots>[0]
;(hm as { treeCover?: Float32Array }).treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
treeSpots(hm); bluffRocks(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
world.step()
player.motor = new PlayerMotor(R, world, hm, new THREE.Vector3(-412, sampleHeight(hm, -412, -448) + 0.3, -448))
const off = registerCreek(hm)

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const dt = 1 / 60
const LEVELS = ['little', 'walker', 'master'] as const

// ---- The spot ----
{
  const water = waterLevelAt(C.CENTRE.x, C.CENTRE.z)
  check(Number.isFinite(water), `the middle of the crossing is in the creek (water ${water.toFixed(2)})`)
  check(water - sampleHeight(hm, C.CENTRE.x, C.CENTRE.z) > 0.8, 'deep enough to fall in properly (over 0.8 m in the middle)')
  check(!Number.isFinite(waterLevelAt(C.START.x, C.START.z)), 'the start ring is on dry ground')
  const ringY = sampleHeight(hm, C.START.x, C.START.z)
  const slope = Math.abs(sampleHeight(hm, C.START.x + 1, C.START.z) - sampleHeight(hm, C.START.x - 1, C.START.z)) / 2
  check(slope < 0.35, `the start ring is on flattish ground (${slope.toFixed(2)})`)
  check(!Number.isFinite(waterLevelAt(C.BELL.x, C.BELL.z)) && sampleHeight(hm, C.BELL.x, C.BELL.z) > water, 'the bell stands on the dry far bank')
  const ford = layout.paths.find((p) => p.id === 'west-ford')!
  const dFord = Math.min(...ford.points.map(([x, z]) => Math.hypot(x - C.CENTRE.x, z - C.CENTRE.z)))
  check(dFord > 15, `the stones keep clear of the west ford (${dFord.toFixed(1)} m)`)
  const place = placeById('creek')
  check(!!place && Math.hypot(place.at[0] - C.START.x, place.at[1] - C.START.z) < 3, 'the map marker is at the start ring')
  console.log(`     ring ground ${ringY.toFixed(2)}, water ${water.toFixed(2)}`)
}

// ---- Courses ----
for (const lv of LEVELS) {
  const c = courseFor(lv)
  const L = B.LEVELS[lv]
  // Every stone reachable from the start by ordinary hops (or long jumps where the level has them), and the far rock too.
  const seen = new Set([c.first])
  const q = [c.first]
  while (q.length) {
    const s = c.stones[q.shift()!]
    for (const n of s.next) if (!seen.has(n) && C.gap(s, c.stones[n]) <= L.longJump) { seen.add(n); q.push(n) }
  }
  check(seen.size === c.stones.length, `${lv}: all ${c.stones.length} stones reachable`)
  // The safe line is all ordinary hops.
  let s = c.stones[c.first], hops = 0, worst = 0
  while (s.i !== c.last && hops < 60) { const n = c.stones[s.next[0]]; worst = Math.max(worst, C.gap(s, n)); s = n; hops++ }
  check(s.i === c.last && worst <= L.hop, `${lv}: the safe line is ${hops} hops, longest ${worst.toFixed(2)} m (hop range ${L.hop})`)
  const small = c.stones.filter((st) => !st.checkpoint)
  const wet = small.filter((st) => Number.isFinite(waterLevelAt(st.x, st.z))).length
  check(wet >= small.length * 0.75, `${lv}: the small stones stand in the water (${wet} of ${small.length}; the rest on the gravel by the banks)`)
  check(c.stones.every((st) => st.y > c.water + 0.05), `${lv}: every top is above the water`)
  const kinds = new Set(c.stones.map((st) => st.kind))
  if (lv === 'little') check(!kinds.has('moss') && !kinds.has('sink'), 'little: no slippery or sinking stones')
  if (lv === 'master') check(kinds.has('sink') && kinds.has('moss'), 'master: sinking and mossy stones')
  if (lv !== 'little') {
    const forks = c.stones.filter((st) => st.next.length > 1)
    check(forks.length > 0, `${lv}: the line forks (${forks.length} rocks with two ways on)`)
  }
}

// ---- Side by side: a lane of stones per racer ----
for (const lv of LEVELS) {
  const lanes = Array.from({ length: C.MAX_LANES }, (_, k) => courseFor(lv, k))
  let closest = Infinity, dry = 0, small = 0
  for (const c of lanes.slice(1)) for (const st of c.stones) {
    for (const o of lanes) if (o !== c) for (const ot of o.stones) closest = Math.min(closest, C.gap(st, ot) - st.r - ot.r)
    if (!st.checkpoint) { small++; if (!Number.isFinite(waterLevelAt(st.x, st.z))) dry++ }
  }
  check(closest > 0.8 && dry <= small * 0.25 && lanes.every((c, k) => c.lane === k && c.stones.length === lanes[0].stones.length),
    `${lv}: ${C.MAX_LANES} lanes side by side, ${closest.toFixed(1)} m between lanes, ${small - dry} of ${small} extra small stones in the water`)
  const ford = layout.paths.find((p) => p.id === 'west-ford')!
  const dFord = Math.min(...lanes.flatMap((c) => c.stones.flatMap((st) => ford.points.map(([x, z]) => Math.hypot(x - st.x, z - st.z)))))
  check(dFord > 8, `${lv}: every lane keeps clear of the west ford (${dFord.toFixed(1)} m)`)
}
{
  // A lane crossing plays like the usual one.
  const s = X.newCross(courseFor('walker', 2), 3)
  s.locked = false
  const input = bot(s, 1)
  let t = 0
  while (s.phase !== 'done' && t < 120) { X.stepCross(s, dt, input()); t += dt }
  check(s.phase === 'done', `walker lane 2: a good player crosses (${t.toFixed(1)} s)`)
}

// ---- Balance ----
{
  const run = (kind: (typeof B.STONES extends Record<infer K, unknown> ? K : never), level: (typeof LEVELS)[number], lean: (bal: ReturnType<typeof B.newBalance>) => number, secs: number, seed = 5) => {
    const bal = B.newBalance()
    const rand = (await_rand(seed))
    let t = 0, out: string = 'ok', saves = 0
    while (t < secs) {
      const r = B.stepBalance(bal, dt, { lean: lean(bal), crouch: false }, { kind, level, t, gust: 0, rand })
      t += dt
      if (r === 'saved') saves++
      if (r === 'fall') { out = 'fall'; break }
    }
    return { out, t, saves }
  }
  function await_rand(seed: number) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
  const idle = run('moss', 'walker', () => 0, 20)
  check(idle.out === 'fall' && idle.t < 8, `walker: standing still on a mossy stone you fall in (${idle.t.toFixed(1)} s)`)
  const idleRock = run('rock', 'little', () => 0, 10)
  check(idleRock.out === 'ok', 'little: you can stand still on a big rock for 10 s')
  const idleLittle = run('dry', 'little', () => 0, 4)
  check(idleLittle.out === 'ok', 'little: standing still on a dry stone holds for 4 s')
  const good = run('moss', 'master', (bal) => B.botLean(bal, 1), 20)
  check(good.out === 'ok', 'master: tidy bumper taps keep you up on a mossy stone for 20 s')
  // Tip into a windmill, then hold the other side: saved.
  const bal = B.newBalance(); bal.th = 0.99; bal.w = 2
  let r = B.stepBalance(bal, dt, { lean: 0, crouch: false }, { kind: 'dry', level: 'walker', t: 0, gust: 0, rand: () => 0.5 })
  check(r === 'windmill', 'past the tipping point you windmill')
  let saved = false
  for (let k = 0; k < 40 && !saved; k++) saved = B.stepBalance(bal, dt, { lean: -1, crouch: false }, { kind: 'dry', level: 'walker', t: 0, gust: 0, rand: () => 0.5 }) === 'saved'
  check(saved && Math.abs(bal.th) < 1, 'holding the other bumper saves it')
  const bal2 = B.newBalance(); bal2.th = 1; bal2.wind = 0
  let fell = false
  for (let k = 0; k < 60 && !fell; k++) fell = B.stepBalance(bal2, dt, { lean: 1, crouch: false }, { kind: 'dry', level: 'master', t: 0, gust: 0, rand: () => 0.5 }) === 'fall'
  check(fell, 'leaning the wrong way while windmilling: in you go')
}

// ---- One crossing, rules ----
function bot(s: InstanceType<never> | ReturnType<typeof X.newCross>, skill: number, opts: { long?: boolean; side?: number; react?: number } = {}) {
  // Hops when steady; leans with a reaction delay.
  const hist: number[] = []
  const react = Math.round((opts.react ?? 0.12) * 60)
  return (): Parameters<typeof X.stepCross>[2] => {
    hist.push(B.botLean(s.bal, skill))
    const lean = hist.length > react ? hist[hist.length - 1 - react] : 0
    // A tidy player waits to be steady; a kid hops as soon as it's not wobbling much.
    const calm = skill > 0.8 ? Math.abs(s.bal.th) < 0.25 && Math.abs(s.bal.w) < 0.8 : Math.abs(s.bal.th) < 0.5
    const steadyNow = s.phase === 'stand' && calm && s.phaseT > (skill > 0.8 ? 0.25 : 0.5)
    return { lean, crouch: false, hop: steadyNow, long: !!opts.long, side: opts.side ?? 0 }
  }
}
function cross(lv: (typeof LEVELS)[number], skill: number, opts: { long?: boolean; side?: number; react?: number; seed?: number } = {}) {
  const s = X.newCross(courseFor(lv), opts.seed ?? 3)
  s.locked = false
  const events: string[] = []
  s.onEvent = (e) => events.push(e.kind)
  const input = bot(s, skill, opts)
  let t = 0
  while (s.phase !== 'done' && t < 240) { X.stepCross(s, dt, input()); t += dt }
  return { s, t, events }
}
{
  // Sinking stone: stand on it and it goes under.
  const c = courseFor('master')
  const s = X.newCross(c, 1)
  s.locked = false
  const sinkStone = c.stones.find((st) => st.kind === 'sink')!
  s.at = sinkStone.i
  s.checkpoint = c.first
  let fell = false
  s.onEvent = (e) => { if (e.kind === 'fall' && e.why === 'sank') fell = true }
  for (let k = 0; k < 60 * 5 && !fell; k++) X.stepCross(s, dt, { ...X.NO_CROSS_INPUT, lean: B.botLean(s.bal) })
  check(fell, 'master: wait on a sinking stone and it goes under')
  // A fall swims back to the checkpoint and stands again.
  let out = false
  s.onEvent = (e) => { if (e.kind === 'out') out = true }
  for (let k = 0; k < 60 * 12 && s.phase !== 'stand'; k++) X.stepCross(s, dt, X.NO_CROSS_INPUT)
  check(out && s.phase === 'stand' && s.at === c.first, 'after a fall you swim back and climb out on the last big rock')
  // A hop from a big wobble is a belly flop.
  const s2 = X.newCross(courseFor('walker'), 2)
  s2.locked = false
  s2.bal.th = 0.9
  let flop = false
  s2.onEvent = (e) => { if (e.kind === 'fall' && e.why === 'flop') flop = true }
  X.stepCross(s2, dt, { ...X.NO_CROSS_INPUT, hop: true })
  check(flop, 'hopping while wobbling hard is a belly flop')
  // The stick picks the quick line at a fork.
  const c3 = courseFor('walker')
  const fork = c3.stones[c3.first]
  const safe = C.hopTarget(c3, fork, 1, 0, 1.9, false), quick = C.hopTarget(c3, fork, 1, fork.next[1] !== undefined ? Math.sign(((c3.stones[fork.next[1]].x - fork.x) * X.facingDir(1).rx + (c3.stones[fork.next[1]].z - fork.z) * X.facingDir(1).rz)) : 0, 1.9, false)
  check(!!safe && !!quick && safe.i !== quick.i, 'at a fork the stick picks the other line')
}
// ---- Falling in: the whole splash, under, up, back out ----
function fallPhases(lv: (typeof LEVELS)[number]) {
  const s = X.newCross(courseFor(lv), 4)
  s.locked = false
  const seen: string[] = []
  const events: string[] = []
  s.onEvent = (e) => events.push(e.kind)
  for (let k = 0; k < 60 * 20 && !(seen.length > 1 && s.phase === 'stand'); k++) {
    X.stepCross(s, dt, { ...X.NO_CROSS_INPUT, lean: 1 })
    if (seen[seen.length - 1] !== s.phase) seen.push(s.phase)
    // Once in, let go so you climb out and stand again.
    if (s.phase === 'topple') { while (s.phase !== 'stand') { X.stepCross(s, dt, X.NO_CROSS_INPUT); if (seen[seen.length - 1] !== s.phase) seen.push(s.phase) } }
  }
  return { seen: seen.join(' > '), events }
}
{
  const w = fallPhases('walker')
  check(w.seen.includes('topple > under > surface > swim > climb > shake > stand') && ['splash', 'surface', 'out'].every((k) => w.events.includes(k)),
    `walker: falling in goes splash, under, bob up, swim, climb out, shake off (${w.seen})`)
  const l = fallPhases('little')
  check(l.seen.includes('topple > under > boing > shake > stand') && l.events.includes('boing'), `little: falling in springs you straight back onto the rock (${l.seen})`)
}

// ---- Crawdad Catch: a minute hopping back and forth after crawdads ----
function catchBot(lv: (typeof LEVELS)[number], skill: number, seed: number) {
  const s = X.newCross(courseFor(lv), seed, 'catch')
  s.locked = false
  const hist: number[] = []
  let turns = 0, golden = 0
  s.onEvent = (e) => { if (e.kind === 'turn') turns++; if (e.kind === 'crawdad' && e.value > 1) golden++ }
  let t = 0
  while (t < 60) {
    hist.push(B.botLean(s.bal, skill))
    const lean = hist.length > 8 ? hist[hist.length - 9] : 0
    const here = s.course.stones[s.at]
    // Go for the nearest crawdad along the creek.
    let target: (typeof here) | null = null
    for (const i of s.crawdads.keys()) { const st = s.course.stones[i]; if (!target || Math.abs(st.t - here.t) < Math.abs(target.t - here.t)) target = st }
    const ahead = target ? (here.t - target.t) * s.dir : 1
    const { rx, rz } = X.facingDir(s.dir)
    const lat = target ? (target.x - here.x) * rx + (target.z - here.z) * rz : 0
    const steadyNow = s.phase === 'stand' && Math.abs(s.bal.th) < 0.3 && s.phaseT > 0.25
    const turn = steadyNow && ahead < -0.3
    const side = Math.abs(lat) > 0.5 && Math.abs(ahead) < 2 ? Math.sign(lat) : 0
    // Long jump when an ordinary hop can't reach (Shale Master's quick line).
    const long = !X.aimedStone(s, { ...X.NO_CROSS_INPUT, side })
    X.stepCross(s, dt, { lean, crouch: false, hop: steadyNow && !turn, long, side, turn })
    t += dt
  }
  return { points: s.points, caught: s.caught, falls: s.falls, turns, golden, live: s.crawdads.size }
}
for (const lv of LEVELS) {
  const good = catchBot(lv, 1, 5)
  const kid = catchBot(lv, 0.5, 6)
  const m = CATCH_MEDALS[lv]
  check(good.turns > 0 && good.live === X.CATCH_LIVE && good.points >= m.silver,
    `${lv} catch: a good player gets ${good.points} (${good.caught} crawdads, ${good.golden} golden, ${good.falls} falls, ${good.turns} turns; silver ${m.silver}, gold ${m.gold})`)
  check(kid.points >= m.bronze || lv !== 'little', `${lv} catch: a slow kid gets ${kid.points} (${kid.falls} falls; bronze ${m.bronze})`)
}

for (const lv of LEVELS) {
  const good = cross(lv, 1)
  check(good.s.phase === 'done', `${lv}: a good player crosses (${good.t.toFixed(1)} s, ${good.s.falls} falls, ${good.s.hops} hops, ${good.s.caught} crawdads${good.s.turned ? ', there and back' : ''})`)
  const kid = cross(lv, 0.45, { react: 0.3, seed: 9 })
  if (lv === 'little') check(kid.s.phase === 'done' && kid.s.falls <= 2, `little: a slow kid crosses (${kid.t.toFixed(1)} s, ${kid.s.falls} falls)`)
  else console.log(`     ${lv} slow kid: ${kid.s.phase} in ${kid.t.toFixed(1)} s, ${kid.s.falls} falls`)
  if (lv === 'master') {
    const fast = cross(lv, 1, { long: true, side: 1 })
    check(fast.s.phase === 'done', `master: the long-jump line works too (${fast.t.toFixed(1)} s, ${fast.s.falls} falls, ${fast.s.hops} hops)`)
  }
  if (lv === 'master') check(good.events.includes('turn') && good.events.includes('gust'), 'master: rang the bell and crossed home; the current gusted')
}

// ---- Through the activity framework and the character ----
{
  for (const lv of LEVELS) {
    CREEK_DIFFICULTY.set(lv)
    const st = A.startOf(A.activitySpec(`creek-cross`)!)!
    player.motor.teleport(new THREE.Vector3(st.x, sampleHeight(hm, st.x, st.z) + 0.1, st.z))
    A.startActivity('creek-cross')
    check(crosser.on && crosser.state!.locked, `${lv}: start puts you on Launch Rock, waiting for Go`)
    const s = crosser.state!
    const input = bot(s, 1)
    let t = 0
    let result: ReturnType<typeof A.useActivityHud.getState>['result'] = null
    while (t < 200) {
      A.tickActivities(dt, player.motor.pos)
      tickCrosser(dt, crosser.on ? input() : X.NO_CROSS_INPUT)
      t += dt
      result = A.useActivityHud.getState().result
      if (result) break
    }
    check(!!result && result.completed, `${lv}: finished through the framework (${result?.value.toFixed(1)} s)`)
    check(!crosser.on && player.motor.collider.isEnabled(), `${lv}: off the stones afterwards, collider back on`)
    A.dismissResult()
  }
  // The best crossing left a ghost that plays back; a slower one doesn't replace it.
  const ghost = G.loadCreekGhost('master')
  const mid = ghost && G.ghostAt(ghost, 2)
  check(!!ghost && !!mid && Number.isFinite(mid.y) && !G.ghostAt(ghost, ghost.path.length), `a finished crossing leaves its ghost (${ghost ? (ghost.path.length / 4) : 0} samples, ${ghost?.score.toFixed(1)} s)`)
  const slower = G.newRecorder(); slower.path.push(0, 0, 0, 0, 1, 1, 1, 1)
  check(ghost !== null && !G.saveCreekGhost('master', ghost.score + 5, slower) && G.loadCreekGhost('master')!.score === ghost.score, 'a slower run keeps the old ghost')

  // Crawdad Catch through the framework: a minute, then a points result.
  CREEK_DIFFICULTY.set('walker')
  A.startActivity('creek-catch')
  {
    const s = crosser.state!
    check(crosser.on && s.mode === 'catch' && s.crawdads.size === X.CATCH_LIVE, 'catch: start puts you on Launch Rock with crawdads out')
    let result: ReturnType<typeof A.useActivityHud.getState>['result'] = null
    for (let k = 0; k < 60 * 70 && !result; k++) {
      A.tickActivities(dt, player.motor.pos)
      tickCrosser(dt, crosser.on ? { ...X.NO_CROSS_INPUT, lean: B.botLean(s.bal), hop: s.phase === 'stand' && s.phaseT > 0.4 && Math.abs(s.bal.th) < 0.3 } : X.NO_CROSS_INPUT)
      result = A.useActivityHud.getState().result
    }
    check(!!result && result.completed && result.value === s.points && !crosser.on, `catch: the minute ends with a points result (${result?.value})`)
    A.dismissResult()
  }

  // Quit mid-crossing: off the stones.
  CREEK_DIFFICULTY.set('walker')
  A.startActivity('creek-cross')
  for (let k = 0; k < 60 * 5; k++) { A.tickActivities(dt, player.motor.pos); tickCrosser(dt, X.NO_CROSS_INPUT) }
  A.quitActivity()
  check(!crosser.on && player.motor.collider.isEnabled(), 'quitting takes you off the stones')

  // Fast travel mid-crossing (the Player travel effect drops the crosser, then teleports):
  // when the run cancels for leaving, you stay where you travelled to.
  A.startActivity('creek-cross')
  for (let k = 0; k < 60 * 5; k++) { A.tickActivities(dt, player.motor.pos); tickCrosser(dt, X.NO_CROSS_INPUT) }
  dropCrosser()
  const away = new THREE.Vector3(-300, sampleHeight(hm, -300, -300) + 0.3, -300)
  player.motor.teleport(away)
  for (let k = 0; k < 30 && A.activeRun(); k++) A.tickActivities(dt, player.motor.pos)
  const p = player.motor.pos
  check(!A.activeRun() && Math.hypot(p.x - away.x, p.z - away.z) < 1, `fast travel mid-crossing: you stay where you went (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`)
}

off()
console.log(failed ? `\n${failed} FAILED` : '\nall ok')
process.exit(failed ? 1 : 0)
