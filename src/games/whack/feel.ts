/**
 * Garden Guard's game feel: what whack.ts saw happen this frame, for the
 * scene to show (dirt clods, score pop-ups, shockwave rings, hit-stop, the
 * carrot tug). Kept apart from the rules so the rules stay pure and testable.
 */
import type { MoleKind } from './rules'

export type FeelEvent =
  | { kind: 'bonk'; hole: number; points: number; moleKind: MoleKind; combo: number }
  | { kind: 'clank' | 'cat' | 'pop' | 'dust'; hole: number }
  | { kind: 'steal'; hole: number; carrot: number }
  | { kind: 'slam' | 'whiff' }

export const feel = {
  /** Waiting for the scene's next frame. */
  queue: [] as FeelEvent[],
  /** Seconds left of the hit-stop: the bonked mole and the mallet hold still. */
  hitStop: 0,
  /** In the last seconds of the round: mounds rumble. */
  rush: false,
  /** Counts for tests (Playwright reads them through whackState). */
  shown: { clods: 0, popups: 0, rings: 0, tugs: 0 },
}

export function pushFeel(e: FeelEvent) {
  feel.queue.push(e)
  if (feel.queue.length > 40) feel.queue.shift()
}
