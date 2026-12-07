/**
 * Eagle: Ridge rings. Take off from the nest on the west bluff and fly through
 * eight rings down along the bluff to the creek bend. Flap to climb, dive (Shift / LT)
 * for speed. Fastest time wins; there's plenty of time, so nobody runs out.
 * Pro: the rings are a lot smaller.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, setStatus, setMission, shout, finishActivity } from '../activities'
import { juice, pitchLadder } from '../fx'
import { CourseRun, showCourse, type Course, type Gate } from '../course'
import { placeById } from '../../world/places'
import { becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { player } from '../../player/motor'
import { easyPro, medalNote } from './levels'
import { sfx } from '../../audio/sfx'

/** Ring centres: x, z and height in the farm's elevation units (the nest lip is about 74; the bluff top by ring 1 is about 85 since the climbing stretch). */
export const RIDGE_RINGS: [number, number, number][] = [
  [-250, 15, 92], [-245, -30, 74], [-235, -75, 66], [-215, -110, 58],
  [-190, -140, 47], [-165, -165, 36], [-140, -185, 28], [-110, -190, 24],
]

export const RIDGE_LEVEL = easyPro('ridge-rings')
export const RIDGE_MEDALS = {
  easy: { gold: 36, silver: 39, bronze: 48 },
  pro: { gold: 39, silver: 42, bronze: 52 },
}
/** Ring width (m) per level. */
export const RING_WIDTH = { easy: 10, pro: 5.5 }

export function ridgeCourse(hm: Heightmap, width = RING_WIDTH.easy): Course {
  const gates: Gate[] = RIDGE_RINGS.map(([x, z, y], i) => {
    const [nx, nz] = RIDGE_RINGS[Math.min(i + 1, RIDGE_RINGS.length - 1)]
    const [px, pz] = RIDGE_RINGS[Math.max(i - 1, 0)]
    // Face along the line from the ring before to the ring after.
    const dx = nx - px, dz = nz - pz
    const above = Math.max(5, y - sampleHeight(hm, x, z))
    return { x, z, heading: Math.atan2(-dx, -dz), width, above, kind: 'ring' }
  })
  return { id: 'ridge-rings', name: 'Ridge rings', gates }
}

export function registerRidgeRings(hm: Heightmap): () => void {
  const nest = placeById('eagle-nest')!.at
  let cr: CourseRun | null = null
  const ladder = pitchLadder(10)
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
      'Pro: the rings are half the size.',
    ],
    difficulty: RIDGE_LEVEL.difficulty,
    resultNote: medalNote(RIDGE_MEDALS, 'time', 's', RIDGE_LEVEL.pro),
    place: 'eagle-nest',
    controls: animalGameControls('eagle'),
    start: { x: nest[0] + 4, z: nest[1] - 4, radius: 2 },
    scoring: 'time',
    duration: 240,
    leaveRadius: 400,
    holdForGo: true,
    onStart: () => {
      becomeAnimal('eagle')
      cr = new CourseRun(ridgeCourse(hm, RIDGE_LEVEL.pro() ? RING_WIDTH.pro : RING_WIDTH.easy), hm)
      showCourse(cr)
      if (player.motor) prev.copy(player.motor.pos)
      ladder.miss()
      setMission({ text: 'Rings', done: 0, total: cr.total })
    },
    onTick: () => {
      const p = player.motor?.pos
      if (!p || !cr) return
      const e = cr.update(prev, p)
      prev.copy(p)
      if (e === 'finish') { finishActivity(); return }
      if (e === 'gate') {
        shout(`Ring ${cr.passed} of ${cr.total}!`)
        sfx.ding(0.4 + cr.passed * 0.05)
        // Juice: each ring a note higher, a burst of feathers and light where you went through.
        sfx.chime(ladder.next())
        const g = cr.centre(cr.next - 1)
        juice.sparkles(g.x, g.y, g.z, 16, '#fff6d8', 2.4)
        juice.ring(p.x, p.y, p.z, 2.2, '#fff3c4')
        juice.punchFov(2.5)
        setMission({ text: 'Rings', done: cr.passed, total: cr.total })
        if (cr.passed === Math.ceil(cr.total / 2)) juice.praise('Halfway!', 0.5)
        else if (cr.passed === cr.total - 1) juice.praise('Last ring!', 0.7)
      }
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
