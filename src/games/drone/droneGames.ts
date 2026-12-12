/**
 * Haw's drone games at the pad on the north hay field: three ring time trials
 * (Hay Field Hop, Creek Tunnel, Bluff Line) and Balloon Pop with foam darts.
 *
 * Each game's start ring sits 6 m from the pad (north, south, west, east), the
 * Easy / Pro sign stands to the north-east. Starting a game puts the drone on
 * the pad and hands you the controls; the character waits at the start ring.
 * Easy and Pro share one id per game and keep a best each (activities.ts `difficulty`);
 * X on the start card or the sign switches the level.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { addPoints, adoptLegacyBest, finishActivity, registerActivity, setMeter, setMission, setStatus, shout, type ActivitySpec, type GameControl, type Run } from '../activities'
import { CourseRun, showCourse } from '../course'
import { registerTarget, listTargets, type Target } from '../targets'
import { launch } from '../projectiles'
import { fx, juice } from '../fx'
import { sfx } from '../../audio/sfx'
import { mulberry32 } from '../../world/geometry'
import { DRONE_COURSES, PAD, RING_RADIUS, droneCourse, type DroneCourseSpec } from './courses'
import { pilot, startPiloting, stopPiloting } from './pilot'
import { DRONE_DIFFICULTY, droneAssist, registerDroneAssistSign, useDroneAssist } from './assist'
import { aimDir, type Assist, type DroneSim } from './sim'
import { boostSpots, clearBoosts, resetBoosts, tickBoosts } from './boosts'
import { ringChime } from './droneSound'
import { planeHit } from '../course'
import { GHOST_HZ, MEDALS, loadBestRun, medalFor, saveIfBest, splitText, type BestRun } from './records'

/** Start rings around the pad, metres from its centre. */
export const START_RING_RADIUS = 1.6
const SPOTS: Record<DroneCourseSpec['id'] | 'balloons', { dx: number; dz: number }> = {
  hay: { dx: 0, dz: -6 },
  creek: { dx: 0, dz: 6 },
  bluff: { dx: -6, dz: 0 },
  balloons: { dx: 6, dz: 0 },
}
export const startSpot = (id: keyof typeof SPOTS) => ({ x: PAD.x + SPOTS[id].dx, z: PAD.z + SPOTS[id].dz, radius: START_RING_RADIUS })

/** Seconds added to the clock per bump on Pro. */
export const PRO_BUMP_PENALTY = 2
/** Darts: speed (m/s), gravity, seconds between shots. */
export const DART = { speed: 45, gravity: 4, every: 0.25 }
/** Easy: a shot this close to a balloon (degrees) goes to it. */
export const AIM_SNAP_DEG = 6

const FLY_CONTROLS: GameControl[] = [
  { key: 'W A S D', pad: 'Left stick', label: 'fly' },
  { key: 'Mouse', pad: 'Right stick', label: 'turn' },
  { key: 'Space / E', pad: 'A', label: 'up' },
  { key: 'Q / C', pad: 'B', label: 'down' },
  { key: 'Shift', pad: 'LT', label: 'boost' },
  { key: 'F', pad: 'Y', label: 'drone camera' },
]
const AGAIN_CONTROL: GameControl = { key: 'Backspace', pad: 'D-pad ↑', label: 'start again' }
const SHOOT_CONTROL: GameControl = { key: 'Click', pad: 'RT', label: 'shoot a dart' }

/** What the drone game is doing now: the rings, and whether it's time to land. Drone.tsx draws the guide line from it. */
export const droneRun = {
  course: null as CourseRun | null,
  /** All rings done: land on the pad to stop the clock. */
  landing: false,
  /** Your best run on this course and level (ghost path, ring splits), if any. */
  best: null as BestRun | null,
  /** Clean rings in a row (through the middle, no bumps): the chime climbs and the HUD shows it. */
  streak: 0,
  /** The last drone game started, for "go again" (Backspace / pad D-pad up) on the results card. */
  lastId: null as string | null,
}

/** A "Perfect!" ring: through the middle this fraction of the ring's radius, with no bump since the last ring. */
export const PERFECT = 0.6

/** Things that just happened, for Drone.tsx's sparkles and sounds (it empties this each frame). */
export const droneEvents: { kind: 'ring' | 'boost' | 'miss' | 'shave' | 'turbo' | 'crash'; x: number; y: number; z: number; perfect?: boolean; streak?: number }[] = []

/** Perfect rings in a row that earn a Turbo: this long (s) of Shift boost that costs no battery. */
export const STREAK_TURBO = { every: 5, time: 4 }
/** Seconds off the clock for a close shave (time trials). */
export const SHAVE_BONUS = 0.5

/** Set by Drone.tsx (or a test) each frame: fire held, and the aim pitch. */
export const droneShooting = { held: false, pitch: 0 }

/** Where the guide line points: the next ring, or the pad when it's time to land. */
export function guideTarget(hm: Heightmap, out = new THREE.Vector3()): THREE.Vector3 | null {
  if (droneRun.landing) return out.set(PAD.x, sampleHeight(hm, PAD.x, PAD.z) + 0.2, PAD.z)
  const c = droneRun.course
  if (!c || c.done) return null
  return out.copy(c.centre(c.next))
}

/** Put the drone on the pad facing a point, and take the controls. */
function launchFromPad(sim: DroneSim, faceX: number, faceZ: number) {
  sim.place(PAD.x, PAD.z, Math.atan2(-(faceX - PAD.x), -(faceZ - PAD.z)))
  pilot.camera = 'chase'
  startPiloting()
}

function land(sim: DroneSim | null) {
  stopPiloting()
  droneRun.course = null
  droneRun.landing = false
  showCourse(null)
  sim?.place(PAD.x, PAD.z, sim.yaw)
}

/** Pro: each bump adds to the clock. */
function bumpPenalty(run: Run, sim: DroneSim, assist: Assist) {
  const seen = (run.data.bumps as number | undefined) ?? sim.bumps
  if (sim.bumps > seen && assist === 'pro') {
    run.elapsed += PRO_BUMP_PENALTY * (sim.bumps - seen)
    shout(`Bump! +${PRO_BUMP_PENALTY} s`)
  }
  run.data.bumps = sim.bumps
}

function timeTrial(hm: Heightmap, spec: DroneCourseSpec, assist: Assist): ActivitySpec {
  const pro = assist === 'pro'
  const course = droneCourse(spec, RING_RADIUS[assist], hm)
  const total = course.gates.length
  const id = `drone-${spec.id}`
  return {
    id,
    name: spec.name,
    difficulty: DRONE_DIFFICULTY,
    multiplayer: 'drone',
    blurb: spec.blurb,
    place: 'drone',
    start: startSpot(spec.id),
    scoring: 'time',
    // Ivan 2026-12-06: kids couldn't finish Pro Bluff Line in 5 minutes.
    duration: 600,
    controls: [...FLY_CONTROLS, AGAIN_CONTROL],
    goal: spec.land ? `Fly through all ${total} rings, then land on the orange pad` : `Fly through all ${total} rings, fastest wins`,
    rules: [
      'The gold ring is next. Follow the line to it.',
      'Leaves slow you down. Bumps wobble the drone' + (pro ? ' and add 2 seconds.' : '.'),
      pro ? 'Pro: the drone keeps drifting when you let go.' : 'Easy: let go and the drone stops and hovers.',
      'Blue orbs off the line: a big boost, but you can hardly turn while it lasts.',
      `Medals: gold ${MEDALS[id][assist].gold} s, silver ${MEDALS[id][assist].silver} s, bronze ${MEDALS[id][assist].bronze} s. Race your best run's ghost.`,
    ],
    onStart: (run) => {
      const sim = pilot.sim
      if (!sim) return
      const g = course.gates[0]
      launchFromPad(sim, g.x, g.z)
      droneRun.course = new CourseRun(course, hm)
      droneRun.landing = false
      droneRun.best = loadBestRun(id, assist)
      droneRun.lastId = id
      run.data.oldSplits = droneRun.best?.splits
      resetBoosts(boostSpots(hm, spec))
      showCourse(droneRun.course)
      run.data.bumps = sim.bumps
      run.data.warned = false
      run.data.splits = [] as number[]
      run.data.streak = 0
      run.data.perfect = 0
      run.data.ringBumps = sim.bumps
      droneRun.streak = 0
      run.data.path = [] as number[]
      setStatus(`Ring 1 of ${total}`)
    },
    onTick: (run, dt) => {
      const sim = pilot.sim
      const cr = droneRun.course
      if (!sim || !cr) return
      bumpPenalty(run, sim, assist)
      // The ghost path: one sample every 1/GHOST_HZ s of the clock.
      const path = run.data.path as number[]
      while (path.length / 4 <= run.elapsed * GHOST_HZ) path.push(sim.pos.x, sim.pos.y, sim.pos.z, sim.yaw)
      // Close shaves: a little time off for threading past a trunk or rock without touching it.
      const shaves = (run.data.shaves as number | undefined) ?? sim.closeShaves
      if (sim.closeShaves > shaves) {
        run.elapsed = Math.max(0, run.elapsed - SHAVE_BONUS)
        run.data.shaveCount = ((run.data.shaveCount as number | undefined) ?? 0) + 1
        juice.praise('Close shave!', 0.5)
        juice.popup(sim.pos.x, sim.pos.y + 0.8, sim.pos.z, `−${SHAVE_BONUS} s`, '', '#cfefff')
        sfx.whoosh(0.6)
        droneEvents.push({ kind: 'shave', x: sim.pos.x, y: sim.pos.y, z: sim.pos.z })
      }
      run.data.shaves = sim.closeShaves
      if (tickBoosts(sim, dt)) {
        shout('Boost!')
        sfx.whoosh(0.45)
        droneEvents.push({ kind: 'boost', x: sim.pos.x, y: sim.pos.y, z: sim.pos.z })
      }
      setMission({ text: droneRun.landing ? 'Land on the pad' : 'Rings', done: droneRun.landing ? total : cr.passed, total })
      const streakNow = (run.data.streak as number | undefined) ?? 0
      setMeter({ fill: sim.freeBoostT > 0 ? sim.freeBoostT / STREAK_TURBO.time : (streakNow % STREAK_TURBO.every) / STREAK_TURBO.every, label: sim.freeBoostT > 0 ? 'TURBO' : 'Perfects to Turbo', hot: sim.freeBoostT > 0 })
      // A gold wash at the screen edges while the Turbo lasts.
      const gold = sim.freeBoostT > 0
      if (gold !== run.data.gold) { juice.tint(gold ? '#f0c86a' : null, 0.3); run.data.gold = gold }
      if (!droneRun.landing) {
        // Where this step meets the ring we're after (for "Perfect!": close to the middle, no bump since the last ring).
        const gNow = cr.course.gates[cr.next], hit = planeHit(gNow, cr.centre(cr.next), sim.prev, sim.pos)
        const off = hit?.off ?? Infinity
        const e = cr.update(sim.prev, sim.pos)
        if (e === 'miss') {
          // Once per couple of seconds, so wobbling about by the ring doesn't spam it.
          if (run.elapsed - ((run.data.missAt as number | undefined) ?? -9) >= 2) {
            run.data.missAt = run.elapsed
            shout(`Missed ring ${cr.passed + 1}! Fly back through it`)
            sfx.thunk(0.3)
            droneEvents.push({ kind: 'miss', x: sim.pos.x, y: sim.pos.y, z: sim.pos.z })
          }
        } else if (e) {
          const splits = run.data.splits as number[]
          splits.push(run.elapsed)
          const clean = off <= gNow.width / 2 * PERFECT && sim.bumps === (run.data.ringBumps ?? sim.bumps)
          run.data.ringBumps = sim.bumps
          const streak = clean ? ((run.data.streak as number | undefined) ?? 0) + 1 : 0
          run.data.streak = streak
          if (clean) run.data.perfect = ((run.data.perfect as number | undefined) ?? 0) + 1
          droneRun.streak = streak
          ringChime(streak)
          // Every fifth Perfect in a row: a free Turbo.
          if (clean && streak % STREAK_TURBO.every === 0) {
            sim.freeBoostT = STREAK_TURBO.time
            sim.battery = 1
            sfx.fanfare()
            juice.praise('TURBO!', 1, '#ffe38a')
            droneEvents.push({ kind: 'turbo', x: sim.pos.x, y: sim.pos.y, z: sim.pos.z, streak })
          }
          const c = cr.centre(cr.done ? total - 1 : (cr.next + total - 1) % total)
          droneEvents.push({ kind: 'ring', x: c.x, y: c.y, z: c.z, perfect: clean, streak })
          if (clean) juice.popup(c.x, c.y + 3.6, c.z, streak > 1 ? `Perfect x${streak}` : 'Perfect!', splitText(run.elapsed, droneRun.best?.splits[splits.length - 1]), '#fff1b0')
        }
        if (e === 'gate') {
          const split = splitText(run.elapsed, droneRun.best?.splits[cr.passed - 1])
          const streak = run.data.streak as number
          const cheer = streak > 0 && streak % STREAK_TURBO.every === 0 ? `Perfect x${streak}! TURBO: hold boost` : streak >= 3 ? `Perfect x${streak}!` : streak > 0 ? 'Perfect!' : `Ring ${cr.passed}/${total}`
          shout(`${cheer}${split ? `  ${split}` : ''}`)
          setStatus(`Ring ${cr.passed + 1} of ${total}`)
        } else if (e === 'finish') {
          if (spec.land) {
            droneRun.landing = true
            showCourse(null)
            shout('All rings! Now land on the pad')
            setStatus('Land on the orange pad')
            sfx.ding(0.8)
          } else finishActivity()
        }
        return
      }
      // Landing: settle on the pad to stop the clock.
      if (!sim.grounded) { run.data.warned = false; return }
      if (Math.hypot(sim.pos.x - PAD.x, sim.pos.z - PAD.z) <= PAD.radius) finishActivity()
      else if (!run.data.warned) {
        run.data.warned = true
        shout('Lift off and land on the orange pad')
      }
    },
    resultNote: (run, result) => {
      if (!result.completed) return ''
      const medal = medalFor(id, assist, result.value)
      const m = MEDALS[id][assist]
      const next = medal === 'gold' ? '' : medal === 'silver' ? ` Gold is ${m.gold} s.` : medal === 'bronze' ? ` Silver is ${m.silver} s.` : ` Bronze is ${m.bronze} s.`
      const perfect = (run.data.perfect as number | undefined) ?? 0
      // Where you gained most against your old best (onEnd has run by now, so the old splits were kept at the start).
      const splits = run.data.splits as number[], old = run.data.oldSplits as number[] | undefined
      let gain = ''
      if (old && old.length === splits.length) {
        let bi = -1, bd = 0
        for (let i = 0; i < splits.length; i++) {
          const d = (splits[i] - (splits[i - 1] ?? 0)) - (old[i] - (old[i - 1] ?? 0))
          if (bi < 0 || d < bd) { bi = i; bd = d }
        }
        if (bd < -0.05) gain = ` Fastest gain: ring ${bi + 1} (${splitText(bd, 0)} s).`
      }
      return (medal ? `${medal[0].toUpperCase()}${medal.slice(1)} medal!` : 'Finished!') + next + ` ${perfect}/${total} perfect rings.` + gain
    },
    onEnd: (run, result) => {
      if (result?.completed) {
        const saved = saveIfBest(id, assist, { time: result.value, splits: run.data.splits as number[], path: run.data.path as number[] })
        if (saved && droneRun.best) shout('New best: your ghost got faster')
      }
      droneRun.best = null
      clearBoosts()
      juice.clear()
      setMission(null)
      setMeter(null)
      land(pilot.sim)
    },
  }
}

/** Fixed balloon spots over the open hay field around the pad: [x, y above ground, z]. */
export function balloonSpots(hm: Heightmap): [number, number, number][] {
  const rand = mulberry32(77)
  const out: [number, number, number][] = []
  while (out.length < 20) {
    const a = rand() * Math.PI * 2, d = 18 + rand() * 45
    const x = PAD.x + Math.cos(a) * d, z = PAD.z + Math.sin(a) * d
    if (out.some(([ox, , oz]) => Math.hypot(ox - x, oz - z) < 7)) continue
    out.push([x, sampleHeight(hm, x, z) + 2 + rand() * 6, z])
  }
  return out
}

const BALLOON_COLOURS = ['#e04a6a', '#f0c86a', '#4aa3e0', '#7ac35a', '#c46ae0', '#f08a24']

/**
 * Fires one foam dart from the drone's nose along its heading, tipped up or
 * down by `pitch` (radians, the camera's look). On Easy a shot within a few
 * degrees of a balloon goes to it.
 */
export function fireDart(sim: DroneSim, pitch: number, assist: Assist) {
  const fwd = aimDir(sim.yaw, pitch)
  const origin = sim.pos.clone().addScaledVector(fwd, 0.4)
  let dir = fwd
  if (assist === 'easy') {
    let best: { d: THREE.Vector3; angle: number } | null = null
    for (const t of listTargets()) {
      if (!t.up || t.kind !== 'balloon') continue
      const to = new THREE.Vector3(t.x, t.y, t.z).sub(origin)
      const dist = to.length()
      // Aim a little high: the dart drops on the way.
      const time = dist / DART.speed
      to.y += 0.5 * DART.gravity * time * time
      const angle = to.angleTo(fwd)
      if (angle < THREE.MathUtils.degToRad(AIM_SNAP_DEG) && (!best || angle < best.angle)) best = { d: to.normalize(), angle }
    }
    if (best) dir = best.d
  }
  sfx.whoosh(0.25)
  return launch({ kind: 'dart', pos: origin, vel: dir.multiplyScalar(DART.speed), gravity: DART.gravity, bounce: 0.3, life: 3 })
}

function balloonPop(hm: Heightmap, assist: Assist): ActivitySpec {
  const pro = assist === 'pro'
  let offs: (() => void)[] = []
  return {
    id: 'drone-balloons',
    name: 'Balloon Pop',
    difficulty: DRONE_DIFFICULTY,
    blurb: 'Pop the balloons over the hay field with foam darts',
    place: 'drone',
    start: startSpot('balloons'),
    scoring: 'points',
    units: 'points',
    duration: 60,
    controls: [...FLY_CONTROLS, SHOOT_CONTROL],
    goal: 'Pop as many of the 20 balloons as you can in 60 seconds',
    rules: ['Each balloon is 10 points.', 'Hold shoot for a dart every quarter second.', pro ? 'Pro: darts fly exactly where you aim.' : 'Easy: darts curve to a balloon near the crosshair.'],
    onStart: (run) => {
      const sim = pilot.sim
      if (!sim) return
      launchFromPad(sim, PAD.x + 30, PAD.z)
      run.data.cool = 0
      offs = balloonSpots(hm).map(([x, y, z], i) => registerTarget({
        id: `drone-balloon-${i}`, kind: 'balloon', x, y, z, radius: 0.55, points: 10, colour: BALLOON_COLOURS[i % BALLOON_COLOURS.length],
        onHit: (t: Target) => {
          fx.pop(t.x, t.y, t.z, t.colour)
          sfx.pop()
          addPoints(t.points)
        },
      }))
      setStatus('20 balloons left')
    },
    onTick: (run, dt) => {
      const sim = pilot.sim
      if (!sim) return
      run.data.cool = Math.max(0, (run.data.cool as number) - dt)
      if (droneShooting.held && (run.data.cool as number) === 0) {
        fireDart(sim, droneShooting.pitch, assist)
        run.data.cool = DART.every
      }
      const left = listTargets().filter((t) => t.kind === 'balloon' && t.up && t.id.startsWith('drone-balloon-')).length
      setStatus(left ? `${left} balloon${left > 1 ? 's' : ''} left` : 'All popped!')
      if (!left) finishActivity()
    },
    onEnd: () => {
      offs.forEach((off) => off())
      offs = []
      droneShooting.held = false
      land(pilot.sim)
    },
  }
}


/** The drone games' ids (one per game, Easy and Pro alike). */
export const DRONE_GAME_IDS = [...DRONE_COURSES.map((c) => `drone-${c.id}`), 'drone-balloons']

/** The sign and the four drone games, re-registered (same ids, other rules) when the level changes. */
export function registerDroneGames(hm: Heightmap): () => void {
  // Bests saved before the split: Easy under `<id>`, Pro under `<id>-pro`.
  for (const id of DRONE_GAME_IDS) {
    adoptLegacyBest(id, 'pro', `${id}-pro`)
    adoptLegacyBest(id, 'easy', id)
  }
  let offs: (() => void)[] = []
  const register = (assist: Assist) => {
    offs.forEach((off) => off())
    offs = [...DRONE_COURSES.map((c) => registerActivity(timeTrial(hm, c, assist))), registerActivity(balloonPop(hm, assist))]
  }
  register(droneAssist())
  const unsub = useDroneAssist.subscribe((s, prev) => { if (s.level !== prev.level) register(s.level) })
  const sign = registerDroneAssistSign()
  return () => {
    unsub()
    sign()
    offs.forEach((off) => off())
  }
}
