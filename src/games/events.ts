/**
 * A tiny event bus so game systems can react to each other without importing
 * each other: the player says "flip", a mini game counts it.
 *   const off = onGameEvent('trampoline:flip', (e) => ...); off()
 */
export interface GameEvents {
  'trampoline:bounce': { id: string; speed: number }
  'trampoline:flip': { id: string; dir: 1 | -1 }
  /** Every landing on the mat after a trick (or a wobble/flop): name is '' for a plain bounce. */
  'trampoline:trick': { id: string; name: string; grade: 'clean' | 'wobbly' | 'flop'; dir: -1 | 0 | 1; flips: number; halfTwists: number; seat: boolean; points: number; height: number }
  'activity:start': { id: string }
  'activity:end': { id: string; value: number; completed: boolean; newBest: boolean }
  'target:hit': { id: string; kind: string; points: number }
  'projectile:water': { kind: string; skips: number }
  'course:gate': { course: string; index: number; total: number }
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
