/**
 * The fishing journal: how many of each species you've caught and the biggest,
 * kept in this browser (localStorage), like the mini games' bests.
 */
const KEY = 'farm-adventure:fishing:journal'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

export interface JournalEntry { count: number; best: number }
export type Journal = Record<string, JournalEntry>

export function loadJournal(): Journal {
  try {
    const v = JSON.parse(storage()?.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

/** Logs a catch; true when it beats the best for its species (the first one counts). */
export function recordCatch(j: Journal, species: string, length: number): boolean {
  const e = j[species] ?? { count: 0, best: 0 }
  const newBest = length > e.best
  j[species] = { count: e.count + 1, best: Math.max(e.best, length) }
  storage()?.setItem(KEY, JSON.stringify(j))
  return newBest
}
