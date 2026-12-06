/** The controls strip (bottom left) while you're an animal, and the start of every animal game's strip. */
import type { GameControl } from '../games/activities'
import { ANIMALS, type AnimalId } from './animals'

const free = new Map<AnimalId, GameControl[]>()
const games = new Map<AnimalId, GameControl[]>()

/** Labels of the strip entries that are also buttons in free play (ActivityPanel wires them up). */
export const BACK_TO_YOU = 'be you again'
export const GET_OFF = 'get off'
export const ANIMALS_BUTTON = 'animals'

/** Free play: the animal's keys plus changing back and the picker. The same list each time (the HUD compares by reference). */
export function animalControls(id: AnimalId): GameControl[] {
  let list = free.get(id)
  if (!list) {
    const ride = ANIMALS[id].ride
    free.set(id, (list = [
      ...verbs(id),
      ride ? { key: 'E', pad: 'Y', label: GET_OFF } : { key: 'F', pad: 'Y', label: BACK_TO_YOU },
      { key: 'B', pad: 'D-pad ↓', label: ANIMALS_BUTTON },
    ]))
  }
  return list
}

/** In an animal's game: just its moves (the game keeps you the animal until it ends; R quits). */
export function animalGameControls(id: AnimalId): GameControl[] {
  let list = games.get(id)
  if (!list) games.set(id, (list = verbs(id)))
  return list
}

function verbs(id: AnimalId): GameControl[] {
  const v = ANIMALS[id].verbs
  return [
    { key: 'Space', pad: 'A', label: v.jump },
    { key: 'Shift', pad: 'LT', label: v.fast },
    { key: 'C', pad: 'X', label: v.low },
    { key: 'Q', pad: 'B', label: v.sense },
  ]
}
