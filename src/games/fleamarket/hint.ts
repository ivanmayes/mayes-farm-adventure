/**
 * Asks the solver for the best next move. In the browser it thinks in a worker (a Normal room can
 * take a second or two); in Node (the headless check) it answers at once. Only the latest
 * question gets an answer, and a question nobody wants any more stops the worker's search.
 */
import { solve, type PieceDef, type FleaSession, type Room, type SolverMove } from './rules'

export interface HintQuestion { id: number; room: Room; pieces: (PieceDef & { gone?: boolean })[]; moo: { x: number; y: number }; cap: number }

let worker: Worker | null = null
let asked = 0
let thinking = false

export function askHint(s: FleaSession, cap: number, done: (move: SolverMove | null) => void) {
  dropHint()
  const q: HintQuestion = { id: ++asked, room: s.room, pieces: s.pieces.map((p) => ({ ...p })), moo: { x: s.moo.x, y: s.moo.y }, cap }
  if (typeof Worker === 'undefined') { done(solve(q.room, q.pieces, q.moo, cap)?.next ?? null); return }
  worker ??= new Worker(new URL('./hintWorker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<{ id: number; next: SolverMove | null }>) => {
    if (e.data.id !== asked) return
    thinking = false
    done(e.data.next)
  }
  thinking = true
  worker.postMessage(q)
}

/** Forget any question still being thought about (a move was made, the order changed, the game ended). */
export function dropHint() {
  asked++
  if (thinking && worker) { worker.terminate(); worker = null }
  thinking = false
}
