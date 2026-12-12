/**
 * Headless check of the race time trials (src/games/race/) on the real farm data:
 * the courses (water, slopes, things in the way), the Dirt Rally props, and a bot
 * that races every course on every ride with real vehicle and character physics.
 * Its times set the medals (medals.ts: gold = bot x 1.12). Then the activities:
 * cards, levels, last gate, finishing, bests per level.
 *   npm run check:race                      # everything
 *   npm run check:race -- bot rally atv     # just the bot, one course / ride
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
const { PlayerMotor } = await import('../src/player/motor.ts')
const { BIG_AIR, BIG_AIR_LANE, COURSES, courseById, RIDES, raceCourse, drivenLine, lineLength, startPose, ringSpot, angleDiff } = await import('../src/games/race/courses.ts')
const { buildRallyColliders, rallyPieces } = await import('../src/games/race/props.ts')
const { MEDAL_BASE, medalTimes } = await import('../src/games/race/medals.ts')
const { CourseRun } = await import('../src/games/course.ts')
const { lookahead, bendAhead, fullLine } = await import('../src/games/race/line.ts')
const { gateHit, gateNearMiss, stepGates } = await import('../src/games/race/gates.ts')
const { registerRaces, raceState, RACE_DIFFICULTY, LAST_GATE_COST, tickRaceReturn } = await import('../src/games/race/race.ts')
const { driveHelp } = await import('../src/vehicles/garage.ts')
const act = await import('../src/games/activities.ts')
const { player } = await import('../src/player/motor.ts')
const { garage } = await import('../src/vehicles/garage.ts')
const { playerRequests } = await import('../src/games/playerApi.ts')
const { frameInput } = await import('../src/controls/frameInput.ts')
const { loadGhost } = await import('../src/games/race/ghost.ts')
const { medalFor } = await import('../src/games/race/medals.ts')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm: Heightmap = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
if (existsSync('public/terrain/trees.bin')) hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
if (existsSync('public/terrain/cedar.bin')) hm.cedar = new Uint8Array(readFileSync('public/terrain/cedar.bin'))
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
world.timestep = 1 / 60
// Trees and rocks stream in round whoever is moving, as in the game (all at once is ~9 ms a step).
const statics = buildStaticColliders(R, world, hm, { stream: true })
world.step()

const args = process.argv.slice(3)
const part = args[0]
let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const r1 = (n: number) => Math.round(n * 10) / 10

type P = [number, number]
/** Blocked at (x, z): a tree, rock, building or prop in a 1 m ball at chest height. */
const ball = new R.Ball(1)
const blockedAt = (x: number, z: number) => (statics.streamAround([{ x, z }]), !!world.intersectionWithShape({ x, y: sampleHeight(hm, x, z) + 1.3, z }, { x: 0, y: 0, z: 0, w: 1 }, ball,
  undefined, undefined, undefined, undefined, (c) => c.shapeType() !== R.ShapeType.HeightField))

if (!part || part === 'courses') {
  console.log('\n== courses ==')
  for (const c of COURSES) {
    const line = drivenLine(c)
    let deep = 0, steep = 0, blocked: string[] = []
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1], [bx, bz] = line[i]
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2)
      for (let k = 0; k < n; k++) {
        const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n
        const g = sampleHeight(hm, x, z)
        const w = waterLevelAt(x, z) - g, sl = slopeDegrees(hm, x, z, 2)
        if (args[1] === 'v' && (w > 0.3 || sl > 24)) console.log(`    ${Math.round(x)},${Math.round(z)} water ${r1(w)} slope ${Math.round(sl)}`)
        deep = Math.max(deep, w)
        steep = Math.max(steep, sl)
        if (blockedAt(x, z)) blocked.push(`${Math.round(x)},${Math.round(z)}`)
      }
    }
    console.log(`  ${c.name}: ${Math.round(lineLength(line) * (c.laps ?? 1))} m, deepest water ${r1(Math.max(0, deep))} m, steepest ${Math.round(steep)} deg, blocked at ${blocked.length ? blocked.slice(0, 12).join(' ') : 'nowhere'}`)
    // Farm Tour wades the creek south of the valley (~0.9 m for ~10 m): the bot below has to get through it.
    check(deep < (c.id === 'tour' ? 1 : 0.45), `${c.name}: no water deeper than an ATV wades${c.id === 'tour' ? ' (bar the tour\'s creek crossing)' : ''}`)
    check(blocked.length === 0, `${c.name}: nothing solid on the line`)
    const [rx, rz] = ringSpot(c)
    const ok = !blockedAt(rx, rz) && waterLevelAt(rx, rz) < sampleHeight(hm, rx, rz) && slopeDegrees(hm, rx, rz, 2) < 12
    check(ok, `${c.name}: start ring (${rx.toFixed(0)}, ${rz.toFixed(0)}) on clear, dry, flat ground (slope ${Math.round(slopeDegrees(hm, rx, rz, 2))})`)
  }
  console.log(`  rally props: ${rallyPieces(hm).length} pieces`)
}
// The rally props go in after the line check: they're meant to be driven over.
buildRallyColliders(R, world, hm)
world.step()

// ---- Big Air: every ride flat out down the lane, off the lip ----
if (!part || part === 'bigair') {
  console.log('\n== big air ==')
  const [[sx, sz], [, ez]] = BIG_AIR_LANE.points
  for (const kind of ['atv', 'utv', 'pickup', 'truck', 'tractor'] as const) {
    const v = new VehicleSim(R, world, hm, SPECS[kind], sx, sz, BIG_AIR.heading)
    if (v.spec.switchable4wd) v.fourWD = true
    for (let i = 0; i < 60; i++) { v.step(1 / 60, NO_CONTROLS); world.step() }
    let t = 0, air = 0, maxAir = 0, top = 0, peak = -Infinity, minUp = 1, landedUp = 1
    let launched = false
    while (t < 40 && v.pos.z > ez + 20) {
      // Hold x on the lane centre, nose north.
      const err = angleDiff(Math.atan2(-(sx - v.pos.x) * 0.15, 1), v.heading)
      statics.streamAround([v.pos])
      v.step(1 / 60, { ...NO_CONTROLS, throttle: 1, steer: THREE.MathUtils.clamp(-err * 2, -1, 1) })
      world.step()
      t += 1 / 60
      top = Math.max(top, v.speed)
      peak = Math.max(peak, v.pos.y - sampleHeight(hm, v.pos.x, v.pos.z))
      if (v.wheelsInContact === 0) { air += 1 / 60; if (air > maxAir) maxAir = air; if (air > 0.3) launched = true }
      else { if (air > 0.3) landedUp = v.up.y; air = 0 }
      if (launched) minUp = Math.min(minUp, v.up.y)
      if (launched && v.pos.z < BIG_AIR.z - BIG_AIR.len - 1.5 - BIG_AIR.down - 15 && v.wheelsInContact > 0) break
    }
    const upright = v.up.y > 0.6
    console.log(`  ${kind}: top ${r1(top)} m/s, air ${r1(maxAir)} s, peak ${r1(peak)} m over ground, landed up ${r1(landedUp)}, now up ${r1(v.up.y)} at ${Math.round(v.pos.x)},${Math.round(v.pos.z)}`)
    if (kind === 'tractor') check(upright, `Big Air / tractor: still upright after the ramp (up ${r1(v.up.y)})`)
    else check(maxAir > (kind === 'utv' ? 1.2 : 2.5), `Big Air / ${kind}: ${r1(maxAir)} s of air (want > ${kind === 'utv' ? 1.2 : 2.5})`)
    v.dispose()
  }
}

// ---- The bot: pure pursuit along the line, slowing for bends ahead ----
interface BotRun { time: number; finished: boolean; resets: number; maxAir: number; note: string }
function botVehicle(c: (typeof COURSES)[number], kind: 'atv' | 'pickup' | 'tractor', level: 'normal', care = 1): BotRun {
  const ride = RIDES.find((r) => r.vehicle === kind)!
  const course = raceCourse(c, ride, level)
  const run = new CourseRun(course, hm)
  const st = startPose(c)
  const v = new VehicleSim(R, world, hm, SPECS[kind], st.x, st.z, st.heading)
  if (v.spec.switchable4wd) v.fourWD = true
  for (let i = 0; i < 60; i++) { v.step(1 / 60, NO_CONTROLS); world.step() }
  const line = fullLine(c)
  let i = 0, t = 0, resets = 0, slowFor = 0, maxAir = 0, airFor = 0, note = ''
  const prev = new THREE.Vector3(), cur = new THREE.Vector3()
  const top = SPECS[kind].engine.topSpeed
  while (t < c.cutoff) {
    const la = lookahead(line, i, v.pos.x, v.pos.z, THREE.MathUtils.clamp(Math.abs(v.speed) * 0.5, 4, 8))
    i = la.i
    const want = Math.atan2(-(la.p[0] - v.pos.x), -(la.p[1] - v.pos.z))
    const err = angleDiff(want, v.heading)
    const bend = bendAhead(line, i, Math.max(15, v.speed * 3))
    const vmax = care * Math.min(top, bend > 1.2 ? 7 : bend > 0.7 ? 10 : bend > 0.35 ? 15 : top)
    const ctl = { ...NO_CONTROLS, steer: THREE.MathUtils.clamp(-err * 2.2, -1, 1), throttle: v.speed < vmax ? 1 : 0, brake: v.speed > vmax + 2 ? 0.6 : 0 }
    prev.copy(v.pos)
    statics.streamAround([v.pos])
    v.step(1 / 60, ctl)
    world.step()
    t += 1 / 60
    cur.copy(v.pos)
    const e = run.update(prev, cur)
    if (process.env.DBG && Math.round(t * 60) % 30 === 0) console.log(`    t ${r1(t)} pos ${r1(v.pos.x)},${r1(v.pos.z)} v ${r1(v.speed)} h ${r1(v.heading)} want ${r1(want)} steer ${r1(ctl.steer)} thr ${ctl.throttle} gate ${run.next} wheels ${v.wheelsInContact} ${v.stuck}`)
    if (e === 'finish') { v.dispose(); return { time: t, finished: true, resets, maxAir, note } }
    if (v.wheelsInContact === 0) { airFor += 1 / 60; maxAir = Math.max(maxAir, airFor) } else airFor = 0
    // Stuck or rolled: what "last gate" does in the game, back to the last gate passed.
    slowFor = Math.abs(v.speed) < 1 ? slowFor + 1 / 60 : 0
    if (slowFor > 4 || v.up.y < 0.3 || v.flooded) {
      resets++
      note += ` reset@${Math.round(v.pos.x)},${Math.round(v.pos.z)}(${v.stuck || (v.up.y < 0.3 ? 'flipped' : v.flooded ? 'flooded' : 'slow')})`
      const g = run.next > 0 ? course.gates[run.next - 1] : null
      const back = g ?? { x: st.x, z: st.z, heading: st.heading }
      v.place(back.x, back.z, back.heading)
      i = lookahead(line, 0, back.x, back.z, 0).i
      // Find the right point index for this lap: nearest point at/after the gate's place in the full line.
      let bestI = i, bestD = Infinity
      for (let j = Math.max(0, i - 2); j < line.length; j++) { const d = Math.hypot(line[j][0] - back.x, line[j][1] - back.z); if (d < bestD - 0.01 && j <= estimateIndex(run, course.gates.length, line.length) + 20) { bestD = d; bestI = j } }
      i = bestI
      slowFor = 0
      if (resets > 12) break
    }
  }
  v.dispose()
  return { time: t, finished: false, resets, maxAir, note }
}
const estimateIndex = (run: InstanceType<typeof CourseRun>, perLap: number, n: number) => Math.round(((run.passed + 1) / (perLap * (run.course.laps ?? 1))) * n)

function botFoot(c: (typeof COURSES)[number]): BotRun {
  const course = raceCourse(c, RIDES[0], 'normal')
  const run = new CourseRun(course, hm)
  const st = startPose(c)
  const m = new PlayerMotor(R, world, hm, new THREE.Vector3(st.x, sampleHeight(hm, st.x, st.z) + 0.5, st.z))
  const line = fullLine(c)
  let i = 0, t = 0, resets = 0, slowFor = 0, note = ''
  const prev = new THREE.Vector3()
  while (t < c.cutoff) {
    const la = lookahead(line, i, m.pos.x, m.pos.z, 4)
    i = la.i
    const dx = la.p[0] - m.pos.x, dz = la.p[1] - m.pos.z, d = Math.hypot(dx, dz) || 1
    prev.copy(m.pos)
    statics.streamAround([m.pos])
    m.step(1 / 60, { wishX: dx / d, wishZ: dz / d, up: false, down: false, sprint: true, jump: false, toggleFly: false, analog: false })
    world.step()
    t += 1 / 60
    if (run.update(prev, m.pos) === 'finish') { world.removeCollider(m.collider, false); return { time: t, finished: true, resets, maxAir: 0, note } }
    slowFor = Math.hypot(m.pos.x - prev.x, m.pos.z - prev.z) * 60 < 1 ? slowFor + 1 / 60 : 0
    if (slowFor > 3) { resets++; note += ` stuck@${Math.round(m.pos.x)},${Math.round(m.pos.z)}`; slowFor = 0; if (resets > 8) break; m.teleport(new THREE.Vector3(la.p[0], sampleHeight(hm, la.p[0], la.p[1]) + 0.5, la.p[1])) }
  }
  world.removeCollider(m.collider, false)
  return { time: t, finished: false, resets, maxAir: 0, note }
}

if (!part || part === 'bot') {
  console.log('\n== bot races (Normal gates) ==')
  const onlyC = args[1], onlyR = args[2]
  const table: Record<string, Record<string, number>> = {}
  for (const c of COURSES) {
    if (onlyC && onlyC !== c.id) continue
    for (const ride of RIDES) {
      if (onlyR && onlyR !== ride.id) continue
      const t0 = Date.now()
      // A driver who goes flat out, then two who ease off: the fastest clean run sets the medals.
      let r = ride.vehicle ? botVehicle(c, ride.vehicle, 'normal') : botFoot(c)
      for (const care of [0.85, 0.7]) {
        if (!ride.vehicle) break
        const r2 = botVehicle(c, ride.vehicle, 'normal', care)
        if ((r2.finished && r2.resets === 0 && (r.resets > 0 || !r.finished || r2.time < r.time)) || (!r.finished && r2.finished)) r = { ...r2, note: `${r2.note} (at ${care * 100}%)` }
      }
      ;(table[c.id] ??= {})[ride.id] = r1(r.time)
      const base = MEDAL_BASE[c.id]?.[ride.id]
      console.log(`  ${c.name} / ${ride.name}: ${r.finished ? r1(r.time) + ' s' : 'DNF'} resets ${r.resets} air ${r1(r.maxAir)} s${r.note}  (table ${base ?? '-'}, ${Date.now() - t0} ms)`)
      check(r.finished, `${c.name} / ${ride.name}: the bot finishes`)
      check(r.resets === 0, `${c.name} / ${ride.name}: the bot never needs the last gate`)
      if (base && r.finished) check(r.time / base > 0.88 && r.time / base < 1.25, `${c.name} / ${ride.name}: bot time ${r1(r.time)} s near the medal table's ${base} s`)
      if (base) { const m = medalTimes(c.id, ride.id); check(m.gold > base && m.silver > m.gold && m.bronze > m.silver, `${c.name} / ${ride.name}: medals gold ${r1(m.gold)} < silver ${r1(m.silver)} < bronze ${r1(m.bronze)}`) }
    }
  }
  console.log('  bot table:', JSON.stringify(table))
}


if (!part || part === 'gates') {
  console.log('\n== gates ==')
  // A gate at the origin, 16 m wide, going north (-z).
  const G = { x: 0, z: 0, heading: 0, width: 16, height: 6, kind: 'gate' as const }
  const V = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z)
  check(gateHit(G, V(3, 2), V(3, -2), 'hard', 0.7), 'straight through counts')
  check(gateHit(G, V(8.5, 2), V(8.5, -2), 'normal', 0.7), 'the body over the post line counts (centre 0.5 m outside, ride 0.7 m half-width)')
  check(gateHit(G, V(3, 2, 30), V(3, -2, 30), 'hard', 0.7), 'flying over it on a jump counts (height ignored)')
  check(gateHit(G, V(3, -2), V(3, 2), 'normal', 0.7) && !gateHit(G, V(3, -2), V(3, 2), 'hard', 0.7), 'backwards through: counts on Normal, not on Hard')
  check(gateHit(G, V(-7, 5), V(5, 7), 'normal', 0.7) && !gateHit(G, V(-7, 5), V(5, 7), 'hard', 0.7), 'cutting the corner past its middle: counts on Easy/Normal, not Hard')
  check(!gateHit(G, V(12, 2), V(12, -2), 'easy', 0.7) && gateNearMiss(G, V(12, 2), V(12, -2), 0.7), 'round the outside: no gate, a near miss')
  check(!gateNearMiss(G, V(40, 2), V(40, -2), 0.7), 'far away: not a near miss')
  // Easy forgives one skipped gate: three gates north, go round the middle one.
  const course = { id: 't', name: 't', laps: 1, gates: [0, -30, -60].map((z) => ({ ...G, z })) }
  const cr = new CourseRun(course, hm)
  const ev: string[] = []
  const pts = [V(0, 5), V(0, -5), V(20, -25), V(20, -35), V(0, -55), V(0, -65)]
  for (let i = 1; i < pts.length; i++) ev.push(String(stepGates(cr, pts[i - 1], pts[i], 'easy', 0.7)))
  check(ev.slice(0, 4).join(',') === 'gate,null,miss,finish', `Easy: missing gate 2 says so, then the last gate still finishes (${ev.join(',')})`)
  const cr2 = new CourseRun({ ...course, gates: [0, -30, -60, -90].map((z) => ({ ...G, z })) }, hm)
  const ev2 = [V(0, 5), V(0, -5), V(20, -25), V(20, -35), V(0, -55), V(0, -65)].map((p, i, a) => (i ? String(stepGates(cr2, a[i - 1], p, 'easy', 0.7)) : '')).slice(1)
  check(ev2.includes('skip') && cr2.next === 3, `Easy: through gate 3 having gone round gate 2 counts both (${ev2.join(',')})`)
  const cr3 = new CourseRun({ ...course, gates: [0, -30, -60, -90].map((z) => ({ ...G, z })) }, hm)
  ;[V(0, 5), V(0, -5), V(20, -25), V(20, -35), V(0, -55), V(0, -65)].forEach((p, i, a) => { if (i) stepGates(cr3, a[i - 1], p, 'normal', 0.7) })
  check(cr3.next === 1, 'Normal: a skipped gate has to be gone back for')
}

if (!part || part === 'games') {
  console.log('\n== the race games ==')
  const off = registerRaces(hm)
  const ids = act.listActivities().map((a) => a.id).filter((id) => id.startsWith('race-'))
  check(ids.length === 16, `16 races registered (4 courses x 4 rides): ${ids.length}`)
  for (const c of COURSES) {
    const members = act.groupMembers(`race-${c.id}`)
    check(members.map((m) => m.group!.tab).join(',') === 'On foot,ATV,Pickup,Tractor', `${c.name}: one card, a tab per ride`)
    check(members.every((m) => m.difficulty === RACE_DIFFICULTY), `${c.name}: every tab keeps bests per level`)
  }
  // A character and the farm's vehicles, as the game has them.
  const st0 = startPose(COURSES[0])
  const motor = new PlayerMotor(R, world, hm, new THREE.Vector3(st0.x, sampleHeight(hm, st0.x, st0.z) + 0.5, st0.z))
  player.motor = motor
  garage.sims = (['atv', 'pickup', 'tractor'] as const).map((k, i) => new VehicleSim(R, world, hm, SPECS[k], -150 - i * 7, -538, 0))
  const DT = 1 / 60
  /** Plays the running race to the end like the check bot: drives the ride (or runs) along the line. */
  const play = (secs: number, opts: { lastGateAt?: number; teleportAt?: number; hands?: boolean } = {}) => {
    const c = raceState.course!, ride = raceState.ride!
    const line = fullLine(c)
    let i = 0
    for (let k = 0; k < secs / DT && act.activeRun(); k++) {
      const run = act.activeRun()!
      // The Player component's jobs: get in the vehicle it asks for; hold still while frozen.
      if (playerRequests.enter) { garage.driving = playerRequests.enter; playerRequests.enter = null; motor.collider.setEnabled(false) }
      if (opts.lastGateAt !== undefined && run.phase === 'running' && Math.abs(run.elapsed - opts.lastGateAt) < DT / 2) frameInput.actions.add('lastGate')
      if (opts.teleportAt !== undefined && run.phase === 'running' && Math.abs(run.elapsed - opts.teleportAt) < DT / 2) motor.teleport(new THREE.Vector3(-129, sampleHeight(hm, -129, -521) + 1, -521))
      const v = raceState.sim
      const pos = v ? v.pos : motor.pos
      const la = lookahead(line, i, pos.x, pos.z, v ? THREE.MathUtils.clamp(Math.abs(v.speed) * 0.5, 4, 8) : 4)
      i = la.i
      const go = run.phase === 'running'
      statics.streamAround([pos])
      if (v) {
        const err = angleDiff(Math.atan2(-(la.p[0] - v.pos.x), -(la.p[1] - v.pos.z)), v.heading)
        const bend = bendAhead(line, i, Math.max(15, v.speed * 3))
        const vmax = 0.85 * Math.min(v.spec.engine.topSpeed, bend > 1.2 ? 7 : bend > 0.7 ? 10 : bend > 0.35 ? 15 : v.spec.engine.topSpeed)
        // hands: false is a player who does nothing at all (Easy's drive help has to carry them).
        let ctl = go && opts.hands !== false ? { ...NO_CONTROLS, steer: THREE.MathUtils.clamp(-err * 2.2, -1, 1), throttle: v.speed < vmax ? 1 : 0, brake: v.speed > vmax + 2 ? 0.6 : 0 } : NO_CONTROLS
        if (driveHelp.fn && garage.driving === v) ctl = driveHelp.fn(v, ctl)
        v.step(DT, ctl)
      } else {
        const dx = la.p[0] - motor.pos.x, dz = la.p[1] - motor.pos.z, d = Math.hypot(dx, dz) || 1
        motor.step(DT, { wishX: go ? dx / d : 0, wishZ: go ? dz / d : 0, up: false, down: false, sprint: playerRequests.autoSprint, jump: false, toggleFly: false, analog: false })
      }
      world.step()
      if (process.env.DBG && k % 60 === 0) console.log('   ', r1(run.elapsed), run.phase, v ? `v ${r1(v.speed)} pos ${r1(v.pos.x)},${r1(v.pos.z)} wheels ${v.wheelsInContact} sleeping ${v.body.isSleeping()} ${v.stuck}` : '')
      act.tickActivities(DT, { x: pos.x, z: pos.z })
      frameInput.actions.delete('lastGate')
      void ride
    }
    settle()
  }
  /** The Player's side after a race: get out when asked, and let the ride go home. */
  const settle = () => {
    if (playerRequests.exit) { playerRequests.exit = false; if (garage.driving) { const v = garage.driving; garage.driving = null; motor.collider.setEnabled(true); motor.teleport(v.pos.clone().add(new THREE.Vector3(2, 0.5, 0))) } }
    tickRaceReturn(hm)
  }
  const lastResult = () => act.useActivityHud.getState().result

  // Easy, ATV on the Hay Field Dash: fetched to the line, in the seat, through every gate, a best, a ghost.
  RACE_DIFFICULTY.set('easy')
  act.startActivity('race-dash-atv')
  check(raceState.sim?.spec.kind === 'atv' && playerRequests.noFly && !playerRequests.autoSprint, 'ATV race: the ATV is the ride, no flying')
  const atv = raceState.sim!
  check(Math.hypot(atv.pos.x - st0.x, atv.pos.z - st0.z) < 1, `ATV race: the ATV is fetched to the start line (${r1(atv.pos.x)}, ${r1(atv.pos.z)})`)
  play(240)
  let res = lastResult()
  if (!res) console.log('    still running:', act.activeRun()?.phase, act.activeRun()?.elapsed, 'passed', raceState.cr?.passed, 'atv', r1(atv.pos.x), r1(atv.pos.z), 'driving', garage.driving?.spec.kind, 'status', act.useActivityHud.getState().status)
  check(!!res?.completed && res.level === 'easy', `ATV race finishes on Easy: ${res && r1(res.value)} s`)
  check(act.bestFor('race-dash-atv', 'easy') === res?.value && act.bestFor('race-dash-atv', 'normal') === null, 'ATV race: the best is saved on Easy only')
  const gh = loadGhost('race-dash-atv', 'easy')
  check(!!gh && gh.splits.length === raceCourse(COURSES[0], RIDES[1], 'easy').gates.length && gh.path.length > 100, `ATV race: a ghost with ${gh?.splits.length} splits and ${(gh?.path.length ?? 0) / 2} samples`)
  check(!playerRequests.noFly && raceState.course === null, 'ATV race: the race rules are lifted after the finish')
  check(!!res?.note && /medal|Bronze|Gold/.test(res.note), `ATV race: the results card names the medal ("${res?.note}")`)
  check(medalFor('dash', 'atv', 10) === 'gold' && medalFor('dash', 'atv', 999) === null, 'medals: fast is gold, very slow is none')
  check(garage.driving === null && Math.hypot(atv.pos.x + 150, atv.pos.z + 538) < 1, `ATV race: you're put out and the ATV goes back where it was (${r1(atv.pos.x)}, ${r1(atv.pos.z)})`)
  check(driveHelp.fn === null, 'drive help is off after the race')

  // Easy drive help: a player who touches nothing still gets round on the ATV and the tractor.
  for (const id of COURSES.flatMap((c) => ['atv', 'pickup', 'tractor'].map((r) => `race-${c.id}-${r}`))) {
    act.startActivity(id)
    check(driveHelp.fn !== null, `${id} Easy: drive help on`)
    play(courseById(act.listActivities().find((a) => a.id === id)!.id.split('-')[1] as 'dash').cutoff, { hands: false })
    const r = lastResult()
    if (!r) console.log('    stuck:', act.activeRun()?.elapsed, 'passed', raceState.cr?.passed, 'at', r1(raceState.sim!.pos.x), r1(raceState.sim!.pos.z), 'v', r1(raceState.sim!.speed), raceState.sim!.stuck, 'next gate', JSON.stringify(raceState.cr?.course.gates[raceState.cr.next]))
    check(!!r?.completed, `${id} Easy, hands off: drive help gets you round (${r && r1(r.value)} s, ${r?.note})`)
  }
  RACE_DIFFICULTY.set('normal')
  act.startActivity('race-dash-atv')
  check(driveHelp.fn === null, 'Normal: no drive help')
  play(3.05 + 5, { hands: false })
  check(Math.hypot(atv.pos.x - st0.x, atv.pos.z - st0.z) < 2, 'Normal, hands off: the ATV stays on the line')
  act.quitActivity()
  settle()

  // On foot, Normal: auto sprint; last gate costs 3 s and puts you back at the last gate.
  garage.driving = null
  motor.collider.setEnabled(true)
  RACE_DIFFICULTY.set('normal')
  act.startActivity('race-dash-foot')
  check(playerRequests.autoSprint && raceState.sim === null, 'on foot: auto sprint')
  play(3.05 + 12)
  const passed = raceState.cr!.passed, before = act.activeRun()!.elapsed
  play(0.5, { lastGateAt: act.activeRun()!.elapsed + 0.1 })
  const g = raceState.cr!.course.gates[passed - 1]
  check(passed > 0 && Math.hypot(motor.pos.x - g.x, motor.pos.z - g.z) < 5, `Normal last gate: back by gate ${passed} (${r1(motor.pos.x)}, ${r1(motor.pos.z)})`)
  check(act.activeRun()!.elapsed - before > 3.3, `Normal last gate adds 3 s (${r1(act.activeRun()!.elapsed - before)} s for 0.5 s)`)
  check(LAST_GATE_COST.hard === null && LAST_GATE_COST.easy === 0, 'last gate: free on Easy, none on Hard')
  play(200)
  res = lastResult()
  check(!!res?.completed && res.level === 'normal', `on foot finishes on Normal: ${res && r1(res.value)} s`)

  // Hard: no last gate.
  RACE_DIFFICULTY.set('hard')
  act.startActivity('race-dash-foot')
  play(3.05 + 8)
  const p0 = motor.pos.clone()
  play(0.2, { lastGateAt: act.activeRun()!.elapsed + 0.05 })
  check(motor.pos.distanceTo(p0) < 3 && act.useActivityHud.getState().callout === 'No last gate on Hard', 'Hard: no last gate')
  // Fast travel ends the race.
  play(1, { teleportAt: act.activeRun()!.elapsed + 0.1 })
  res = lastResult()
  check(!act.activeRun() && !!res && !res.completed && act.bestFor('race-dash-foot', 'hard') === null, 'fast travel mid-race ends it with no best')

  // Quit saves nothing.
  RACE_DIFFICULTY.set('easy')
  act.startActivity('race-creek-foot')
  play(6)
  act.quitActivity()
  check(!act.activeRun() && act.bestFor('race-creek-foot', 'easy') === null && !playerRequests.noFly, 'quit: nothing saved, rules lifted')
  off()
}

console.log(failed ? `\n${failed} FAILED` : '\nall race checks passed')
if (failed) process.exitCode = 1
