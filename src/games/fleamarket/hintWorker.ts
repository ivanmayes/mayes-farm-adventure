/** Runs the solver off the main thread, so a hint press never stalls the game (see hint.ts). */
import { solve } from './rules'
import type { HintQuestion } from './hint'

self.onmessage = (e: MessageEvent<HintQuestion>) => {
  const { id, room, pieces, moo, cap } = e.data
  self.postMessage({ id, next: solve(room, pieces, moo, cap)?.next ?? null })
}
