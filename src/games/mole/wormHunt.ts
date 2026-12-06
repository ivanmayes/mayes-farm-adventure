/**
 * Worm Hunt: be the mole for 90 seconds and eat as many worms as you can round
 * the den. Golden worms count 3. Stay up too long and the hawk snatches two.
 * Deep-dig worms are a bonus snack and don't count.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { registerActivity } from '../activities'
import { becomeMole, DEN, HUNT_ID, leaveMole, mole } from './mole'
import { MOLE_CONTROLS } from './controls'

/** The start ring, just north-east of the den (the side you arrive on from the road). */
export const HUNT_START = { x: DEN.x + 6, z: DEN.z - 6 }

export function registerWormHunt(_hm: Heightmap): () => void {
  return registerActivity({
    id: HUNT_ID,
    name: 'Worm Hunt',
    blurb: 'Burrow round the den and eat as many worms as you can in 90 seconds.',
    goal: 'Eat as many worms as you can before the 90 seconds run out.',
    rules: [
      'You start as the mole, under the hay field.',
      'Burrow into a worm to eat it. Golden worms count 3.',
      'Q (pad B) sniffs out worms further away.',
      'Stay up too long and the hawk swoops for 2 of your worms. Dig back in!',
    ],
    place: 'mole',
    start: { x: HUNT_START.x, z: HUNT_START.z, radius: 2 },
    scoring: 'points',
    units: 'worms',
    duration: 90,
    leaveRadius: 60,
    controls: MOLE_CONTROLS,
    onStart: () => {
      mole.hunt = true
      if (!mole.active) becomeMole(DEN.x, DEN.z)
      mole.worms.clear(7)
    },
    onEnd: () => {
      mole.hunt = false
      leaveMole()
    },
  })
}
