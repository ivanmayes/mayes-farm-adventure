/**
 * Worm Hunt: be the mole for 90 seconds and eat as many worms as you can round
 * the den. Golden worms count 3. Stay up too long and the hawk swoops (on Pro it
 * snatches two). Bronze, silver and gold medals per level (level.ts).
 * Deep-dig worms are a bonus snack and don't count.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { registerActivity } from '../activities'
import { becomeMole, DEN, HUNT_ID, leaveMole, mole } from './mole'
import { MOLE_CONTROLS } from './controls'
import { MEDALS, MOLE_DIFFICULTY, medalFor, moleLevel } from './level'
import { endRound, MISSION_BONUS, startRound } from './moleJuice'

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
      'Stay up too long and the hawk swoops. On Pro it snatches 2 worms, and worms dive away the first time you get close.',
      'Eat worms in a row to fill the meter: a full meter starts a 5 s Dig Frenzy (faster digging).',
      `Each round has a mission. Finish it for ${MISSION_BONUS} bonus worms.`,
      'Medals: Easy 10 / 20 / 30 worms, Pro 8 / 16 / 24.',
    ],
    difficulty: MOLE_DIFFICULTY,
    resultNote: (_run, result) => {
      const level = moleLevel()
      const m = medalFor(level, result.value)
      const t = MEDALS[level]
      if (m === 'gold') return 'Gold medal! The best mole on the farm.'
      if (m === 'silver') return `Silver medal. Gold is ${t.gold} worms.`
      if (m === 'bronze') return `Bronze medal. Silver is ${t.silver} worms.`
      return `Bronze is ${t.bronze} worms. Try worm sense (Q) to find them.`
    },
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
      startRound()
    },
    onEnd: () => {
      mole.hunt = false
      endRound()
      leaveMole()
    },
  })
}
