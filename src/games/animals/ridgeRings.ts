/**
 * Eagle: Ridge rings. Take off from the nest on the west bluff and fly through
 * eight rings down along the bluff to the creek bend. Flap to climb, dive (Shift / LT)
 * for speed. Fastest time wins; there's plenty of time, so nobody runs out.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, setStatus, shout, finishActivity } from '../activities'
import { CourseRun, showCourse, type Course, type Gate } from '../course'
import { placeById } from '../../world/places'
import { becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { player } from '../../player/motor'

/** Ring centres: x, z and height in the farm's elevation units (the nest lip is about 74). */
export const RIDGE_RINGS: [number, number, number][] = [
  [-250, 15, 82], [-245, -30, 74], [-235, -75, 66], [-215, -110, 58],
  [-190, -140, 47], [-165, -165, 36], [-140, -185, 28], [-110, -190, 24],
]

export function ridgeCourse(hm: Heightmap): Course {
  const gates: Gate[] = RIDGE_RINGS.map(([x, z, y], i) => {
    const [nx, nz] = RIDGE_RINGS[Math.min(i + 1, RIDGE_RINGS.length - 1)]
    const [px, pz] = RIDGE_RINGS[Math.max(i - 1, 0)]
    // Face along the line from the ring before to the ring after.
    const dx = nx - px, dz = nz - pz
    const above = Math.max(5, y - sampleHeight(hm, x, z))
    return { x, z, heading: Math.atan2(-dx, -dz), width: 10, above, kind: 'ring' }
  })
  return { id: 'ridge-rings', name: 'Ridge rings', gates }
}

export function registerRidgeRings(hm: Heightmap): () => void {
  const nest = placeById('eagle-nest')!.at
  const course = ridgeCourse(hm)
  let cr: CourseRun | null = null
  const prev = new THREE.Vector3()
  const unregister = registerActivity({
    id: 'ridge-rings',
    name: 'Ridge rings',
    blurb: 'Be the eagle. Fly the rings down the west bluff.',
    goal: 'Fly through all eight rings, in order, as fast as you can.',
    rules: [
      'Flap (Space / A) to take off and climb. Hold it to keep climbing.',
      'Dive (Shift / LT) to go fast. Slow glide (C) to line up a ring.',
      'Missed a ring? Turn round and go through it: the next one only lights up when you do.',
    ],
    place: 'eagle-nest',
    controls: animalGameControls('eagle'),
    start: { x: nest[0] + 4, z: nest[1] - 4, radius: 2 },
    scoring: 'time',
    duration: 240,
    leaveRadius: 400,
    onStart: () => {
      becomeAnimal('eagle')
      cr = new CourseRun(course, hm)
      showCourse(cr)
      if (player.motor) prev.copy(player.motor.pos)
    },
    onTick: () => {
      const p = player.motor?.pos
      if (!p || !cr) return
      const e = cr.update(prev, p)
      prev.copy(p)
      if (e === 'finish') { finishActivity(); return }
      if (e === 'gate') shout(`Ring ${cr.passed} of ${cr.total}!`)
      const c = cr.centre(cr.next)
      setStatus(`Ring ${cr.passed + 1} of ${cr.total} · ${Math.round(Math.hypot(c.x - p.x, c.z - p.z))} m`)
    },
    onEnd: () => {
      // The game is over: back to being you.
      becomeHuman()
      showCourse(null)
      cr = null
    },
  })
  return unregister
}
