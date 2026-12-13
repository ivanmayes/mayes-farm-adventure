/**
 * Asks the solver for the best next move. In the browser it thinks in a worker (a Normal room can
 * take a second or two); in Node (the headless check) it answers at once. Only the latest
 * question gets an answer.
 */
import { solve, type FleaSession, type SolverMove } from './rules'

let worker: Worker | null = null
let asked = 0

export function askHint(s: FleaSession, cap: number, done: (move: SolverMove | null) => void) {
  const id = ++asked
  const q = { id, room: s.room, pieces: s.pieces.map((p) => ({ ...p })), moo: { x: s.moo.x, y: s.moo.y }, cap }
  if (typeof Worker === 'undefined') { done(solve(q.room, q.pieces, q.moo, cap)?.next ?? null); return }
  worker ??= new Worker(new URL('./hintWorker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<{ id: number; next: SolverMove | null }>) => { if (e.data.id === asked) done(e.data.next) }
  worker.postMessage(q)
}

/** Forget any question still being thought about (a move was made, the order changed). */
export function dropHint() { asked++ }
