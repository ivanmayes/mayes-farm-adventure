/**
 * Which animal you are, and switching. Plain module state read by frames; the
 * world store only hears about changes (the HUD shows the picker and the controls).
 *
 *   becomeAnimal('fox')   becomeHuman()
 *
 * Riding: the horse and the bull are the real herd animals (src/scene/Animals.tsx).
 * Becoming one claims the nearest herd animal of that kind (it disappears from the
 * herd while you ride); turning back leaves it standing where you got off.
 */
import { HUMAN_BODY, player } from '../player/motor'
import { useWorld } from '../world/store'
import { emitGameEvent } from '../games/events'
import { nearestRideable, type Rideable } from '../scene/Animals'
import { ANIMALS, ANIMAL_ORDER, type AnimalId } from './animals'
import { eagleFlight } from './eagle'

/** Herd kinds each ridden animal can be. */
export const RIDE_KINDS = { horse: ['Horse', 'Horse_White'], bull: ['Bull'] } as const
export const ALL_RIDE_KINDS: readonly string[] = [...RIDE_KINDS.horse, ...RIDE_KINDS.bull]
/** How close you must stand to a horse or the bull to climb on, metres. */
export const RIDE_REACH = 3.2
/** Which animal you become riding a herd animal of this kind. */
export const rideAnimalFor = (kind: string): 'horse' | 'bull' => ((RIDE_KINDS.bull as readonly string[]).includes(kind) ? 'bull' : 'horse')
/** The horse or bull you could climb on from here, if any. */
export const rideableNear = (x: number, z: number) => nearestRideable(ALL_RIDE_KINDS, x, z, RIDE_REACH)

export const animalState = {
  id: null as AnimalId | null,
  /** The herd animal you're riding (horse, bull). */
  ride: null as Rideable | null,
  /** Seconds left of sensing (Q / pad B): mice rustle, honey glows, the way home shows. */
  senseT: 0,
  /** Which way the animal faces (radians, atan2(x, z)); written by the player each frame. */
  facing: 0,
  /** Bull: how far the body is pitched by a buck right now, radians (the rodeo reads it). */
  buck: 0,
  /** A game asks the bull to buck now (the rodeo): strength 0..1, 0 = none pending. */
  buckRequest: 0,
}

export const currentAnimal = () => (animalState.id ? ANIMALS[animalState.id] : null)

/** Turn into an animal where you stand. Riding claims a herd animal: `ride` picks which one. */
export function becomeAnimal(id: AnimalId, ride?: Rideable | null) {
  const m = player.motor
  if (!m) return
  if (animalState.id === id && !ride) return
  releaseRide()
  const spec = ANIMALS[id]
  if (spec.ride) {
    const r = ride ?? nearestRideable(RIDE_KINDS[spec.ride], m.pos.x, m.pos.z)
    if (r) {
      r.claimed = true
      animalState.ride = r
      if (ride) {
        // Mounting: sit where the animal stands, facing its way.
        m.pos.set(r.root.position.x, r.root.position.y, r.root.position.z)
        m.vel.set(0, 0, 0)
        animalState.facing = r.heading
      }
    }
  }
  m.setBody(spec.body)
  if (ride) m.teleport(m.pos)
  animalState.id = id
  animalState.senseT = 0
  eagleFlight.flapT = 0
  eagleFlight.heading = animalState.facing
  useWorld.setState({ animal: id, animalPicker: null })
  emitGameEvent('animal:change', { id })
}

/** Back to being you, standing where the animal was. */
export function becomeHuman() {
  const m = player.motor
  if (!m || !animalState.id) return
  releaseRide()
  m.setBody(HUMAN_BODY)
  animalState.id = null
  animalState.senseT = 0
  useWorld.setState({ animal: null, animalPicker: null })
  emitGameEvent('animal:change', { id: null })
}

function releaseRide() {
  const r = animalState.ride
  const m = player.motor
  if (!r) return
  if (m) {
    r.root.position.set(m.pos.x, m.pos.y, m.pos.z)
    r.heading = animalState.facing
    r.root.rotation.y = r.heading
  }
  r.claimed = false
  animalState.ride = null
}

/** Which herd model the ridden animal shows (a white horse stays white). */
export const rideKind = () => animalState.ride?.kind ?? (animalState.id === 'bull' ? 'Bull' : 'Horse')

// ---- The picker (B / d-pad down) ----

export const openPicker = () => useWorld.setState({ animalPicker: Math.max(0, ANIMAL_ORDER.indexOf(animalState.id ?? 'fox')) })
export const closePicker = () => useWorld.setState({ animalPicker: null })
export const pickerOpen = () => useWorld.getState().animalPicker !== null
export function movePicker(step: number) {
  const i = useWorld.getState().animalPicker
  if (i === null) return
  const n = ANIMAL_ORDER.length + 1 // the last entry is "Me"
  useWorld.setState({ animalPicker: (i + step + n) % n })
}
/** Pick entry i: 0-5 are the animals, 6 is "back to me". */
export function pickEntry(i: number) {
  const id = ANIMAL_ORDER[i]
  if (id) becomeAnimal(id)
  else becomeHuman()
  closePicker()
}
