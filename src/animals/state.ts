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
import { becomeMole, DEN as MOLE_DEN, leaveMole, mole } from '../games/mole/mole'

/** Herd kinds the picker and the den games claim for each ridden animal (the nearest one, from anywhere). */
export const RIDE_KINDS = { horse: ['Horse', 'Horse_White'], bull: ['Bull'] } as const
/**
 * Free riding (the kids, 2026-12-12: "just hop on a horse or a cow, any of the ones in the game"):
 * walk up to ANY herd animal and press E. Cows ride like the bull, the donkey like a horse.
 */
export const FREE_RIDE = { horse: ['Horse', 'Horse_White', 'Donkey'], bull: ['Bull', 'Cow'] } as const
export const ALL_RIDE_KINDS: readonly string[] = [...FREE_RIDE.horse, ...FREE_RIDE.bull]
/** How close you must stand to a herd animal to climb on, metres (from its middle: a cow is 2.3 m long). */
export const RIDE_REACH = 3.2
/** Which animal you become riding a herd animal of this kind. */
export const rideAnimalFor = (kind: string): 'horse' | 'bull' => ((FREE_RIDE.bull as readonly string[]).includes(kind) ? 'bull' : 'horse')
/** What the prompt calls it: "ride the cow", "ride the white horse". */
export const rideName = (kind: string) => (kind === 'Horse_White' ? 'white horse' : kind.toLowerCase())
/** The herd animal you could climb on from here, if any. */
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


/** Turn into an animal where you stand. Riding claims a herd animal: `ride` picks which one. */
export function becomeAnimal(id: AnimalId, ride?: Rideable | null) {
  const m = player.motor
  if (!m) return
  if (animalState.id === id && !ride) return
  // The mole is a body of its own (src/games/mole): climb out of the ground first.
  if (mole.active) leaveMole()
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
  // Climbing down beside it only on dry ground (swimming you just slide off where you are).
  const rode = !!animalState.ride && m.grounded && !m.swimming
  releaseRide()
  m.setBody(HUMAN_BODY)
  if (rode) {
    // Climb down beside it, not inside it.
    const f = animalState.facing
    m.pos.x += Math.cos(f) * 1.1
    m.pos.z -= Math.sin(f) * 1.1
    m.vel.set(0, 0, 0)
    m.teleport(m.pos)
  }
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

/** Picker entries: the animals (ANIMAL_ORDER), then the mole, then "Me". */
export const PICK_MOLE = ANIMAL_ORDER.length
export const PICK_ME = PICK_MOLE + 1
const PICK_COUNT = PICK_ME + 1

export const openPicker = () => useWorld.setState({ animalPicker: mole.active ? PICK_MOLE : Math.max(0, ANIMAL_ORDER.indexOf(animalState.id ?? 'fox')) })
export const closePicker = () => useWorld.setState({ animalPicker: null })
export function movePicker(step: number) {
  const i = useWorld.getState().animalPicker
  if (i === null) return
  useWorld.setState({ animalPicker: (i + step + PICK_COUNT) % PICK_COUNT })
}
/** Pick entry i: 0-5 are the animals, 6 the mole, 7 "back to me". */
export function pickEntry(i: number) {
  const id = ANIMAL_ORDER[i]
  if (id) becomeAnimal(id)
  else if (i === PICK_MOLE) moleHere()
  else {
    leaveMole()
    becomeHuman()
  }
  closePicker()
}

/**
 * Become the mole right where you stand (the picker), not only at the den molehill.
 * Standing on a road, a floor or in the pond, it digs in at the nearest soft
 * ground within 15 m; with none that close, it pops up at the den.
 */
export function moleHere() {
  const m = player.motor
  if (!m || mole.active || !mole.dig) return
  const spot = softGroundNear(m.pos.x, m.pos.z, 15) ?? MOLE_DEN
  becomeMole(spot.x, spot.z)
}

/** The nearest diggable ground (soft or slow) within r metres, searched in rings. */
export function softGroundNear(x: number, z: number, r: number): { x: number; z: number } | null {
  const dig = mole.dig
  if (!dig) return null
  if (dig.at(x, z).level <= 1) return { x, z }
  for (let d = 1; d <= r; d += 1) {
    const n = Math.max(8, Math.round(d * 4))
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2
      const px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d
      if (dig.at(px, pz).level <= 1) return { x: px, z: pz }
    }
  }
  return null
}
