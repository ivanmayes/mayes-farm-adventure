/**
 * Bear: Honey hunt. Five wild bee hives hang low in the south woods around the
 * bear den. Sniff (Q / pad B) to smell which way the nearest one is; walk up to
 * a hive to take its honey. Find all five; the clock only matters for your best.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, addPoints, setStatus, finishActivity } from '../activities'
import { setProps, clearProps, type Prop } from '../props'
import { fx } from '../fx'
import { placeById, bearingTo } from '../../world/places'
import { animalState, becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { player } from '../../player/motor'
import { spotNear, roundRandom } from './common'

export const HONEY_HUNT = {
  hives: 5,
  near: 12,
  far: 55,
  /** Walk this close to take the honey. */
  reach: 2.6,
  /** Sniffing makes the nearest hive sparkle this often (seconds). */
  sparkleEvery: 0.5,
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']

export function registerHoneyHunt(hm: Heightmap): () => void {
  const den = placeById('bear-den')!.at
  let hives: Prop[] = []
  let found = 0, sparkle = 0
  const unregister = registerActivity({
    id: 'honey-hunt',
    name: 'Honey hunt',
    blurb: 'Be the bear. Sniff out five bee hives in the woods.',
    goal: 'Find all five hives. Your best time is kept.',
    rules: [
      'Sniff (Q / pad B) to smell which way the nearest hive is.',
      'Walk right up to a hive to take its honey.',
      'Bears climb steep woods. Stand up (C / X) to look around.',
    ],
    place: 'bear-den',
    controls: animalGameControls('bear'),
    start: { x: den[0] + 6, z: den[1] - 8, radius: 2.2 },
    scoring: 'time',
    leaveRadius: 110,
    onStart: () => {
      becomeAnimal('bear')
      const rand = roundRandom()
      hives = Array.from({ length: HONEY_HUNT.hives }, (): Prop => {
        const [x, z] = spotNear(hm, den[0], den[1], HONEY_HUNT.near, HONEY_HUNT.far, rand, 34)
        // Hanging at bear height off a branch.
        return { kind: 'hive', x, y: sampleHeight(hm, x, z) + 1.1, z, rot: rand() * 6 }
      })
      found = 0
      sparkle = 0
      setProps('honey-hunt', hives)
    },
    onTick: (_run, dt) => {
      const p = player.motor?.pos
      if (!p) return
      let best: Prop | null = null, bd = Infinity
      for (const h of hives) {
        if (h.hidden) continue
        const d = Math.hypot(h.x - p.x, h.z - p.z)
        if (d < HONEY_HUNT.reach) {
          h.hidden = true
          found++
          fx.pop(h.x, h.y, h.z, '#f0b030')
          addPoints(1, found < HONEY_HUNT.hives ? `Honey! ${found} of ${HONEY_HUNT.hives}` : 'All the honey!')
          if (found >= HONEY_HUNT.hives) { finishActivity(); return }
          continue
        }
        if (d < bd) { bd = d; best = h }
      }
      if (!best) return
      const sniffing = animalState.senseT > 0
      if (sniffing) {
        sparkle -= dt
        if (sparkle <= 0) {
          sparkle = HONEY_HUNT.sparkleEvery
          fx.pop(best.x, best.y + 0.5, best.z, '#f0c86a', 0.9)
        }
        const dir = COMPASS[Math.round(bearingTo(p.x, p.z, best.x, best.z) / 45) % 8]
        setStatus(`${found} of ${HONEY_HUNT.hives} · honey to the ${dir}, ${Math.round(bd)} m`)
      } else setStatus(`${found} of ${HONEY_HUNT.hives} · sniff (Q) to smell honey`)
    },
    onEnd: () => {
      // The game is over: back to being you.
      becomeHuman()
      clearProps('honey-hunt')
      hives = []
    },
  })
  return unregister
}
