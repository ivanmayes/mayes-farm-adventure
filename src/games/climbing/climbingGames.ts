/**
 * Bluff climbing on the big bluff in the north woods: one game per route (a start ring at its foot, time to the top,
 * best per level) and the Bluff Run (from the pasture corner, up Phoebe Ledge, along the top to the
 * cairn). The routes, rules and body are in routes.ts, climb.ts and climber.ts; the rock, holds and
 * rope are drawn by ClimbingView.tsx.
 */
import { create } from 'zustand'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { failActivity, finishActivity, registerActivity, setMeter, setMission, setStatus, shout, type Difficulty, type GameControl, type Run } from '../activities'
import { playClip } from '../playerApi'
import { player } from '../../player/motor'
import { sfx } from '../../audio/sfx'
import { registerGameState } from '../../debug/testHooks'
import { initFace } from './face'
import { initRaise, raiseBluff } from './raise'
import { setStretched, useStretch } from '../../world/bluffStretch'
import { buildRoutes, routeById, routeNormal, routePoint, routeStart, GRADE_NAME, type Route } from './routes'
import { climber, climberName, endClimb, initClimber, startClimb } from './climber'
import { parTime, stars, type ClimbEvent, type ClimbLevel, type ClimbState } from './climb'
import { coachFreeze, coachSnapshot, startCoach, stopCoach, useClimbCoach } from './coach'
import { catchFx, fallFx, grabFx, heightFx, jumpFx, rockfallFx, streakFx, topFx } from './climbFx'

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

/** The Bluff Run: from the corner of the east pasture, through the woods, up Phoebe Ledge, to the cairn on top. */
export const BLUFF_RUN = { start: { x: 468, z: 138 }, route: 'phoebe', cairn: { x: 556, z: 44 } }

/** Where the ridge cairn is (it grows a stone each time you top out). */
export const CAIRN = BLUFF_RUN.cairn

interface ClimbRunData { route: Route; level: ClimbLevel; topAt: number | null; statusT: number; bluffRun?: { stage: 'toWall' | 'climb' | 'toCairn' }; high: number; mission: Mission }

/** One small goal per route, shown while you climb. */
interface Mission { text: string; total: number; progress: (s: ClimbState, route: Route, level: ClimbLevel) => number }
const MISSIONS: Record<string, Mission> = {
  notch: { text: 'Top out without a fall', total: 1, progress: (s) => (s.done && s.falls === 0 ? 1 : 0) },
  phoebe: { text: 'Find the phoebe nest', total: 1, progress: (s) => (s.nest ? 1 : 0) },
  crinoid: { text: 'Find the fossils', total: 3, progress: (s) => s.fossils.size },
  cedar: { text: 'Clean moves in a row', total: 15, progress: (s) => Math.min(15, s.bestStreak) },
  bigface: { text: 'Beat the star time', total: 1, progress: (s, r, l) => (s.done && s.time <= parTime(r, l) ? 1 : 0) },
  run: { text: 'Bluff Run without a fall', total: 1, progress: (s) => (s.done && s.falls === 0 ? 1 : 0) },
}
const missionDone = (m: Mission, s: ClimbState, r: Route, l: ClimbLevel) => m.progress(s, r, l) >= m.total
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
    case 'rest': if (useClimbCoach.getState().step) break; shout('Rest ledge! Both hands on it to rest. A fall comes back here'); sfx.ding(0.25); break
    case 'jump': if (!useClimbCoach.getState().step) shout('Jump! Press again when the ring is on the circle'); jumpFx(); break
    case 'catch': catchFx(holdPos(d.route, e.hold)); break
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
      if (e.type === 'loose' && d.level === 'climber') { shout('Loose block! Move off it fast'); break }
      // Height callouts every 5 m, on a rising chime.
      const y = d.route.holds[e.hold].y
      const mark = Math.floor(y / 5) * 5
      if (mark >= 5 && mark > d.high && y < d.route.height - 1) { d.high = mark; heightFx(holdPos(d.route, e.hold), mark); break }
      const words = s ? STREAK_WORDS[s.streak] : undefined
      if (words) streakFx(words)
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
    const t = d.bluffRun.stage === 'toWall' ? 'Run to Phoebe Ledge' : 'Run to the cairn on top'
    return t
  }
  if (!s) return ''
  return `Chalk ${s.chalk} · Fossils ${s.fossils.size}/3${s.streak >= 3 ? ` · Streak x${s.streak}` : ''}`
}

function resultNote(run: Run) {
  const d = run.data.climb as ClimbRunData
  const s = climber.lastState
  if (!s) return ''
  const n = stars(s)
  const bits = ['★'.repeat(n) + '☆'.repeat(3 - n)]
  bits.push(missionDone(d.mission, s, d.route, d.level) ? `Goal done: ${d.mission.text}!` : `Goal: ${d.mission.text}`)
  bits.push(`${s.fossils.size} of 3 fossils`)
  bits.push(s.falls ? `${s.falls} fall${s.falls > 1 ? 's' : ''}` : 'no falls')
  if (s.nest) bits.push('found the nest')
  bits.push(`${bluffLog.fossils.size} fossils on the bluff so far`)
  if (!d.bluffRun) bits.push(`star time ${Math.round(parTime(d.route, d.level))} s`)
  return bits.join(' · ')
}

export function registerClimbing(hm: Heightmap): () => void {
  loadLog()
  // The face and the routes are measured on the raised bluff; the open world then gets the real one back.
  const wasOn = useStretch.getState().on
  setStretched(hm, true)
  initFace(hm)
  initClimber(hm)
  const routes = buildRoutes()
  if (!wasOn) setStretched(hm, false)
  initRaise(hm)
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
      goal: `Climb to the top of ${route.name} and win 3 stars: reach the top, don't fall, beat the star time.`,
      rules: [
        'A / Space grabs the hold in the green ring. Push the stick (WASD) to move the ring to another glowing hold.',
        'The tag on the ring names the hold: jugs are easy, crimps tire your hands, ledges let you rest.',
        'Your grip ring runs down as you hang. Both hands on a ledge fills it, or chalk up with X / C.',
        'A gold ring is too far to reach: press to jump, then press again when the ring turns green.',
        'Fall and the rope lowers you to the last ledge you rested on, but you lose the no-fall star.',
        'First climb? The game stops and shows you each step.',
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
      blurb: 'From the pasture corner, through the woods, up Phoebe Ledge, then along the top to the cairn.',
      start: { x: BLUFF_RUN.start.x, z: BLUFF_RUN.start.z, radius: 2.5 },
      leaveRadius: 260,
      scoring: 'time',
      countdown: 3,
      difficulty: CLIMB_DIFFICULTY,
      controls: CLIMB_CONTROLS,
      goal: 'Run to the bluff, climb Phoebe Ledge, then run to the cairn. Beat your best time.',
      rules: [
        'Follow the glowing post to the foot of Phoebe Ledge: you grab on by yourself.',
        'Climb to the top, then follow the post to the stone cairn on top.',
        'No flying!',
      ],
      onStart: (run) => {
        raiseBluff(true)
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
    coach: coachSnapshot(),
  })))

  function begin(run: Run, route: Route) {
    raiseBluff(true)
    run.data.climb = { route, level: climbLevel(), topAt: null, statusT: 0, high: 0, mission: MISSIONS[route.id] ?? MISSIONS.notch } satisfies ClimbRunData
    startClimb(route, climbLevel())
    startCoach({ lesson: true })
    run.hold = coachFreeze()
    climber.locked = true
    climber.onEvent = (e) => onClimbEvent(run, e)
    shout(`${climberName()} is on ${route.name}`)
    setStatus(climbStatus(run))
  }

  function tick(run: Run, dt: number) {
    const d = run.data.climb as ClimbRunData
    climber.locked = false
    // A coach step on screen stops the clock (coach.ts).
    run.hold = climber.on && coachFreeze()
    const m = player.motor
    if (d.bluffRun && m) {
      m.flying = false
      if (d.bluffRun.stage === 'toWall') {
        const st = routeStart(d.route)
        if (Math.hypot(m.pos.x - st.x, m.pos.z - st.z) < 2.2) {
          d.bluffRun.stage = 'climb'
          startClimb(d.route, d.level)
          startCoach({ lesson: false })
          climber.onEvent = (e) => onClimbEvent(run, e)
          shout('Grab on!')
        }
      } else if (d.bluffRun.stage === 'toCairn' && !climber.on) {
        if (Math.hypot(m.pos.x - CAIRN.x, m.pos.z - CAIRN.z) < 3) { finishActivity(); return }
      }
    }
    d.statusT += dt
    if (d.statusT > 0.2) {
      d.statusT = 0
      setStatus(climbStatus(run))
      const s = climber.state ?? climber.lastState
      if (s) setMission({ text: d.mission.text, done: d.mission.progress(s, d.route, d.level), total: d.mission.total })
      // Grip shows on the ring beside the climber (src/ui/ClimbHud.tsx), not the panel's bar.
      setMeter(null)
    }
  }

  function finish() {
    stopCoach()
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

