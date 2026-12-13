/**
 * Cross the Creek (Ivan, 2026-12-13): hop the slippery stepping stones over the pool by the
 * west ford without falling in, keeping your balance with LB / RB (Q / E). Time to the far
 * bank, lower is better; falling in only costs time, so everyone finishes.
 *
 * The rules are in balance.ts and cross.ts, the stones in course.ts, the body in crosser.ts,
 * the scene in CreekView.tsx and the meter in src/ui/CreekHud.tsx.
 */
import { create } from 'zustand'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { waterLevelAt } from '../../world/water'
import { finishActivity, registerActivity, setMission, setScore, setStatus, shout, type ActivitySpec, type Difficulty, type GameControl, type Run } from '../activities'
import { TEST_MODE, registerGameState } from '../../debug/testHooks'
import { sfx } from '../../audio/sfx'
import { fx, juice, pitchLadder } from '../fx'
import { rumble } from '../../controls/input'
import { LEVELS, STONES, type CreekLevel } from './balance'
import { buildCourse, CENTRE, LEAVE_RADIUS, MAX_LANES, RING_RADIUS, START, type Course } from './course'
import { crosser, crosserSnapshot, endCrossing, initCrosser, startCrossing } from './crosser'
import { progress, type CrossEvent, type CrossMode, type CrossState, type FallReason } from './cross'
import { loadCreekGhost, newRecorder, recordGhost, saveCreekGhost, useCreekGhost, type GhostRecorder } from './ghost'

// ---- Level, kept in the browser ----
const KEY = 'farm-adventure:creek:level'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
const saved = storage()?.getItem(KEY)
export const useCreekLevel = create<{ level: CreekLevel }>(() => ({ level: saved === 'walker' || saved === 'master' ? saved : 'little' }))
export const creekLevel = () => useCreekLevel.getState().level
export const CREEK_DIFFICULTY: Difficulty = {
  label: 'Level',
  levels: [{ id: 'little', name: 'Little Splasher' }, { id: 'walker', name: 'Creek Walker' }, { id: 'master', name: 'Shale Master' }],
  current: () => creekLevel(),
  set: (id) => { storage()?.setItem(KEY, id); useCreekLevel.setState({ level: id as CreekLevel }) },
}

/** Medal times per level, seconds (set from the bots in tools/check-creek.ts, kid-friendly on Little). */
export const MEDALS: Record<CreekLevel, { gold: number; silver: number; bronze: number }> = {
  little: { gold: 20, silver: 30, bronze: 60 },
  walker: { gold: 15, silver: 22, bronze: 40 },
  master: { gold: 26, silver: 38, bronze: 70 },
}

/** Crawdad Catch: points (a golden crawdad is 3) for each medal, per level. Perfect bots get 23-34 in tools/check-creek.ts. */
export const CATCH_MEDALS: Record<CreekLevel, { gold: number; silver: number; bronze: number }> = {
  little: { gold: 20, silver: 12, bronze: 5 },
  walker: { gold: 20, silver: 12, bronze: 6 },
  master: { gold: 16, silver: 10, bronze: 5 },
}
export const CATCH_SECONDS = 60

export const CREEK_CONTROLS: GameControl[] = [
  { key: 'Q / E', pad: 'LB / RB', label: 'lean left / right' },
  { key: 'Space', pad: 'A', label: 'hop' },
  { key: 'Shift + Space', pad: 'LT + A', label: 'long jump' },
  { key: 'A / D', pad: 'L stick', label: 'pick a stone' },
  { key: 'C', pad: 'X', label: 'crouch (steadier)' },
]
export const CATCH_CONTROLS: GameControl[] = [...CREEK_CONTROLS.slice(0, 4), { key: 'S', pad: 'L stick back', label: 'turn round' }, CREEK_CONTROLS[4]]

// ---- The courses, built once from the real creek (one per level and lane) ----
const courses = new Map<string, Course>()
let hmRef: Heightmap | null = null
export function courseFor(level: CreekLevel, lane = 0): Course {
  const key = `${level}:${lane}`
  let c = courses.get(key)
  if (!c && hmRef) {
    const h = hmRef
    const water = waterLevelAt(CENTRE.x, CENTRE.z)
    c = buildCourse(level, Number.isFinite(water) ? water : sampleHeight(h, CENTRE.x, CENTRE.z) + 0.9, (x, z) => sampleHeight(h, x, z), lane)
    courses.set(key, c)
  }
  return c!
}

/**
 * Racing others side by side (src/net/lobby.ts sets it just before the run starts): your lane
 * of stones, and whether this run is a lobby race (no ghost then: you're racing real people).
 */
export const creekLane = { slot: 0, racing: false }
/** Bumped when the courses are (re)built, so CreekView rebuilds its stones. */
export const useCreekReady = create<{ version: number }>(() => ({ version: 0 }))

interface CreekRunData {
  level: CreekLevel
  mode: CrossMode
  statusT: number
  ladder: ReturnType<typeof pitchLadder>
  /** Seconds of dripping left after climbing out, and the swim's wake timer. */
  dripT: number
  wakeT: number
  /** Your crossing, 15 times a second, for the ghost (crossings only). */
  rec: GhostRecorder | null
}

const STUCK_WORDS: Record<number, string> = { 3: 'Nimble! x3', 5: 'Like a frog! x5', 8: 'Creek legend! x8', 12: 'Shale master! x12' }
const FALL_WORDS: Record<FallReason, string> = { tip: 'SPLOOSH!', flop: 'Belly flop!', sank: 'It sank!', miss: 'Missed it! SPLASH!' }

function onCreekEvent(run: Run, e: CrossEvent) {
  const d = run.data.creek as CreekRunData
  const s = crosser.state
  if (!s) return
  const b = s.body
  switch (e.kind) {
    case 'hop':
      sfx.whoosh(e.long ? 0.55 : 0.3)
      if (e.long) juice.punchFov(3)
      break
    case 'land': {
      const st = s.course.stones[e.stone]
      sfx.step('stone', 0.55 + 0.3 * e.off)
      juice.drops(b.x, b.y + 0.02, b.z, 3 + Math.round(e.off * 6), 0.8, 0.8)
      if (e.stuck) {
        const n = d.ladder.next()
        sfx.chime(n, e.streak >= 3)
        juice.ring(st.x, st.y + 0.03, st.z, st.r + 0.25, '#fff3c4')
        const words = STUCK_WORDS[e.streak]
        if (words) { juice.praise(words, 0.55, '#ffe28a'); juice.sparkles(b.x, b.y + 1.2, b.z, 12, '#ffd23f', 2) }
        else juice.popup(b.x, b.y + 1.9, b.z, 'Stuck it!', '', '#ffe28a')
      } else {
        d.ladder = pitchLadder(10)
        if (e.off > 0.6) { juice.shake(0.03); rumble(0.4, 0.3, 120) }
      }
      break
    }
    case 'windmill':
      sfx.whoosh(0.7)
      shout(`Whoa! Hold ${Math.sign(s.bal.th) > 0 ? 'LB' : 'RB'}!`)
      rumble(0.7, 0.5, 300)
      break
    case 'saved':
      sfx.ding(1.2)
      juice.praise('Saved!', 0.6, '#9fe870')
      juice.sparkles(b.x, b.y + 1.3, b.z, 10, '#9fe870', 2)
      break
    case 'fall':
      shout(FALL_WORDS[e.why])
      d.ladder = pitchLadder(10)
      break
    case 'splash':
      // A crown of white water, a tall column, rings running out and drops on the camera.
      sfx.splash(1)
      fx.splash(e.x, e.y, e.z, 1.1)
      juice.drops(e.x, e.y, e.z, 20, 2.8, 4.6)
      juice.drops(e.x, e.y, e.z, 6, 0.5, 6.5)
      juice.ring(e.x, e.y + 0.02, e.z, 1.6, '#e9fbff')
      juice.ring(e.x, e.y + 0.02, e.z, 2.6, '#cfeef7')
      juice.droplets(0.8)
      juice.shake(0.07)
      juice.praise('SPLOOSH!', 0.8, '#9fe8ff')
      rumble(1, 0.6, 350)
      break
    case 'surface':
      // Head up, spitting out a fountain of creek water.
      sfx.splash(0.35)
      fx.ripple(e.x, e.y, e.z, 0.7)
      juice.drops(e.x, e.y + 0.4, e.z, 8, 0.3, 2.6)
      juice.popup(e.x, e.y + 1.3, e.z, 'Pfffft!', '', '#9fe8ff')
      break
    case 'boing':
      sfx.whoosh(0.8)
      juice.drops(b.x, s.course.water, b.z, 10, 1.4, 3.4, s.course.water - 0.05, '#eef8ff')
      juice.popup(b.x, s.course.water + 2, b.z, 'Boing!', '', '#ffe28a')
      break
    case 'out':
      juice.drops(b.x, b.y + 1, b.z, 12, 2.2, 1.6, b.y - 0.05, '#eef8ff')
      sfx.drip()
      shout('Brrr! Shake it off')
      d.dripT = 3
      break
    case 'checkpoint': {
      const st = s.course.stones[e.stone]
      if (st.name && e.stone !== s.course.first) shout(`${st.name}! A splash comes back here`)
      sfx.ding(0.5)
      break
    }
    case 'crawdad': {
      sfx.pickup()
      if (d.mode === 'catch') {
        setScore(s.points)
        if (e.value > 1) {
          juice.praise('Golden crawdad! +3', 0.7, '#ffd45a')
          juice.sparkles(b.x, b.y + 1, b.z, 16, '#ffd45a', 2.4)
          setMission({ text: 'Catch a golden crawdad', done: 1, total: 1 })
        }
        else juice.popup(b.x, b.y + 1.6, b.z, 'Crawdad!', '+1', '#ff8a5c')
        break
      }
      const bonus = LEVELS[d.level].crawdadBonus
      if (bonus) run.elapsed = Math.max(0, run.elapsed - bonus)
      juice.popup(b.x, b.y + 1.6, b.z, 'Crawdad!', bonus ? `-${bonus} s` : `${e.count} caught`, '#ff8a5c')
      break
    }
    case 'spawn': {
      const st = s.course.stones[e.stone]
      fx.ripple(st.x, s.course.water + 0.02, st.z, 0.6)
      if (e.value > 1) shout('A golden crawdad! Worth 3')
      break
    }
    case 'gust':
      shout(`Current! Lean ${e.side > 0 ? 'left (LB)' : 'right (RB)'}`)
      sfx.plip(2)
      break
    case 'turn':
      if (e.why === 'bell') { sfx.clank(1); juice.praise('Ding! Now back home!', 0.6, '#ffd45a') }
      else sfx.whoosh(0.25)
      break
    case 'finish':
      sfx.clank(1)
      juice.sparkles(b.x, b.y + 1.4, b.z, 24, '#ffd45a', 3)
      break
  }
}

const IN_WATER = new Set(['topple', 'under', 'surface', 'swim', 'boing'])

function statusLine(s: CrossState) {
  const st = s.course.stones[s.at]
  const where = IN_WATER.has(s.phase) ? 'Swim back to the big rock' : s.phase === 'turn' ? 'Turning round' : STONES[st.kind].name
  const bits = [where]
  if (s.mode === 'catch') bits.push(s.crawdads.size ? `${s.crawdads.size} crawdads out · S turns round` : 'S turns round')
  else if (s.caught) bits.push(`${s.caught} crawdad${s.caught > 1 ? 's' : ''}`)
  if (s.falls) bits.push(`${s.falls} splash${s.falls > 1 ? 'es' : ''}`)
  return bits.join(' · ')
}

/** Every frame on the stones, either game: bubbles under, the swim's wake, drips after. */
function tickFeel(d: CreekRunData, s: CrossState, dt: number) {
  const b = s.body
  const w = s.course.water
  if (s.phase === 'under' && Math.random() < dt * 30) juice.bubbles(b.x + (Math.random() - 0.5) * 0.4, w - 0.6, b.z + (Math.random() - 0.5) * 0.4, 2, w)
  if (s.phase === 'swim' || s.phase === 'surface') {
    d.wakeT += dt
    if (d.wakeT > 0.28) { d.wakeT = 0; fx.ripple(b.x, w + 0.02, b.z, 0.45) }
  }
  if (d.dripT > 0) {
    d.dripT -= dt
    if (Math.random() < dt * 9 * Math.min(1, d.dripT)) juice.drops(b.x + (Math.random() - 0.5) * 0.3, b.y + 0.6 + Math.random() * 0.8, b.z + (Math.random() - 0.5) * 0.3, 1, 0.1, 0.2)
  }
}

function catchMedal(level: CreekLevel, points: number) {
  const m = CATCH_MEDALS[level]
  return points >= m.gold ? 'gold' : points >= m.silver ? 'silver' : points >= m.bronze ? 'bronze' : null
}

/** Onto the stones for either game. */
function startOnStones(run: Run, mode: CrossMode) {
  const level = creekLevel()
  const lane = creekLane.slot % MAX_LANES
  const racing = creekLane.racing
  creekLane.slot = 0
  creekLane.racing = false
  const d: CreekRunData = { level, mode, statusT: 0, ladder: pitchLadder(10), dripT: 0, wakeT: 0, rec: mode === 'cross' ? newRecorder() : null }
  run.data.creek = d
  // ?test plays the same crossing every run, so the browser tests repeat exactly.
  startCrossing(courseFor(level, lane), TEST_MODE ? 7 : 1 + Math.floor(Math.random() * 1000), mode)
  crosser.onEvent = (e) => onCreekEvent(run, e)
  useCreekGhost.setState({ ghost: mode === 'cross' && !racing ? loadCreekGhost(level) : null, t: 0 })
  // A lobby race's crossing is only a ghost for your own lane's line, so don't keep it.
  if (racing && lane) d.rec = null
  return d
}

function offStones() {
  setMission(null)
  crosser.onEvent = null
  endCrossing()
  juice.clear()
  useCreekGhost.setState({ ghost: null, t: 0 })
}

const GROUP = (tab: string, order: number): ActivitySpec['group'] => ({ id: 'creek', name: 'Cross the Creek', tab, order })

function medalFor(level: CreekLevel, t: number) {
  const m = MEDALS[level]
  return t <= m.gold ? 'gold' : t <= m.silver ? 'silver' : t <= m.bronze ? 'bronze' : null
}

export function registerCreek(hm: Heightmap): () => void {
  hmRef = hm
  courses.clear()
  initCrosser(hm)
  useCreekReady.setState((s) => ({ version: s.version + 1 }))
  const offs: (() => void)[] = []
  offs.push(registerActivity({
    id: 'creek-cross',
    name: 'Cross the Creek',
    blurb: 'Hop the slippery stones to the other bank without falling in.',
    place: 'creek',
    start: { x: START.x, z: START.z, radius: RING_RADIUS },
    leaveRadius: LEAVE_RADIUS,
    scoring: 'time',
    countdown: 3,
    difficulty: CREEK_DIFFICULTY,
    controls: CREEK_CONTROLS,
    group: GROUP('Cross', 0),
    // Side by side with whoever's in the farm: each racer gets a lane of stones (creekLane).
    multiplayer: 'race',
    goal: 'Get to the bell on the far bank as fast as you can. Race your best run\'s ghost.',
    rules: [
      'Keep the needle in the green: tap LB or RB (Q or E) to lean back.',
      'Mossy and wet stones are slippery. Big rocks are safe.',
      'Fall in and you swim back to the last big rock. The clock keeps going.',
      'Each crawdad you land on takes a second off. Shale Master: ring the bell, then cross back.',
    ],
    onStart: (run) => {
      const level = startOnStones(run, 'cross').level
      setStatus('On Launch Rock. Get ready!')
      setMission(level === 'little' ? { text: 'Catch a crawdad', done: 0, total: 1 } : { text: 'Cross with dry feet', done: 0, total: 1 })
    },
    onTick: (run, dt) => {
      const d = run.data.creek as CreekRunData
      const s = crosser.state
      if (!s) return
      s.locked = false
      tickFeel(d, s, dt)
      if (d.rec) { recordGhost(d.rec, s, dt); useCreekGhost.setState({ t: d.rec.t }) }
      if (s.phase === 'done') {
        // Let the bell ring a beat before the results card.
        if (s.phaseT > 0.8) finishActivity()
        return
      }
      d.statusT += dt
      if (d.statusT > 0.2) {
        d.statusT = 0
        setStatus(statusLine(s))
        setMission(d.level === 'little' ? { text: 'Catch a crawdad', done: Math.min(1, s.caught), total: 1 } : { text: 'Cross with dry feet', done: s.falls === 0 && progress(s) >= 1 ? 1 : 0, total: 1 })
      }
    },
    resultNote: (run, result) => {
      const s = crosser.lastState
      if (!s) return ''
      const bits = [s.falls === 0 && result.completed ? 'Dry feet!' : `${s.falls} splash${s.falls === 1 ? '' : 'es'}`]
      if (s.caught) bits.push(`${s.caught} crawdad${s.caught > 1 ? 's' : ''}`)
      if (s.saves) bits.push(`${s.saves} save${s.saves > 1 ? 's' : ''}`)
      const m = MEDALS[(run.data.creek as CreekRunData).level]
      bits.push(`gold under ${m.gold} s`)
      return bits.join(' · ')
    },
    resultBadge: (run, result) => (result.completed ? medalFor((run.data.creek as CreekRunData).level, result.value) : null),
    resultStats: () => {
      const s = crosser.lastState
      if (!s) return []
      return [
        { label: 'Stuck it', value: s.stuck },
        { label: 'Best streak', value: s.bestStreak },
        { label: 'Splashes', value: s.falls },
      ]
    },
    onEnd: (run, result) => {
      const d = run.data.creek as CreekRunData | undefined
      // A new best crossing leaves its ghost for next time.
      if (d?.rec && result?.completed) saveCreekGhost(d.level, result.value, d.rec)
      offStones()
    },
  }))
  offs.push(registerActivity({
    id: 'creek-catch',
    name: 'Crawdad Catch',
    blurb: 'Hop back and forth over the stones and grab every crawdad you can.',
    place: 'creek',
    start: { x: START.x, z: START.z, radius: RING_RADIUS },
    leaveRadius: LEAVE_RADIUS,
    scoring: 'points',
    units: 'crawdads',
    duration: CATCH_SECONDS,
    countdown: 3,
    difficulty: CREEK_DIFFICULTY,
    controls: CATCH_CONTROLS,
    group: GROUP('Crawdad Catch', 1),
    goal: 'Catch as many crawdads as you can in a minute.',
    rules: [
      'Crawdads keep turning up on the stones. Land on one to catch it.',
      'A golden crawdad counts 3. Press S (stick back) to turn round.',
      'Keep the needle in the green with LB / RB (Q / E).',
      'Fall in and you swim back to the last big rock. The clock keeps going.',
    ],
    onStart: (run) => {
      startOnStones(run, 'catch')
      setStatus('On Launch Rock. Get ready!')
      setMission({ text: 'Catch a golden crawdad', done: 0, total: 1 })
    },
    onTick: (run, dt) => {
      const d = run.data.creek as CreekRunData
      const s = crosser.state
      if (!s) return
      s.locked = false
      tickFeel(d, s, dt)
      d.statusT += dt
      if (d.statusT > 0.2) { d.statusT = 0; setStatus(statusLine(s)) }
    },
    resultNote: (run) => {
      const s = crosser.lastState
      if (!s) return ''
      const m = CATCH_MEDALS[(run.data.creek as CreekRunData).level]
      return [s.falls === 0 ? 'Dry feet!' : `${s.falls} splash${s.falls === 1 ? '' : 'es'}`, `gold at ${m.gold}`].join(' · ')
    },
    resultBadge: (run, result) => catchMedal((run.data.creek as CreekRunData).level, result.value),
    resultStats: () => {
      const s = crosser.lastState
      if (!s) return []
      return [
        { label: 'Crawdads', value: s.caught },
        { label: 'Best streak', value: s.bestStreak },
        { label: 'Splashes', value: s.falls },
      ]
    },
    onEnd: () => offStones(),
  }))
  offs.push(registerGameState('creek', () => ({ level: creekLevel(), crossing: crosserSnapshot() })))
  return () => {
    offs.forEach((off) => off())
    if (crosser.on) endCrossing()
  }
}
