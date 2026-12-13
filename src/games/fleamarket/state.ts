/**
 * Who is playing Moomoo's Flea Market. While `flea.active` the character waits, hidden,
 * by the start ring (src/player/Player.tsx) and FleaScene.tsx draws Moomoo and owns the camera.
 * Kept apart from flea.ts so Player.tsx doesn't pull in the activity.
 */
import type { FleaSession, LevelId, SolverMove } from './rules'

export const flea = {
  active: false,
  session: null as FleaSession | null,
  level: 'little' as LevelId,
  /** 0-based order of the Market Day (3 orders). */
  order: 0,
  /** The hint on show (where to stand, which way to go), until the next slide. */
  hint: null as SolverMove | null,
  /** Seconds the SOLD moment has left before the next order comes in. */
  soldPause: 0,
  /** Seconds of wobble left per piece (a bonk). */
  wobble: [] as number[],
}
