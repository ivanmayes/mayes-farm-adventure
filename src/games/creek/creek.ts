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
import { finishActivity, registerActivity, setMission, setStatus, shout, type Difficulty, type GameControl, type Run } from '../activities'
import { TEST_MODE, registerGameState } from '../../debug/testHooks'
import { sfx } from '../../audio/sfx'
import { juice, pitchLadder } from '../fx'
import { playClip } from '../playerApi'
import { rumble } from '../../controls/input'
import { LEVELS, STONES, type CreekLevel } from './balance'
import { buildCourse, CENTRE, LEAVE_RADIUS, RING_RADIUS, START, type Course } from './course'
import { crosser, crosserSnapshot, endCrossing, initCrosser, startCrossing } from './crosser'
import { progress, type CrossEvent, type CrossState, type FallReason } from './cross'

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

export const CREEK_CONTROLS: GameControl[] = [
  { key: 'Q / E', pad: 'LB / RB', label: 'lean left / right' },
  { key: 'Space', pad: 'A', label: 'hop' },
  { key: 'Shift + Space', pad: 'LT + A', label: 'long jump' },
  { key: 'A / D', pad: 'L stick', label: 'pick a stone' },
  { key: 'C', pad: 'X', label: 'crouch (steadier)' },
]

// ---- The courses, built once from the real creek ----
const courses = new Map<CreekLevel, Course>()
let hmRef: Heightmap | null = null
export function courseFor(level: CreekLevel): Course {
  let c = courses.get(level)
  if (!c && hmRef) {
    const h = hmRef
    const water = waterLevelAt(CENTRE.x, CENTRE.z)
    c = buildCourse(level, Number.isFinite(water) ? water : sampleHeight(h, CENTRE.x, CENTRE.z) + 0.9, (x, z) => sampleHeight(h, x, z))
    courses.set(level, c)
  }
  return c!
}
/** Bumped when the courses are (re)built, so CreekView rebuilds its stones. */
export const useCreekReady = create<{ version: number }>(() => ({ version: 0 }))

interface CreekRunData { level: CreekLevel; statusT: number; ladder: ReturnType<typeof pitchLadder> }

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
      sfx.splash(1)
      juice.drops(e.x, e.y, e.z, 26, 2.6, 4)
      juice.ring(e.x, e.y + 0.02, e.z, 1.6, '#e9fbff')
      juice.droplets(0.7)
      juice.shake(0.06)
      juice.praise('SPLOOSH!', 0.8, '#9fe8ff')
      rumble(1, 0.6, 350)
      break
    case 'out':
      playClip('Hit_Knockback', { rate: 0.6, from: 0.5 })
      juice.drops(b.x, b.y + 1, b.z, 14, 1.4, 1.5)
      sfx.drip()
      shout('Brrr! Shake it off')
      break
    case 'checkpoint': {
      const st = s.course.stones[e.stone]
      if (st.name && e.stone !== s.course.first) shout(`${st.name}! A splash comes back here`)
      sfx.ding(0.5)
      break
    }
    case 'crawdad': {
      const bonus = LEVELS[d.level].crawdadBonus
      if (bonus) run.elapsed = Math.max(0, run.elapsed - bonus)
      sfx.pickup()
      juice.popup(b.x, b.y + 1.6, b.z, 'Crawdad!', bonus ? `-${bonus} s` : `${e.count} caught`, '#ff8a5c')
      break
    }
    case 'gust':
      shout(`Current! Lean ${e.side > 0 ? 'left (LB)' : 'right (RB)'}`)
      sfx.plip(2)
      break
    case 'turn':
      sfx.clank(1)
      juice.praise('Ding! Now back home!', 0.6, '#ffd45a')
      break
    case 'finish':
      sfx.clank(1)
      juice.sparkles(b.x, b.y + 1.4, b.z, 24, '#ffd45a', 3)
      break
  }
}

function statusLine(s: CrossState) {
  const st = s.course.stones[s.at]
  const where = s.phase === 'swim' || s.phase === 'topple' ? 'Swim back to the big rock' : s.phase === 'turn' ? 'Turning round' : STONES[st.kind].name
  const bits = [where]
  if (s.caught) bits.push(`${s.caught} crawdad${s.caught > 1 ? 's' : ''}`)
  if (s.falls) bits.push(`${s.falls} splash${s.falls > 1 ? 'es' : ''}`)
  return bits.join(' · ')
}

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
    goal: 'Get to the bell on the far bank as fast as you can.',
    rules: [
      'Keep the needle in the green: tap LB or RB (Q or E) to lean back.',
      'Mossy and wet stones are slippery. Big rocks are safe.',
      'Fall in and you swim back to the last big rock. The clock keeps going.',
      'Each crawdad you land on takes a second off. Shale Master: ring the bell, then cross back.',
    ],
    onStart: (run) => {
      const level = creekLevel()
      run.data.creek = { level, statusT: 0, ladder: pitchLadder(10) } satisfies CreekRunData
      // ?test plays the same crossing every run, so the browser tests repeat exactly.
      startCrossing(courseFor(level), TEST_MODE ? 7 : 1 + Math.floor(Math.random() * 1000))
      crosser.onEvent = (e) => onCreekEvent(run, e)
      setStatus('On Launch Rock. Get ready!')
      setMission(level === 'little' ? { text: 'Catch a crawdad', done: 0, total: 1 } : { text: 'Cross with dry feet', done: 0, total: 1 })
    },
    onTick: (run, dt) => {
      const d = run.data.creek as CreekRunData
      const s = crosser.state
      if (!s) return
      s.locked = false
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
    onEnd: () => {
      setMission(null)
      crosser.onEvent = null
      endCrossing()
      juice.clear()
    },
  }))
  offs.push(registerGameState('creek', () => ({ level: creekLevel(), crossing: crosserSnapshot() })))
  return () => {
    offs.forEach((off) => off())
    if (crosser.on) endCrossing()
  }
}
