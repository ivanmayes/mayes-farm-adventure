/** The controls strip (bottom left) while you're an animal, and the start of every animal game's strip. */
import type { GameControl } from '../games/activities'
import { ANIMALS, type AnimalId } from './animals'

const cache = new Map<AnimalId, GameControl[]>()

/** The same list each time for an animal (the HUD compares it by reference). */
export function animalControls(id: AnimalId): GameControl[] {
  let list = cache.get(id)
  if (!list) cache.set(id, (list = build(id)))
  return list
}

function build(id: AnimalId): GameControl[] {
  const v = ANIMALS[id].verbs
  const ride = ANIMALS[id].ride
  return [
    { key: 'Space', pad: 'A', label: v.jump },
    { key: 'Shift', pad: 'LT', label: v.fast },
    { key: 'C', pad: 'X', label: v.low },
    { key: 'Q', pad: 'B', label: v.sense },
    ...(ride ? [{ key: 'E', pad: 'Y', label: 'get off' }] : [{ key: 'F', pad: 'Y', label: 'be you again' }]),
    { key: 'B', pad: 'D-pad ↓', label: 'animals' },
  ]
}
