/**
 * Flip challenge on Amirah's trampoline: as many flips as you can in 30 seconds.
 * Front flips 10, backflips 15. The first game on the shared framework, and the
 * smallest example of one: register, listen for an event, add points.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { registerActivity, addPoints } from '../activities'
import { onGameEvent } from '../events'
import { TRAMPOLINES } from '../../world/trampolines'
import { BOUNCE_CONTROLS } from './controls'
import { BOUNCE_DIFFICULTY } from './assist'

export function registerFlipChallenge(_hm: Heightmap): () => void {
  const t = TRAMPOLINES[0]
  let off: (() => void) | null = null
  const unregister = registerActivity({
    difficulty: BOUNCE_DIFFICULTY,
    id: 'flip-challenge',
    name: 'Flip challenge',
    blurb: 'Most flips in 30 seconds. Back flips score more.',
    goal: 'Get as many points as you can before the 30 seconds run out.',
    rules: [
      'Get on the trampoline and start bouncing.',
      'Every flip you land: front flip 10, back flip 15.',
      'Walk away from the trampoline and the game stops.',
    ],
    place: 'trampoline',
    controls: BOUNCE_CONTROLS,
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
