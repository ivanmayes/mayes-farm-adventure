/**
 * Bluff climbing on the west bluff: one game per route (a start ring at its foot, time to the top,
 * best per level) and the Bluff Run (from the creek bend, up Phoebe Ledge, along the top to the
 * cairn). The routes, rules and body are in routes.ts, climb.ts and climber.ts; the rock, holds and
 * rope are drawn by ClimbingView.tsx.
 */
import { create } from 'zustand'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { failActivity, finishActivity, registerActivity, setStatus, shout, type Difficulty, type GameControl, type Run } from '../activities'
import { playClip } from '../playerApi'
import { player } from '../../player/motor'
import { sfx } from '../../audio/sfx'
import { registerGameState } from '../../debug/testHooks'
import { initFace } from './face'
import { buildRoutes, routeById, routeNormal, routePoint, routeStart, GRADE_NAME, type Route } from './routes'
import { climber, climberName, endClimb, initClimber, startClimb } from './climber'
import { parTime, stars, type ClimbEvent, type ClimbLevel, type ClimbState } from './climb'
import { catchFx, fallFx, grabFx, heightFx, jumpFx, rockfallFx, topFx } from './climbFx'

// ---- Level (Kid / Climber), kept in the browser ----
const KEY = 'farm-adventure:climbing:level'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
export const useClimbLevel = create<{ level: ClimbLevel }>(() => ({ level: storage()?.getItem(KEY) === 'climber' ? 'climber' : 'kid' }))
export const climbLevel = () => useClimbLevel.getState().level
export const CLIMB_DIFFICULTY: Difficulty = {
  label: 'Level',
  levels: [{ id: 'kid', name: 'Kid' }, { id: 'climber', name: 'Climber' }],
  current: () => climbLevel(),
  set: (id) => { storage()?.setItem(KEY, id); useClimbLevel.setState({ level: id as ClimbLevel }) },
}

// ---- What you've found on the bluff, across runs ----
const FOUND = 'farm-adventure:climbing:found'
export const bluffLog = {
  /** Fossils found, as "route:hold". */
  fossils: new Set<string>(),
  /** Times you've topped out: a stone each on the ridge cairn. */
  tops: 0,
  nest: false,
}
function loadLog() {
  try {
    const j = JSON.parse(storage()?.getItem(FOUND) ?? '{}')
    bluffLog.fossils = new Set(j.fossils ?? [])
    bluffLog.tops = j.tops ?? 0
    bluffLog.nest = !!j.nest
  } catch { /* a fresh log */ }
}
const saveLog = () => storage()?.setItem(FOUND, JSON.stringify({ fossils: [...bluffLog.fossils], tops: bluffLog.tops, nest: bluffLog.nest }))
/** Bumped once the routes are built (registerClimbing), so ClimbingView can build its meshes. */
export const useClimbReady = create<{ version: number }>(() => ({ version: 0 }))
export const useBluffLog = create<{ version: number }>(() => ({ version: 0 }))
const logChanged = () => { saveLog(); useBluffLog.setState((s) => ({ version: s.version + 1 })) }

export const CLIMB_CONTROLS: GameControl[] = [
  { key: 'WASD', pad: 'L stick', label: 'pick a hold' },
  { key: 'Space', pad: 'A', label: 'reach (and catch a jump)' },
  { key: 'Q / E', pad: 'LT / RT', label: 'left / right hand' },
  { key: 'C', pad: 'X', label: 'chalk up' },
  { key: 'hold Backspace', pad: 'hold B', label: 'let go' },
]

/** The Bluff Run: from the creek bend up to the cairn on the ridge. */
export const BLUFF_RUN = { start: { x: -142, z: -164 }, route: 'phoebe', cairn: { x: -300, z: 12 } }

/** Where the ridge cairn is (it grows a stone each time you top out). */
export const CAIRN = BLUFF_RUN.cairn

interface ClimbRunData { route: Route; level: ClimbLevel; topAt: number | null; statusT: number; bluffRun?: { stage: 'toWall' | 'climb' | 'toCairn' }; high: number; mission: Mission }

/** One small goal per route, shown while you climb. */
interface Mission { text: string; done: (s: ClimbState, route: Route, level: ClimbLevel) => boolean }
const MISSIONS: Record<string, Mission> = {
  notch: { text: 'Top out without a fall', done: (s) => s.done && s.falls === 0 },
  phoebe: { text: 'Find the phoebe nest', done: (s) => s.nest },
  crinoid: { text: 'Find all 3 fossils', done: (s) => s.fossils.size >= 3 },
  cedar: { text: '15 clean moves in a row', done: (s) => s.bestStreak >= 15 },
  bigface: { text: 'Beat the star time', done: (s, r, l) => s.done && s.time <= parTime(r, l) },
  run: { text: 'Bluff Run without a fall', done: (s) => s.done && s.falls === 0 },
}
const STREAK_WORDS: Record<number, string> = { 5: 'Smooth! x5', 10: 'Flowing! x10', 15: 'Spider climber! x15', 20: 'Unstoppable! x20', 30: 'Bluff legend! x30' }
const tmpV = new THREE.Vector3(), tmpN = new THREE.Vector3()
const holdPos = (r: Route, i: number) => routePoint(r, r.holds[i].u, r.holds[i].y, 0.1, tmpV)

const tooFarWords = ['Too far. Move the other hand up first', 'Out of reach. Try a closer hold']

function onClimbEvent(run: Run, e: ClimbEvent | { kind: 'lowered' } | { kind: 'stood' }) {
  const d = run.data.climb as ClimbRunData
  const name = climberName()
  switch (e.kind) {
    case 'fossil': {
      const k = `${d.route.id}:${e.hold}`
      const fresh = !bluffLog.fossils.has(k)
      if (fresh) { bluffLog.fossils.add(k); logChanged() }
      shout(`Crinoid fossil! ${e.count} of 3`)
      sfx.pickup()
      grabFx(holdPos(d.route, e.hold), true)
      break
    }
    case 'nest':
      shout('A phoebe nest! Shh, two eggs')
      sfx.peep(0.6)
      if (!bluffLog.nest) { bluffLog.nest = true; logChanged() }
      break
    case 'rest': shout('Rest ledge! Both hands on it to rest. A fall comes back here'); sfx.ding(0.25); break
    case 'jump': shout('Jump! Press again when the ring is on the circle'); jumpFx(); break
    case 'catch': shout('Caught it!'); catchFx(holdPos(d.route, e.hold)); break
    case 'loose': shout('The block broke off!'); rockfallFx(holdPos(d.route, e.hold).clone(), routeNormal(d.route, tmpN)); break
    case 'chalk': shout(`Chalk! ${e.left} left`); sfx.pop(); break
    case 'tooFar': shout(tooFarWords[(d.route.holds.length + Math.floor(run.elapsed)) % 2]); break
    case 'fall': {
      const why = e.why === 'grip' ? `${name} ran out of grip` : e.why === 'jump' ? 'Missed the jump' : e.why === 'letgo' ? `${name} let go` : 'The hold broke'
      shout(e.why === 'letgo' ? `${why}: lowering down` : `${why}! The rope caught you`)
      fallFx()
      break
    }
    case 'move': {
      const s = climber.state
      grabFx(holdPos(d.route, e.hold), e.type === 'ledge')
      sfx.drag()
      if (e.type === 'loose' && d.level === 'climber') { shout('Loose block! Move off it fast'); break }
      // Height callouts every 5 m, on a rising chime.
      const y = d.route.holds[e.hold].y
      const mark = Math.floor(y / 5) * 5
      if (mark >= 5 && mark > d.high && y < d.route.height - 1) { d.high = mark; shout(`${mark} m!`); heightFx(mark); break }
      const words = s ? STREAK_WORDS[s.streak] : undefined
      if (words) { shout(words); sfx.ding(0.5 + Math.min(0.5, s!.streak / 60)) }
      break
    }
    case 'top':
      d.topAt = run.elapsed
      bluffLog.tops++
      logChanged()
      topFx(routePoint(d.route, 0, d.route.height + 0.3, -0.6, tmpV))
      if (d.bluffRun) {
        d.bluffRun.stage = 'toCairn'
        shout('Over the top! Now run to the cairn')
      } else {
        finishActivity()
      }
      break
    case 'stood': playClip('Yes'); break
    case 'lowered': failActivity('Lowered to the ground'); break
  }
}

function climbStatus(run: Run) {
  const d = run.data.climb as ClimbRunData
  const s = climber.state
  if (d.bluffRun && d.bluffRun.stage !== 'climb') {
    const t = d.bluffRun.stage === 'toWall' ? 'Run to Phoebe Ledge' : 'Run to the cairn on the ridge'
    return t
  }
  if (!s) return ''
  const grip = Math.round(s.grip / 5) * 5
  const m = d.mission.done(s, d.route, d.level) ? `✓ ${d.mission.text}` : `Goal: ${d.mission.text}`
  return `Grip ${grip}${s.grip < 25 ? '!' : ''} · Chalk ${s.chalk} · Fossils ${s.fossils.size}/3${s.streak >= 3 ? ` · x${s.streak}` : ''} · ${m}`
}

function resultNote(run: Run) {
  const d = run.data.climb as ClimbRunData
  const s = climber.lastState
  if (!s) return ''
  const n = stars(s)
  const bits = ['★'.repeat(n) + '☆'.repeat(3 - n)]
  bits.push(d.mission.done(s, d.route, d.level) ? `Goal done: ${d.mission.text}!` : `Goal: ${d.mission.text}`)
  bits.push(`${s.fossils.size} of 3 fossils`)
  bits.push(s.falls ? `${s.falls} fall${s.falls > 1 ? 's' : ''}` : 'no falls')
  if (s.nest) bits.push('found the nest')
  bits.push(`${bluffLog.fossils.size} fossils on the bluff so far`)
  if (!d.bluffRun) bits.push(`star time ${Math.round(parTime(d.route, d.level))} s`)
  return bits.join(' · ')
}

export function registerClimbing(hm: Heightmap): () => void {
  loadLog()
  initFace(hm)
  initClimber(hm)
  const routes = buildRoutes()
  useClimbReady.setState((s) => ({ version: s.version + 1 }))
  const offs: (() => void)[] = []
  routes.forEach((route) => {
    const st = routeStart(route)
    offs.push(registerActivity({
      id: `climb-${route.id}`,
      name: route.name,
      blurb: `${GRADE_NAME[route.grade]} route · ${Math.round(route.height)} m · ${route.blurb}`,
      place: route.id === 'phoebe' ? 'climbing' : undefined,
      start: { x: st.x, z: st.z, radius: 1.8 },
      leaveRadius: 40,
      scoring: 'time',
      countdown: 3,
      difficulty: CLIMB_DIFFICULTY,
      controls: CLIMB_CONTROLS,
      goal: `Climb to the top of ${route.name} as fast as you can.`,
      rules: [
        'Push the stick toward a hold, then press a hand. Big holds are easy, small ones tire you.',
        'Grip runs down while you hang. Rest with both hands on a ledge, or chalk up.',
        'Too far? A gold ring means a jump: press, then press again as the ring shrinks onto the hold.',
        'You are on a top rope: fall and it lowers you to the last ledge you rested on.',
        'Kid: the game picks the hand and holds don\'t break. Climber: you pick, and loose blocks fall.',
      ],
      onStart: (run) => begin(run, route),
      onTick: (run, dt) => tick(run, dt),
      resultNote: (run) => resultNote(run),
      onEnd: () => finish(),
    }))
  })

  const phoebe = routeById(BLUFF_RUN.route)
  if (phoebe) {
    offs.push(registerActivity({
      id: 'bluff-run',
      name: 'Bluff Run',
      blurb: 'From the creek bend, up Phoebe Ledge, along the top to the ridge cairn.',
      start: { x: BLUFF_RUN.start.x, z: BLUFF_RUN.start.z, radius: 2.5 },
      leaveRadius: 260,
      scoring: 'time',
      countdown: 3,
      difficulty: CLIMB_DIFFICULTY,
      controls: CLIMB_CONTROLS,
      goal: 'Run to the bluff, climb Phoebe Ledge, then run to the cairn. Beat your best time.',
      rules: [
        'Follow the glowing post to the foot of Phoebe Ledge: you grab on by yourself.',
        'Climb to the top, then follow the post to the stone cairn on the ridge.',
        'No flying!',
      ],
      onStart: (run) => {
        run.data.climb = { route: phoebe, level: climbLevel(), topAt: null, statusT: 0, bluffRun: { stage: 'toWall' }, high: 0, mission: MISSIONS.run } satisfies ClimbRunData
        setStatus(climbStatus(run))
      },
      onTick: (run, dt) => tick(run, dt),
      resultNote: (run) => resultNote(run),
      onEnd: () => finish(),
    }))
  }

  offs.push(registerGameState('climbingGame', () => ({
    routes: routes.map((r) => ({ id: r.id, grade: r.grade, height: +r.height.toFixed(1), holds: r.holds.length, moves: r.moves, start: routeStart(r) })),
    log: { fossils: bluffLog.fossils.size, tops: bluffLog.tops, nest: bluffLog.nest },
    level: climbLevel(),
  })))

  function begin(run: Run, route: Route) {
    run.data.climb = { route, level: climbLevel(), topAt: null, statusT: 0, high: 0, mission: MISSIONS[route.id] ?? MISSIONS.notch } satisfies ClimbRunData
    startClimb(route, climbLevel())
    climber.locked = true
    climber.onEvent = (e) => onClimbEvent(run, e)
    shout(`${climberName()} is on ${route.name}`)
    setStatus(climbStatus(run))
  }

  function tick(run: Run, dt: number) {
    const d = run.data.climb as ClimbRunData
    climber.locked = false
    const m = player.motor
    if (d.bluffRun && m) {
      m.flying = false
      if (d.bluffRun.stage === 'toWall') {
        const st = routeStart(d.route)
        if (Math.hypot(m.pos.x - st.x, m.pos.z - st.z) < 2.2) {
          d.bluffRun.stage = 'climb'
          startClimb(d.route, d.level)
          climber.onEvent = (e) => onClimbEvent(run, e)
          shout('Grab on!')
        }
      } else if (d.bluffRun.stage === 'toCairn' && !climber.on) {
        if (Math.hypot(m.pos.x - CAIRN.x, m.pos.z - CAIRN.z) < 3) { finishActivity(); return }
      }
    }
    d.statusT += dt
    if (d.statusT > 0.2) { d.statusT = 0; setStatus(climbStatus(run)) }
  }

  function finish() {
    // Topping out finishes the run; the climber still pulls over the edge and stands up.
    if (climber.state) climber.lastState = climber.state
    if (climber.on && climber.phase !== 'topout') endClimb('foot')
    climber.locked = false
    if (!climber.on) climber.onEvent = null
    else climber.onEvent = (e) => { if (e.kind === 'stood') { playClip('Yes'); climber.onEvent = null } }
  }

  return () => {
    offs.forEach((off) => off())
    if (climber.on) endClimb('stay')
  }
}

/** Where the cairn stands (on the ground). */
export function cairnSpot(hm: Heightmap) {
  return { x: CAIRN.x, y: sampleHeight(hm, CAIRN.x, CAIRN.z), z: CAIRN.z }
}

