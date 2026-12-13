/** Runs the solver off the main thread, so a hint press never stalls the game (see hint.ts). */
import { solve, type PieceDef, type Room } from './rules'

interface Ask { id: number; room: Room; pieces: (PieceDef & { gone?: boolean })[]; moo: { x: number; y: number }; cap: number }

self.onmessage = (e: MessageEvent<Ask>) => {
  const { id, room, pieces, moo, cap } = e.data
  self.postMessage({ id, next: solve(room, pieces, moo, cap)?.next ?? null })
}
