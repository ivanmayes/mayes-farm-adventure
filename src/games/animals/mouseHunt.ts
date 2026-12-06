/**
 * Fox: Mouse hunt. Mice hide in the grass around the fox den; you see the grass
 * rustle over them. Pounce (Space / A) and land on one to catch it. Listening
 * (Q / pad B) makes every mouse rustle at once. As many as you can in 90 seconds.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, addPoints, setStatus } from '../activities'
import { onGameEvent } from '../events'
import { fx } from '../fx'
import { setProps, clearProps, type Prop } from '../props'
import { placeById } from '../../world/places'
import { animalState, becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { player } from '../../player/motor'
import { spotNear, roundRandom } from './common'

export const MOUSE_HUNT = {
  mice: 5,
  /** Land within this of a mouse to catch it, metres. */
  catchRadius: 2.0,
  /** Mice hide this far from the den. */
  near: 5,
  far: 22,
  rustleEvery: 1.4,
  duration: 90,
}

interface Mouse { prop: Prop; rustle: number }

export function registerMouseHunt(hm: Heightmap): () => void {
  const den = placeById('fox-den')!.at
  let mice: Mouse[] = []
  let offs: (() => void)[] = []
  let rand = roundRandom(1)
  const hide = (m: Mouse) => {
    const [x, z] = spotNear(hm, den[0], den[1], MOUSE_HUNT.near, MOUSE_HUNT.far, rand)
    m.prop.x = x
    m.prop.z = z
    m.prop.y = sampleHeight(hm, x, z)
    m.prop.hidden = true
    m.rustle = rand() * MOUSE_HUNT.rustleEvery
  }
  const unregister = registerActivity({
    id: 'mouse-hunt',
    name: 'Mouse hunt',
    blurb: 'Be the fox. Pounce on the mice hiding in the grass.',
    goal: 'Catch as many mice as you can in 90 seconds.',
    rules: [
      'Watch for the grass rustling: a mouse is under it.',
      'Pounce (jump) and land on it to catch it.',
      'Listen to make every mouse rustle at once.',
    ],
    place: 'fox-den',
    controls: animalGameControls('fox'),
    start: { x: den[0] + 4, z: den[1] + 4, radius: 1.8 },
    scoring: 'points',
    units: 'mice',
    duration: MOUSE_HUNT.duration,
    leaveRadius: 45,
    onStart: () => {
      becomeAnimal('fox')
      rand = roundRandom()
      mice = Array.from({ length: MOUSE_HUNT.mice }, (): Mouse => ({ prop: { kind: 'mouse', x: 0, y: 0, z: 0 }, rustle: 0 }))
      mice.forEach(hide)
      setProps('mouse-hunt', mice.map((m) => m.prop))
      offs = [
        onGameEvent('animal:land', (e) => {
          if (e.id !== 'fox') return
          const hit = mice.find((m) => Math.hypot(m.prop.x - e.x, m.prop.z - e.z) < MOUSE_HUNT.catchRadius)
          if (!hit) return
          fx.pop(hit.prop.x, hit.prop.y + 0.2, hit.prop.z, '#f0c86a')
          addPoints(1, 'Got one!')
          hide(hit)
        }),
      ]
    },
    onTick: (_run, dt) => {
      const listening = animalState.senseT > 0
      const p = player.motor?.pos
      let nearest = Infinity
      for (const m of mice) {
        m.rustle -= dt * (listening ? 3 : 1)
        if (m.rustle <= 0) {
          m.rustle = MOUSE_HUNT.rustleEvery * (0.7 + rand() * 0.6)
          fx.puff(m.prop.x, m.prop.y + 0.1, m.prop.z, listening ? 0.6 : 0.4)
        }
        if (p) nearest = Math.min(nearest, Math.hypot(m.prop.x - p.x, m.prop.z - p.z))
      }
      setStatus(nearest < 3 ? 'Right here! Pounce!' : nearest < 8 ? 'Close… listen (Q)' : 'Look for rustling grass')
    },
    onEnd: () => {
      // The game is over: back to being you.
      becomeHuman()
      offs.forEach((off) => off())
      offs = []
      clearProps('mouse-hunt')
      mice = []
    },
  })
  return unregister
}
