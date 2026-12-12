/**
 * Bear: Honey hunt. Five wild bee hives hang low in the south woods around the
 * bear den. Sniff (Q / pad B) to smell which way the nearest one is; walk up to
 * a hive to take its honey. Find all five; the clock only matters for your best.
 * Pro: seven hives, the sniff only gives a direction, and the bees come after
 * you when you take their honey (run! every second they catch you costs one).
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, addPoints, setStatus, setMission, finishActivity, shout, padOn, type Run } from '../activities'
import { setProps, clearProps, type Prop } from '../props'
import { fx, juice, pitchLadder } from '../fx'
import { placeById, bearingTo } from '../../world/places'
import { animalState, becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { player } from '../../player/motor'
import { spotNear, roundRandom } from './common'
import { easyPro, medalNote } from './levels'
import { sfx } from '../../audio/sfx'

export const HONEY_HUNT = {
  hives: 5,
  near: 12,
  far: 55,
  /** Walk this close to take the honey. */
  reach: 2.6,
  /** Sniffing makes the nearest hive sparkle this often (seconds). */
  sparkleEvery: 0.5,
  /** Pro. */
  proHives: 7,
  /** The swarm chases this fast for this long; inside stingRadius it costs stingCost seconds a second. */
  beeSpeed: 6.2,
  beeTime: 6,
  stingRadius: 2.2,
  stingCost: 1,
}

export const HONEY_LEVEL = easyPro('honey-hunt')
export const HONEY_MEDALS = {
  easy: { gold: 20, silver: 28, bronze: 40 },
  pro: { gold: 38, silver: 48, bronze: 65 },
}
const hiveCount = () => (HONEY_LEVEL.pro() ? HONEY_HUNT.proHives : HONEY_HUNT.hives)

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']

export function registerHoneyHunt(hm: Heightmap): () => void {
  const den = placeById('bear-den')!.at
  let hives: Prop[] = []
  let found = 0, sparkle = 0
  /** Pro: the swarm chasing you, and when it gives up. */
  let bees: { x: number; y: number; z: number; t: number; buzz: number; sting: number } | null = null
  const ladder = pitchLadder(8)
  const unregister = registerActivity({
    id: 'honey-hunt',
    name: 'Honey hunt',
    blurb: 'Be the bear. Sniff out five bee hives in the woods.',
    goal: 'Find all the hives. Your best time is kept.',
    rules: [
      'Sniff (Q / pad B) to smell which way the nearest hive is.',
      'Walk right up to a hive to take its honey.',
      'Bears climb steep woods. Stand up (C / X) to look around.',
      'Pro: seven hives, and the bees chase you. Run (Shift)!',
    ],
    difficulty: HONEY_LEVEL.difficulty,
    resultNote: medalNote(HONEY_MEDALS, 'time', 's', HONEY_LEVEL.pro),
    place: 'bear-den',
    controls: animalGameControls('bear'),
    start: { x: den[0] + 6, z: den[1] - 8, radius: 2.2 },
    scoring: 'time',
    leaveRadius: 110,
    holdForGo: true,
    onStart: () => {
      becomeAnimal('bear')
      const rand = roundRandom()
      bees = null
      hives = Array.from({ length: hiveCount() }, (): Prop => {
        const [x, z] = spotNear(hm, den[0], den[1], HONEY_HUNT.near, HONEY_HUNT.far, rand, 34)
        // Hanging at bear height off a branch.
        return { kind: 'hive', x, y: sampleHeight(hm, x, z) + 1.1, z, rot: rand() * 6 }
      })
      found = 0
      sparkle = 0
      ladder.miss()
      setMission({ text: 'Honey', done: 0, total: hiveCount() })
      setProps('honey-hunt', hives)
    },
    onTick: (run: Run, dt) => {
      const p = player.motor?.pos
      if (!p) return
      if (bees) {
        bees.t -= dt
        const dx = p.x - bees.x, dz = p.z - bees.z, d = Math.hypot(dx, dz)
        if (d > 0.01) {
          const step = Math.min(d, HONEY_HUNT.beeSpeed * dt)
          bees.x += (dx / d) * step
          bees.z += (dz / d) * step
        }
        bees.y += (p.y + 1.2 - bees.y) * Math.min(1, dt * 3)
        bees.buzz -= dt
        if (bees.buzz <= 0) {
          bees.buzz = 0.12
          fx.pop(bees.x + Math.sin(run.elapsed * 23) * 0.4, bees.y, bees.z + Math.cos(run.elapsed * 19) * 0.4, '#3a2a08', 0.35)
        }
        if (d < HONEY_HUNT.stingRadius) {
          run.elapsed += HONEY_HUNT.stingCost * dt
          bees.sting -= dt
          if (bees.sting <= 0) { bees.sting = 1; shout('Stung! Run!'); juice.flash(0.18, '#ff9040'); juice.shake(0.05) }
        }
        if (bees.t <= 0) bees = null
      }
      let best: Prop | null = null, bd = Infinity
      for (const h of hives) {
        if (h.hidden) continue
        const d = Math.hypot(h.x - p.x, h.z - p.z)
        if (d < HONEY_HUNT.reach) {
          h.hidden = true
          found++
          fx.pop(h.x, h.y, h.z, '#f0b030')
          sfx.slurp(true, ladder.next())
          addPoints(1, found < hiveCount() ? `Honey! ${found} of ${hiveCount()}` : 'All the honey!')
          // Juice: a gold splash, each hive a note higher.
          juice.sparkles(h.x, h.y, h.z, 18, '#f0b030', 2.2)
          juice.ring(h.x, h.y - 1.05, h.z, 1.6, '#ffe39a')
          juice.popup(h.x, h.y + 0.9, h.z, '+1', `${found} of ${hiveCount()}`, '#ffe39a')
          setMission({ text: 'Honey', done: found, total: hiveCount() })
          if (found >= hiveCount()) { juice.praise('All the honey!', 1, '#ffd23f'); juice.punchFov(5) }
          else if (found === hiveCount() - 1) juice.praise('One more!', 0.6)
          if (found >= hiveCount()) { finishActivity(); return }
          if (HONEY_LEVEL.pro()) {
            bees = { x: h.x, y: h.y, z: h.z, t: HONEY_HUNT.beeTime, buzz: 0, sting: 0 }
            sfx.buzz()
          }
          continue
        }
        if (d < bd) { bd = d; best = h }
      }
      if (!best) return
      const sniffing = animalState.senseT > 0
      const pro = HONEY_LEVEL.pro()
      if (sniffing) {
        sparkle -= dt
        if (sparkle <= 0 && !pro) {
          sparkle = HONEY_HUNT.sparkleEvery
          fx.pop(best.x, best.y + 0.5, best.z, '#f0c86a', 0.9)
        }
        const dir = COMPASS[Math.round(bearingTo(p.x, p.z, best.x, best.z) / 45) % 8]
        setStatus(`${found} of ${hiveCount()} · honey to the ${dir}${pro ? '' : `, ${Math.round(bd)} m`}`)
      } else setStatus(bees ? `${found} of ${hiveCount()} · bees! run (${padOn() ? 'LT' : 'Shift'})` : `${found} of ${hiveCount()} · sniff (${padOn() ? 'B' : 'Q'}) to smell honey`)
    },
    onEnd: () => {
      // The game is over: back to being you.
      becomeHuman()
      clearProps('honey-hunt')
      hives = []
      bees = null
    },
  })
  return unregister
}
