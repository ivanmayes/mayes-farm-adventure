/**
 * The fishing journal: how many of each species you've caught and the biggest,
 * one journal per fishing mode (Helper / Normal / Pro, like every game's bests
 * are per level), kept in this browser (localStorage).
 */
import type { ModeId } from './species'

const LEGACY_KEY = 'farm-adventure:fishing:journal'
export const journalKey = (mode: ModeId) => `${LEGACY_KEY}@${mode}`
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

export interface JournalEntry { count: number; best: number }
export type Journal = Record<string, JournalEntry>

export function loadJournal(mode: ModeId): Journal {
  const st = storage()
  // A journal from before the split goes to Normal, the default mode it was most likely kept on.
  const legacy = st?.getItem(LEGACY_KEY)
  if (legacy && !st?.getItem(journalKey('normal'))) st?.setItem(journalKey('normal'), legacy)
  if (legacy) st?.removeItem(LEGACY_KEY)
  try {
    const v = JSON.parse(st?.getItem(journalKey(mode)) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

/** Logs a catch in that mode's journal; true when it beats the best for its species (the first one counts). */
export function recordCatch(j: Journal, mode: ModeId, species: string, length: number): boolean {
  const e = j[species] ?? { count: 0, best: 0 }
  const newBest = length > e.best
  j[species] = { count: e.count + 1, best: Math.max(e.best, length) }
  storage()?.setItem(journalKey(mode), JSON.stringify(j))
  return newBest
}
