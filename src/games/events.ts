/**
 * A tiny event bus so game systems can react to each other without importing
 * each other: the player says "flip", a mini game counts it.
 *   const off = onGameEvent('trampoline:flip', (e) => ...); off()
 */
import type { Grade, LandedTrick } from './trampoline/tricks'
export interface GameEvents {
  /** Every mat landing: bounce speed out, impact speed in, and how early the pump was pressed (s, -1 none). */
  'trampoline:bounce': { id: string; speed: number; impact: number; pumpLead: number }
  'trampoline:flip': { id: string; dir: 1 | -1 }
  /** Every landing on the mat after a trick (or a wobble/flop): name is '' for a plain bounce. */
  'trampoline:trick': LandedTrick & { id: string; height: number }
  /** Touched down after letting go of the tree swing: metres along the launch line from under the seat. */
  'swing:landed': { distance: number; grade: Grade; slack: boolean; x: number; y: number; z: number; trail: number[] }
  'activity:start': { id: string }
  'activity:end': { id: string; value: number; completed: boolean; newBest: boolean; level: string | null }
  /** Stopped with no result (quit, walked away). */
  'activity:cancel': { id: string }
  'target:hit': { id: string; kind: string; points: number }
  'projectile:water': { kind: string; skips: number }
  'course:gate': { course: string; index: number; total: number }
  /** You turned into an animal (or back: id null). */
  'animal:change': { id: string | null }
  /** An animal's jump verb (pounce, strike, flap, leap) left the ground here. */
  'animal:jump': { id: string; x: number; z: number }
  /** An animal came down from its jump verb here. */
  'animal:land': { id: string; x: number; z: number }
  /** The sense key (listen, sniff, whinny...). */
  'animal:sense': { id: string }
  /** A fish (or a boot) landed: species id, inches, pounds, and whether it beat the journal. */
  'fishing:catch': { species: string; length: number; weight: number; newBest: boolean }
}

type Handler<K extends keyof GameEvents> = (e: GameEvents[K]) => void
const handlers = new Map<keyof GameEvents, Set<Handler<never>>>()

export function onGameEvent<K extends keyof GameEvents>(name: K, fn: Handler<K>): () => void {
  let set = handlers.get(name)
  if (!set) handlers.set(name, (set = new Set()))
  set.add(fn as Handler<never>)
  return () => set.delete(fn as Handler<never>)
}

export function emitGameEvent<K extends keyof GameEvents>(name: K, e: GameEvents[K]) {
  for (const fn of handlers.get(name) ?? []) (fn as Handler<K>)(e)
}
