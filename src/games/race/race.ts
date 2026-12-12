/**
 * The race time trials (pitch: race thread, 2026-12-06): four courses, each raced on foot,
 * ATV, pickup or tractor, on Easy, Normal or Hard.
 *
 * One start ring per course; its card has a tab per ride (LB / RB) and the score board per
 * level (X, D-pad up / down), so every course x ride x level keeps its own best, medals and ghost.
 * Starting puts you (and your ride, fetched to the line) on the start, facing the first gate.
 *
 * Race rules while one runs: no flying, no fast travel (it ends the run), auto sprint on foot.
 * Missed or stuck: "last gate" (Backspace, D-pad down) puts you back at the last gate you
 * passed; free on Easy, +3 s on Normal, not on Hard. Gates are wide on Easy, tight on Hard.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { activeRun, failActivity, finishActivity, registerActivity, setStatus, shout, getInKey, type ActivitySpec, type Difficulty, type GameControl, type Run } from '../activities'
import { CourseRun, showCourse } from '../course'
import { freezePlayer, playerRequests } from '../playerApi'
import { player } from '../../player/motor'
import { driveHelp, garage } from '../../vehicles/garage'
import type { DriveControls, VehicleSim } from '../../vehicles/sim'
import { stepGates } from './gates'
import { bendAhead, cornerSpeed, fullLine, lookahead, nearestIndex } from './line'
import { frameInput } from '../../controls/frameInput'
import { useWorld } from '../../world/store'
import { sfx } from '../../audio/sfx'
import { fx } from '../fx'
import { COURSES, RIDES, angleDiff, raceCourse, ringSpot, startPose, type CourseSpec, type RaceLevel, type Ride } from './courses'
import { medalFor, medalTimes } from './medals'
import { ghostAt, loadGhost, saveGhost, type Ghost } from './ghost'
import { useRaceHud } from './raceHud'
import { bestFor, setMeter, setMission } from '../activities'
import { juice } from '../fx'

const LEVEL_KEY = 'farm-adventure:race:level'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
let level: RaceLevel = ((): RaceLevel => {
  const v = storage()?.getItem(LEVEL_KEY)
  return v === 'normal' || v === 'hard' ? v : 'easy'
})()

/** Easy / Normal / Hard for every race: bests, medals and ghosts are kept per level. */
export const RACE_DIFFICULTY: Difficulty = {
  label: 'Race',
  levels: [{ id: 'easy', name: 'Easy' }, { id: 'normal', name: 'Normal' }, { id: 'hard', name: 'Hard' }],
  current: () => level,
  set: (id) => {
    level = id as RaceLevel
    storage()?.setItem(LEVEL_KEY, level)
  },
}

/** Seconds "last gate" costs, per level (null: not allowed). */
export const LAST_GATE_COST: Record<RaceLevel, number | null> = { easy: 0, normal: 3, hard: null }
/** A jump further than this in one frame is a fast travel (or a respawn): it ends the race. */
const TELEPORT_M = 30
/** How often the ghost records where you are, seconds. */
export const GHOST_EVERY = 0.1

const LAST_GATE: GameControl = { key: 'Backspace', pad: 'D-pad down', label: 'back to last gate' }
const CONTROLS: Record<'foot' | 'drive', GameControl[]> = {
  foot: [
    { key: 'W A S D', pad: 'Left stick', label: 'run (always sprinting)' },
    { key: 'Space', pad: 'A', label: 'jump' },
    LAST_GATE,
  ],
  drive: [
    { key: 'W / S', pad: 'RT / LT', label: 'gas / brake' },
    { key: 'A / D', pad: 'Left stick', label: 'steer' },
    { key: 'Space', pad: 'A', label: 'handbrake' },
    LAST_GATE,
  ],
}

/** The race running now, for RaceView (ghost, holding the ride on the line) and tests. */
export const raceState = {
  course: null as CourseSpec | null,
  ride: null as Ride | null,
  level: 'easy' as RaceLevel,
  cr: null as CourseRun | null,
  sim: null as VehicleSim | null,
  /** The best run's ghost on this course, ride and level, if there is one. */
  ghost: null as Ghost | null,
  /** This run so far: where you were every GHOST_EVERY s, and when you passed each gate. */
  rec: { path: [] as number[], splits: [] as number[] },
  /** Seconds the clock has run, mirrored from the activity run for the ghost. */
  elapsed: 0,
  phase: null as 'countdown' | 'running' | null,
  start: null as { x: number; z: number; heading: number } | null,
  /** The ride and where it was before the race; `returning` once the race is over and it's on its way back. */
  home: null as { sim: VehicleSim; x: number; z: number; heading: number } | null,
  returning: null as { sim: VehicleSim; x: number; z: number; heading: number } | null,
  /** Longest jump this run, seconds in the air (feel.ts writes it). */
  bestAir: 0,
  /** Gates gone through dead centre this run, and in a row. */
  clean: 0,
  streak: 0,
  usedLastGate: false,
  mission: null as Mission | null,
}

/** One goal per run, on the mission chip under the panel (a different one each go). */
interface Mission { id: 'air' | 'clean' | 'ghost' | 'nolast'; text: string; total: number; done: boolean }
/** Seconds in the air the air mission asks for. */
export const MISSION_AIR = 1.5
/** A gate counts as clean through the middle this share of its width. */
export const CLEAN_SHARE = 0.2
let missionTurn = Math.floor(Math.random() * 4)

function pickMission(c: CourseSpec, ride: Ride, lv: RaceLevel, ghost: Ghost | null): Mission {
  const all: Mission[] = []
  if (ride.vehicle && (c.features || c.id === 'tour')) all.push({ id: 'air', text: `Get ${MISSION_AIR} s of air off one jump`, total: 1, done: false })
  all.push({ id: 'clean', text: 'Go through 5 gates dead centre', total: 5, done: false })
  if (ghost && ghost.splits.length >= 3) all.push({ id: 'ghost', text: 'Beat your best to gate 3', total: 1, done: false })
  if (lv !== 'hard') all.push({ id: 'nolast', text: 'Finish without "last gate"', total: 1, done: false })
  return all[missionTurn++ % all.length]
}

function missionProgress(m: Mission) {
  if (m.done) return m.total
  if (m.id === 'clean') return Math.min(m.total, raceState.clean)
  return 0
}

function showMission() {
  const m = raceState.mission
  setMission(m ? { text: m.text, done: missionProgress(m), total: m.total } : null)
}

/** Ticks the mission off: praise, a chime, the chip goes full. */
export function missionDone(id: Mission['id']) {
  const m = raceState.mission
  if (!m || m.done || m.id !== id) return
  m.done = true
  juice.praise('Mission done!', 0.8, '#8fdc84')
  juice.flash(0.25, '#8fdc84')
  sfx.fanfare()
  showMission()
}

/**
 * Once a frame (RaceView): after a race, as soon as you're out of the ride, it vanishes in a puff
 * and is back where it was before the race, so race vehicles don't pile up on the courses.
 */
export function tickRaceReturn(hm: Heightmap) {
  const r = raceState.returning
  if (!r || garage.driving === r.sim) return
  raceState.returning = null
  fx.puff(r.sim.pos.x, r.sim.pos.y + 0.4, r.sim.pos.z, 2)
  r.sim.place(r.x, r.z, r.heading)
  void hm
}

const raceId = (c: CourseSpec, r: Ride) => `race-${c.id}-${r.id}`
const fmt = (s: number) => {
  const m = Math.floor(s / 60), r = s - m * 60
  return m ? `${m}:${r.toFixed(1).padStart(4, '0')}` : `${r.toFixed(1)} s`
}
const MEDAL_NAMES = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' } as const

/** Where the racer is: the ride's vehicle, or the character on foot. */
function moverPos(): THREE.Vector3 | null {
  if (raceState.sim) return raceState.sim.pos
  return player.motor?.pos ?? null
}

/** Puts the racer at (x, z) facing `heading`: the ride on its wheels, or the character on foot. */
function putRacer(hm: Heightmap, x: number, z: number, heading: number) {
  const sim = raceState.sim
  if (sim) {
    sim.place(x, z, heading)
    if (garage.driving !== sim) playerRequests.enter = sim
    return
  }
  const m = player.motor
  if (!m) return
  m.teleport(new THREE.Vector3(x, sampleHeight(hm, x, z) + 0.3, z))
  m.flying = false
  // The camera turns to face the way to go with the character (#at= / fast travel yaw is the same angle).
  useWorld.getState().travelTo(x, z, (heading * 180) / Math.PI)
}

const prevPos = new THREE.Vector3()
/** When the last "missed gate" callout went up (run seconds). */
let missAt = -9

/** Easy's drive help: where along the course line you are. */
const assist = { line: [] as [number, number][], i: 0 }
/** How much of the wheel Easy's steering help may take; your own steering always comes first. */
export const STEER_HELP = 0.85
/** Easy's auto gas tops out at this share of the ride's top speed. */
export const AUTO_GAS_TOP = 0.45

/**
 * Easy in a vehicle: gas on by itself (easing off before bends) unless you touch the pedals,
 * and a hand on the wheel toward the line. Only while the clock runs.
 */
export function easyDrive(v: VehicleSim, c: DriveControls): DriveControls {
  const run = activeRun()
  if (!run || run.phase !== 'running' || v !== raceState.sim || assist.line.length < 2) return c
  const line = assist.line
  // Find yourself on the line again after a last gate or a wide moment.
  if (Math.hypot(line[assist.i][0] - v.pos.x, line[assist.i][1] - v.pos.z) > 15) assist.i = nearestIndex(line, v.pos.x, v.pos.z, assist.i - 150, assist.i + 150)
  const la = lookahead(line, assist.i, v.pos.x, v.pos.z, THREE.MathUtils.clamp(Math.abs(v.speed) * 0.5, 4, 8))
  assist.i = la.i
  const out = { ...c }
  const pedals = c.throttle > 0.05 || c.brake > 0.05 || c.handbrake
  if (!pedals) {
    // Steady, not flat out: hold the gas yourself to go faster.
    const vmax = Math.min(AUTO_GAS_TOP * v.spec.engine.topSpeed, 0.75 * cornerSpeed(bendAhead(line, assist.i, Math.max(15, v.speed * 3)), v.spec.engine.topSpeed))
    out.throttle = v.speed < vmax ? 1 : 0
    out.brake = v.speed > vmax + 3 ? 0.5 : 0
  }
  // Going forward: steer a little toward the line (none when reversing).
  if (v.speed > -0.5 && !(c.brake > 0.05 && v.speed < 1)) {
    const err = angleDiff(Math.atan2(-(la.p[0] - v.pos.x), -(la.p[1] - v.pos.z)), v.heading)
    const help = THREE.MathUtils.clamp(-err * 2, -1, 1) * STEER_HELP * (1 - Math.min(1, Math.abs(c.steer)))
    out.steer = THREE.MathUtils.clamp(c.steer + help, -1, 1)
  }
  return out
}

function raceSpec(hm: Heightmap, c: CourseSpec, ride: Ride, order: number): ActivitySpec {
  const laps = c.laps ?? 1
  return {
    id: raceId(c, ride),
    name: `${c.name}: ${ride.name}`,
    blurb: c.blurb,
    place: `race-${c.id}`,
    start: { x: ringSpot(c)[0], z: ringSpot(c)[1], radius: 2.5 },
    group: { id: `race-${c.id}`, name: c.name, tab: ride.name, order },
    difficulty: RACE_DIFFICULTY,
    multiplayer: 'race',
    scoring: 'time',
    duration: c.cutoff,
    controls: ride.vehicle ? CONTROLS.drive : CONTROLS.foot,
    goal: `Go through every gate${laps > 1 ? `, ${laps} laps,` : ''} and cross the finish as fast as you can`,
    get rules() {
      const m = medalTimes(c.id, ride.id)
      return [
        'Pick your ride with the tabs (LB / RB). It comes to the start line, and goes home after.',
        'The yellow gate is next. Miss one and the clock keeps going till you go back through it.',
        'Easy: wide gates, free last gate, and in a vehicle the gas and a hand on the wheel are done for you. Normal: last gate +3 s. Hard: tight gates, no last gate.',
        'No flying and no fast travel in a race.',
        `Medals: gold ${fmt(m.gold)}, silver ${fmt(m.silver)}, bronze ${fmt(m.bronze)}. Dad's time: ${fmt(m.dad)}.`,
      ]
    },
    quickRetry: true,
    onStart: (run) => startRace(hm, run, c, ride),
    onTick: (run, dt) => tickRace(hm, run, dt),
    resultNote: (_run, result) => {
      if (!result.completed) return ''
      const medal = medalFor(c.id, ride.id, result.value)
      const m = medalTimes(c.id, ride.id)
      if (result.value <= m.dad) return `Gold, and you beat Dad's time (${fmt(m.dad)})!`
      if (medal === 'gold') return `Gold medal! Dad's time is ${fmt(m.dad)}`
      if (medal) return `${MEDAL_NAMES[medal]} medal. ${medal === 'silver' ? 'Gold' : 'Silver'} is ${fmt(medal === 'silver' ? m.gold : m.silver)}`
      return `Bronze is ${fmt(m.bronze)}. Keep going!`
    },
    resultBadge: (_run, result) => (result.completed ? medalFor(c.id, ride.id, result.value) : null),
    onEnd: (run, result) => endRace(run, result?.completed && result.newBest ? result.value : null),
  }
}

/**
 * Racing others in the shared farm (src/net/lobby.ts): your place on the grid. 0 is the line
 * itself; 1, 2, 3... stand GRID_GAP m to the right, left, further right... of it.
 */
export const raceGrid = { slot: 0 }
export const GRID_GAP = 3.6

/** The start pose moved sideways to a grid slot. */
export function gridPose(st: { x: number; z: number; heading: number }, slot: number) {
  if (!slot) return st
  const side = (slot % 2 ? 1 : -1) * Math.ceil(slot / 2) * GRID_GAP
  // Heading 0 = north (-z), PI/2 = west: right of it is (cos h, -sin h).
  return { x: st.x + Math.cos(st.heading) * side, z: st.z - Math.sin(st.heading) * side, heading: st.heading }
}

function startRace(hm: Heightmap, run: Run, c: CourseSpec, ride: Ride) {
  const lv = (run.level ?? 'easy') as RaceLevel
  const course = raceCourse(c, ride, lv)
  const st = gridPose(startPose(c), raceGrid.slot)
  raceGrid.slot = 0
  raceState.course = c
  raceState.ride = ride
  raceState.level = lv
  raceState.cr = new CourseRun(course, hm)
  raceState.sim = ride.vehicle ? garage.sims.find((v) => v.spec.kind === ride.vehicle) ?? null : null
  raceState.ghost = loadGhost(raceId(c, ride), lv)
  raceState.rec = { path: [], splits: [] }
  raceState.elapsed = 0
  raceState.phase = 'countdown'
  raceState.start = st
  if (ride.vehicle && !raceState.sim) {
    failActivity(`No ${ride.name} on the farm`)
    return
  }
  if (raceState.sim) {
    const v = raceState.sim
    if (v.spec.switchable4wd) v.fourWD = true
    // The ride appears on the line for the race and goes back where it was after it (endRace).
    // Going again straight after a race: it still goes home to where it was before the first one.
    const back = raceState.returning?.sim === v ? raceState.returning : null
    raceState.home = back ?? { sim: v, x: v.pos.x, z: v.pos.z, heading: v.heading }
    raceState.returning = null
  }
  putRacer(hm, st.x, st.z, st.heading)
  assist.line = fullLine(c)
  assist.i = 0
  driveHelp.fn = lv === 'easy' && ride.vehicle ? easyDrive : null
  if (raceState.sim) fx.puff(st.x, sampleHeight(hm, st.x, st.z) + 0.6, st.z, 2)
  if (!ride.vehicle && garage.driving) playerRequests.enter = null
  playerRequests.noFly = true
  playerRequests.autoSprint = !ride.vehicle
  // Hold still for the countdown (RaceView holds the ride on the line).
  freezePlayer((run.countdown || 3) + 0.1)
  showCourse(raceState.cr, assist.line)
  setStatus(statusLine())
  prog.i = prog.gi = prog.lap = prog.glap = 0
  raceState.bestAir = raceState.clean = raceState.streak = 0
  raceState.usedLastGate = false
  raceState.mission = pickMission(c, ride, lv, raceState.ghost)
  showMission()
  setMeter({ fill: 0, label: 'Clean gates', hot: false })
  prog.hud = 0
  useRaceHud.setState({
    on: true, perLap: course.gates.length, laps: course.laps ?? 1, lap: 0, next: 0, you: 0,
    ghost: raceState.ghost ? 0 : null, flash: null, medal: null,
  })
  prevPos.set(NaN, NaN, NaN)
  missAt = -9
}

function statusLine() {
  const cr = raceState.cr
  if (!cr) return ''
  const per = cr.course.gates.length, laps = cr.course.laps ?? 1
  const lap = laps > 1 ? `Lap ${Math.min(cr.lap + 1, laps)} of ${laps} · ` : ''
  return `${lap}Gate ${cr.next + 1} of ${per}`
}

/** How far round you and the ghost are, along the course line (indices into assist.line). */
const prog = { i: 0, lap: 0, gi: 0, glap: 0, hud: 0 }

/** Where along one lap of `line` (x, z) is, searching near `from` first. */
function along(line: [number, number][], x: number, z: number, from: number) {
  let i = nearestIndex(line, x, z, from - 10, from + 40)
  if (Math.hypot(line[i][0] - x, line[i][1] - z) > 15) i = nearestIndex(line, x, z)
  return i
}

/** The race HUD's progress bar: you and your ghost, ten times a second. */
function updateProgress(run: Run, p: THREE.Vector3, dt: number) {
  const cr = raceState.cr, line = assist.line
  if (!cr || line.length < 2) return
  const laps = cr.course.laps ?? 1, L = line.length - 1
  if (cr.lap !== prog.lap) { prog.lap = cr.lap; prog.i = 0 }
  prog.i = along(line, p.x, p.z, prog.i)
  // A loop's start and end are the same spot: just after the start you're at 0, not at the end.
  if (cr.next === 0 && prog.i > L * 0.8 && cr.course.laps) prog.i = 0
  prog.hud += dt
  if (prog.hud < 0.1) return
  prog.hud = 0
  const you = Math.min(1, (cr.lap * L + prog.i) / (laps * L))
  let ghost: number | null = null
  const gh = raceState.ghost
  if (gh) {
    const at = ghostAt(gh, run.elapsed)
    if (!at) ghost = 1
    else {
      const per = cr.course.gates.length
      const glap = Math.min(laps - 1, Math.floor(gh.splits.filter((t) => t <= run.elapsed).length / per))
      if (glap !== prog.glap) { prog.glap = glap; prog.gi = 0 }
      prog.gi = along(line, at.x, at.z, prog.gi)
      if (prog.gi > L * 0.8 && gh.splits.filter((t) => t <= run.elapsed).length % per === 0) prog.gi = 0
      ghost = Math.min(1, (glap * L + prog.gi) / (laps * L))
    }
  }
  useRaceHud.setState({ you, ghost })
}

/** The big split at a gate: against your best's split, or the clock if there's no best yet. */
function flash(label: string, run: Run, split: number | undefined) {
  const d = split === undefined ? null : run.elapsed - split
  const tone = d === null || Math.abs(d) < 0.05 ? 'even' : d < 0 ? 'ahead' : 'behind'
  const value = d === null ? fmt(run.elapsed) : `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(1)}`
  useRaceHud.setState({ flash: { label, value, tone, at: performance.now() } })
  return d === null ? null : tone === 'ahead' ? 'ahead' as const : tone === 'behind' ? 'behind' as const : null
}

function tickRace(hm: Heightmap, run: Run, dt = 1 / 60) {
  const cr = raceState.cr
  const p = moverPos()
  raceState.phase = 'running'
  raceState.elapsed = run.elapsed
  if (!cr || !p) return
  if (raceState.sim && raceState.sim.spec.switchable4wd) raceState.sim.fourWD = true

  // Fast travel (or anything else that jumps you across the map) ends the race.
  if (Number.isFinite(prevPos.x) && Math.hypot(p.x - prevPos.x, p.z - prevPos.z) > TELEPORT_M) {
    failActivity('No fast travel in a race!')
    return
  }

  // Ghost: where you are, ten times a second.
  const rec = raceState.rec
  if (rec.path.length / 2 <= run.elapsed / GHOST_EVERY) rec.path.push(Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10)

  // Back to the last gate.
  if (frameInput.actions.has('lastGate')) {
    const cost = LAST_GATE_COST[raceState.level]
    if (cost === null) shout('No last gate on Hard')
    else {
      const i = cr.next - 1
      const g = i >= 0 ? cr.course.gates[i] : null
      const st = raceState.start!
      // Just short of the gate's far side, facing on through the course.
      const x = g ? g.x - Math.sin(g.heading) * 2 : st.x, z = g ? g.z - Math.cos(g.heading) * 2 : st.z
      putRacer(hm, x, z, g ? g.heading : st.heading)
      if (cost) run.elapsed += cost
      raceState.usedLastGate = true
      raceState.streak = 0
      setMeter({ fill: 0, label: 'Clean gates', hot: false })
      shout(cost ? `Back to the last gate +${cost} s` : 'Back to the last gate')
      sfx.whoosh(0.4)
      prevPos.set(x, p.y, z)
      return
    }
  }

  if (Number.isFinite(prevPos.x)) {
    const e = stepGates(cr, prevPos, p, raceState.level, raceState.ride!.half)
    if (e === 'miss') {
      // Once every couple of seconds, so circling back by the gate doesn't spam it.
      if (run.elapsed - missAt >= 2) {
        missAt = run.elapsed
        shout(`Missed gate ${cr.passed + 1}! Go back through it`)
        sfx.thunk(0.3)
      }
    } else if (e) {
      const t = Math.round(run.elapsed * 100) / 100
      rec.splits.push(t)
      if (e === 'skip') rec.splits.push(t)
      const split = raceState.ghost?.splits[rec.splits.length - 1]
      gateJuice(cr, e === 'finish' ? cr.course.gates.length - 1 : (cr.next + cr.course.gates.length - 1) % cr.course.gates.length, p, hm)
      if (raceState.mission?.id === 'ghost' && rec.splits.length === 3 && split !== undefined && run.elapsed < split) missionDone('ghost')
      if (e === 'finish') {
        if (!raceState.usedLastGate) missionDone('nolast')
        prevPos.copy(p)
        finishRace(run)
        return
      }
      const laps = cr.course.laps ?? 1
      const label = e === 'lap' ? (cr.lap === laps - 1 ? 'Last lap!' : `Lap ${cr.lap + 1}`) : `Gate ${cr.next} of ${cr.course.gates.length}`
      sfx.gate(cr.passed / cr.total, flash(label, run, split))
      useRaceHud.setState({ lap: cr.lap, next: cr.next })
      setStatus(statusLine())
    }
  }
  updateProgress(run, p, dt)
  // Out of the ride: the race goes on, but only the ride counts.
  if (raceState.sim && garage.driving !== raceState.sim) setStatus(`Get back in the ${raceState.ride!.name} (${getInKey()})`)
  else if (statusStale()) setStatus(statusLine())
  prevPos.copy(p)
}

/** The status line said "get back in" and you're back in: show the gate again. */
let lastOut = false
function statusStale() {
  const out = !!raceState.sim && garage.driving !== raceState.sim
  const stale = lastOut && !out
  lastOut = out
  return stale
}

/**
 * Through a gate: a ring on the ground and sparkles, a soft flash; dead centre is a clean gate,
 * and clean gates in a row fill the streak meter.
 */
function gateJuice(cr: CourseRun, gi: number, p: THREE.Vector3, hm: Heightmap) {
  const g = cr.course.gates[gi], c = cr.centre(gi)
  const lateral = Math.abs((p.x - c.x) * Math.cos(g.heading) - (p.z - c.z) * Math.sin(g.heading))
  const clean = lateral <= g.width * CLEAN_SHARE
  const gy = sampleHeight(hm, c.x, c.z)
  juice.ring(c.x, gy + 0.15, c.z, g.width / 2, clean ? '#ffe27a' : '#fff3c4')
  juice.sparkles(c.x, gy + 2.5, c.z, clean ? 16 : 6, clean ? '#ffd23f' : '#fff6d8', clean ? 3 : 2)
  juice.flash(clean ? 0.22 : 0.08, '#fff3c4')
  if (clean) {
    raceState.clean++
    raceState.streak++
    const n = raceState.streak
    juice.praise(n >= 3 ? `Clean x${n}!` : 'Clean gate!', Math.min(1, 0.3 + n * 0.12), n >= 3 ? '#ffd23f' : '#fff6d8')
    if (n >= 3) juice.punchFov(Math.min(6, n))
    if (raceState.mission?.id === 'clean' && raceState.clean >= raceState.mission.total) missionDone('clean')
  } else raceState.streak = 0
  setMeter({ fill: Math.min(1, raceState.streak / 5), label: raceState.streak >= 3 ? `Clean x${raceState.streak}` : 'Clean gates', hot: raceState.streak >= 5 })
  showMission()
}

/** Over the line: the split, the medal, a cheer and confetti, then the result card. */
function finishRace(run: Run) {
  const c = raceState.course!, ride = raceState.ride!, cr = raceState.cr!
  const t = run.elapsed
  const medal = medalFor(c.id, ride.id, t)
  const best = bestFor(raceId(c, ride), raceState.level)
  useRaceHud.setState({
    you: 1, next: cr.course.gates.length,
    medal: { kind: medal, time: fmt(t), dad: t <= medalTimes(c.id, ride.id).dad, best: best === null || t < best, at: performance.now() },
  })
  sfx.finishLine(medal)
  const g = cr.centre(cr.course.gates.length - 1)
  const colours = ['#f0c86a', '#e35d4f', '#5fb0e8', '#7cc576', '#f6f1e4']
  // Confetti: bright bits in every colour bursting off the finish banner.
  for (const col of colours) juice.sparkles(g.x, g.y + 3.5, g.z, 14, col, 4)
  juice.punchFov(5)
  finishActivity()
}

function endRace(run: Run, bestTime: number | null) {
  useRaceHud.setState({ on: false, flash: null })
  raceState.mission = null
  const c = raceState.course, ride = raceState.ride
  if (c && ride && bestTime !== null) saveGhost(raceId(c, ride), raceState.level, { time: bestTime, every: GHOST_EVERY, path: raceState.rec.path, splits: raceState.rec.splits })
  showCourse(null)
  driveHelp.fn = null
  // Out of the ride, and it goes home (tickRaceReturn, once you're out).
  if (raceState.home) {
    raceState.returning = raceState.home
    raceState.home = null
    playerRequests.exit = true
  }
  playerRequests.noFly = false
  playerRequests.autoSprint = false
  raceState.course = raceState.ride = null
  raceState.cr = null
  raceState.sim = null
  raceState.ghost = null
  raceState.phase = null
  raceState.start = null
  void run
}

/** Every course x ride as an activity: one ring and card per course, a tab per ride. */
export function registerRaces(hm: Heightmap): () => void {
  const offs = COURSES.flatMap((c) => RIDES.map((r, i) => registerActivity(raceSpec(hm, c, r, i))))
  return () => offs.forEach((off) => off())
}
