/**
 * Flip challenge on Amirah's trampoline: as many flips as you can in 30 seconds.
 * Front flips 10, backflips 15. The first game on the shared framework, and the
 * smallest example of one: register, listen for an event, add points.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { registerActivity, addPoints } from '../activities'
import { onGameEvent } from '../events'
import { TRAMPOLINES } from '../../world/trampolines'

export function registerFlipChallenge(_hm: Heightmap): () => void {
  const t = TRAMPOLINES[0]
  let off: (() => void) | null = null
  const unregister = registerActivity({
    id: 'flip-challenge',
    name: 'Flip challenge',
    blurb: 'Most flips in 30 seconds. Backflips (hold S) score more.',
    place: 'trampoline',
    // Beside the trampoline, on the house side.
    start: { x: t.x + 5, z: t.z + 3.5, radius: 1.6 },
    scoring: 'points',
    units: 'pts',
    duration: 30,
    leaveRadius: 25,
    onStart: () => {
      off = onGameEvent('trampoline:flip', (e) => {
        if (e.id !== t.id) return
        addPoints(e.dir < 0 ? 15 : 10, e.dir < 0 ? 'Backflip! +15' : 'Flip! +10')
      })
    },
    onEnd: () => {
      off?.()
      off = null
    },
  })
  return unregister
}
