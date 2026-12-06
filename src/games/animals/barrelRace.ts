/**
 * Horse: Barrel race. Three barrels in the north hay field. Ride round each one
 * in order (a full loop, either way), then gallop back through the start line.
 * Brushing a barrel costs two seconds. Fastest time wins.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, setStatus, shout, finishActivity, type Run } from '../activities'
import { CourseRun, showCourse, type Course } from '../course'
import { setProps, clearProps, type Prop } from '../props'
import { fx } from '../fx'
import { placeById } from '../../world/places'
import { becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { player } from '../../player/motor'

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
}

export function registerBarrelRace(hm: Heightmap): () => void {
  const at = placeById('horse-herd')!.at
  const sx = at[0] - 8, sz = at[1] - 8
  const barrels: Prop[] = BARREL_RACE.barrels.map(([dx, dz]) => ({ kind: 'barrel', x: sx + dx, y: sampleHeight(hm, sx + dx, sz + dz), z: sz + dz }))
  // The start / finish line: ride back west over it to finish.
  const home: Course = { id: 'barrel-home', name: 'Barrel race', gates: [{ x: sx + 4, z: sz, heading: Math.PI / 2, width: 12, kind: 'gate' }] }
  let next = 0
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
      'Touching a barrel adds 2 seconds.',
      'Gallop (Shift / LT) on the straights, slow down to turn.',
    ],
    place: 'horse-herd',
    controls: animalGameControls('horse'),
    start: { x: sx, z: sz, radius: 2.2 },
    scoring: 'time',
    duration: BARREL_RACE.cutoff,
    leaveRadius: 90,
    onStart: () => {
      becomeAnimal('horse')
      next = 0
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
      barrels.forEach((b, i) => {
        if (!knocked.has(i) && Math.hypot(p.x - b.x, p.z - b.z) < BARREL_RACE.knockRadius) {
          knocked.add(i)
          run.elapsed += BARREL_RACE.knockPenalty
          fx.puff(b.x, b.y + 0.5, b.z, 0.7)
          shout(`Bumped it! +${BARREL_RACE.knockPenalty} s`)
        }
      })
      if (next < barrels.length) {
        const b = barrels[next]
        const d = Math.hypot(p.x - b.x, p.z - b.z)
        const inLoop = d < BARREL_RACE.loopRadius
        if (inLoop) {
          const ang = Math.atan2(p.x - b.x, p.z - b.z)
          if (lastAngle !== null) swept += Math.atan2(Math.sin(ang - lastAngle), Math.cos(ang - lastAngle))
          lastAngle = ang
          if (Math.abs(swept) >= BARREL_RACE.loopTurn) {
            fx.pop(b.x, b.y + 1.2, b.z, '#f0c86a')
            next++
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
      clearProps('barrel-race')
      showCourse(null)
      finishLine = null
    },
  })
  return unregister
}
