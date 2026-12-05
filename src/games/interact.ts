/**
 * Things you walk up to and press E (controller: Y) to use: a mini game's start
 * spot, the swing, a fishing spot. Vehicles keep their own "E · drive" and win
 * when both are in reach.
 *
 *   const off = registerInteractable({ id: 'swing', x, z, radius: 2, label: () => 'sit on the swing', use: () => ... })
 */
export interface Interactable {
  id: string
  x: number
  z: number
  /** How close you need to be, metres. */
  radius: number
  /** Prompt text after "E · ", or null to hide it right now (e.g. while a game is running). */
  label: () => string | null
  use: () => void
}

const items = new Map<string, Interactable>()

export function registerInteractable(it: Interactable): () => void {
  items.set(it.id, it)
  return () => {
    if (items.get(it.id) === it) items.delete(it.id)
  }
}

/** The closest usable thing within its radius of (x, z), with its label, or null. */
export function nearestInteractable(x: number, z: number): { item: Interactable; label: string } | null {
  let best: { item: Interactable; label: string } | null = null
  let bestD = Infinity
  for (const it of items.values()) {
    const d = Math.hypot(x - it.x, z - it.z)
    if (d > it.radius || d >= bestD) continue
    const label = it.label()
    if (label === null) continue
    best = { item: it, label }
    bestD = d
  }
  return best
}

export const allInteractables = () => [...items.values()]
