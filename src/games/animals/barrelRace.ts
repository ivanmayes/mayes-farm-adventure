/**
 * Horse: Barrel race. Three barrels in the north hay field. Ride round each one
 * in order (a full loop, either way), then gallop back through the start line.
 * Brushing a barrel costs two seconds. Fastest time wins. The horse can't turn
 * on the spot at a gallop (turnAtSpeed), so ease off before each barrel.
 * Pro: a heavier horse that turns wider, tighter loops, and a bump costs five seconds.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, setStatus, setMission, shout, finishActivity, type Run } from '../activities'
import { CourseRun, showCourse, type Course } from '../course'
import { setProps, clearProps, type Prop } from '../props'
import { fx, juice, pitchLadder } from '../fx'
import { placeById } from '../../world/places'
import { becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { setHorseGrip } from '../../animals/animals'
import { player } from '../../player/motor'
import { easyPro, medalNote } from './levels'
import { sfx } from '../../audio/sfx'

export const BARREL_RACE = {
  /** Barrels relative to the start line, metres east (x) and south (z): out east into the open hay field. */
  barrels: [[22, -12], [22, 12], [46, 0]] as [number, number][],
  /** Loop round a barrel within this distance. */
  loopRadius: 9,
  /** How much of a full turn round a barrel counts as rounding it. */
  loopTurn: Math.PI * 2 * 0.85,
  knockRadius: 1.1,
  knockPenalty: 2,
  cutoff: 180,
  /** Pro. */
  proLoopRadius: 8,
  proKnockRadius: 1.3,
  proKnockPenalty: 5,
}

export const BARREL_LEVEL = easyPro('barrel-race')
export const BARREL_MEDALS = {
  easy: { gold: 30, silver: 32, bronze: 38 },
  pro: { gold: 33, silver: 42, bronze: 60 },
}
const rules = () => BARREL_LEVEL.pro()
  ? { loop: BARREL_RACE.proLoopRadius, knock: BARREL_RACE.proKnockRadius, penalty: BARREL_RACE.proKnockPenalty }
  : { loop: BARREL_RACE.loopRadius, knock: BARREL_RACE.knockRadius, penalty: BARREL_RACE.knockPenalty }

export function registerBarrelRace(hm: Heightmap): () => void {
  const at = placeById('horse-herd')!.at
  const sx = at[0] - 8, sz = at[1] - 8
  const barrels: Prop[] = BARREL_RACE.barrels.map(([dx, dz]) => ({ kind: 'barrel', x: sx + dx, y: sampleHeight(hm, sx + dx, sz + dz), z: sz + dz }))
  // The start / finish line: ride back west over it to finish.
  const home: Course = { id: 'barrel-home', name: 'Barrel race', gates: [{ x: sx + 4, z: sz, heading: Math.PI / 2, width: 12, kind: 'gate' }] }
  let next = 0
  // Juice: each clean barrel a note higher; a bump drops you back to the bottom.
  const ladder = pitchLadder(6)
  let swept = 0
  let lastAngle: number | null = null
  let knocked = new Set<number>()
  let finishLine: CourseRun | null = null
  const prev = new THREE.Vector3()
  const unregister = registerActivity({
    id: 'barrel-race',
    name: 'Barrel race',
    blurb: 'Ride the horse round three barrels and back. Fastest time wins.',
    goal: 'Loop round barrel 1, 2 and 3 in order, then gallop back over the start line.',
    rules: [
      'Ride all the way round each barrel (left or right, your choice).',
      'Touching a barrel adds 2 seconds (5 on Pro).',
      'Gallop (Shift / LT) on the straights. A galloping horse turns wide: ease off to turn tight.',
      'Pro: the horse turns wider at a gallop, you loop closer to each barrel, and a bump costs 5 s.',
    ],
    difficulty: BARREL_LEVEL.difficulty,
    resultNote: medalNote(BARREL_MEDALS, 'time', 's', BARREL_LEVEL.pro),
    place: 'horse-herd',
    controls: animalGameControls('horse'),
    start: { x: sx, z: sz, radius: 2.2 },
    scoring: 'time',
    duration: BARREL_RACE.cutoff,
    leaveRadius: 90,
    holdForGo: true,
    onStart: () => {
      setHorseGrip(BARREL_LEVEL.pro() ? 'pro' : 'easy')
      becomeAnimal('horse')
      next = 0
      ladder.miss()
      setMission({ text: 'Barrels', done: 0, total: barrels.length })
      swept = 0
      lastAngle = null
      knocked = new Set()
      finishLine = null
      setProps('barrel-race', barrels)
      if (player.motor) prev.copy(player.motor.pos)
    },
    onTick: (run: Run) => {
      const p = player.motor?.pos
      if (!p) return
      const r = rules()
      barrels.forEach((b, i) => {
        if (!knocked.has(i) && Math.hypot(p.x - b.x, p.z - b.z) < r.knock) {
          knocked.add(i)
          run.elapsed += r.penalty
          fx.puff(b.x, b.y + 0.5, b.z, 0.7)
          sfx.thunk(0.8)
          shout(`Bumped it! +${r.penalty} s`)
          ladder.miss()
          juice.shake(0.08)
          juice.clods(b.x, b.y + 0.4, b.z, 8, '#7a5232', 2)
        }
      })
      if (next < barrels.length) {
        const b = barrels[next]
        const d = Math.hypot(p.x - b.x, p.z - b.z)
        const inLoop = d < r.loop
        if (inLoop) {
          const ang = Math.atan2(p.x - b.x, p.z - b.z)
          if (lastAngle !== null) swept += Math.atan2(Math.sin(ang - lastAngle), Math.cos(ang - lastAngle))
          lastAngle = ang
          if (Math.abs(swept) >= BARREL_RACE.loopTurn) {
            fx.pop(b.x, b.y + 1.2, b.z, '#f0c86a')
            sfx.ding(0.5)
            const clean = !knocked.has(next)
            if (!clean) ladder.miss()
            sfx.chime(ladder.next(), clean)
            juice.sparkles(b.x, b.y + 1.2, b.z, 14, '#f0c86a', 2)
            juice.ring(b.x, b.y + 0.05, b.z, r.loop * 0.6, '#fff3c4')
            if (clean) juice.praise(next === barrels.length - 1 ? 'Clean round!' : 'Clean turn!', 0.4 + next * 0.2)
            next++
            setMission({ text: 'Barrels', done: next, total: barrels.length })
            if (next === barrels.length) juice.punchFov(4)
            swept = 0
            lastAngle = null
            shout(next < barrels.length ? `Barrel ${next}!` : 'Now home!')
            if (next === barrels.length) {
              finishLine = new CourseRun(home, hm)
              showCourse(finishLine)
            }
          }
        } else {
          swept = 0
          lastAngle = null
        }
        setStatus(`Barrel ${next + 1} of ${barrels.length}${inLoop ? ` · ${Math.round((Math.abs(swept) / (Math.PI * 2)) * 100)}% round` : ''}`)
      } else if (finishLine) {
        setStatus('Back over the start line!')
        if (finishLine.update(prev, p) === 'finish') finishActivity()
      }
      prev.copy(p)
    },
    onEnd: () => {
      // The game is over: back to being you.
      becomeHuman()
      setHorseGrip('easy')
      clearProps('barrel-race')
      showCourse(null)
      finishLine = null
    },
  })
  return unregister
}
