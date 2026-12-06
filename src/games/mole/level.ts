/**
 * The mole's levels, kept in the browser and changed on the Worm Hunt card
 * (X, D-pad up / down). They apply to free play too.
 *   Easy: the hawk comes late and never takes worms; worms are easy to catch.
 *   Pro:  the hawk comes sooner and faster; worms feel you coming and dive away once.
 * Medals for the Worm Hunt, per level.
 */
import { create } from 'zustand'
import type { Difficulty } from '../activities'

export type MoleLevel = 'easy' | 'pro'
const KEY = 'farm-adventure:mole:level'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
const load = (): MoleLevel => (storage()?.getItem(KEY) === 'pro' ? 'pro' : 'easy')

export const useMoleLevel = create<{ level: MoleLevel }>(() => ({ level: load() }))
export const moleLevel = () => useMoleLevel.getState().level
export function setMoleLevel(level: MoleLevel) {
  storage()?.setItem(KEY, level)
  useMoleLevel.setState({ level })
}

export interface MoleTuning {
  /** Seconds up top before the hawk comes, and how fast it closes in (m/s). */
  hawkAfter: number
  hawkCloseIn: number
  /** Worms the hawk takes when it swoops during the Worm Hunt. */
  hawkTakes: number
  /** How close a burrowing mole must get to eat a worm, metres. */
  eatRadius: number
  /** Worms feel a mole this close and dive away once (0 = never). */
  shyRadius: number
}

export const TUNING: Record<MoleLevel, MoleTuning> = {
  easy: { hawkAfter: 6, hawkCloseIn: 2.6, hawkTakes: 0, eatRadius: 1.2, shyRadius: 0 },
  pro: { hawkAfter: 3, hawkCloseIn: 4.2, hawkTakes: 2, eatRadius: 0.9, shyRadius: 2.6 },
}
export const tuning = () => TUNING[moleLevel()]

export const MOLE_DIFFICULTY: Difficulty = {
  label: 'Mole',
  levels: [{ id: 'easy', name: 'Easy' }, { id: 'pro', name: 'Pro' }],
  current: () => moleLevel(),
  set: (id) => setMoleLevel(id === 'pro' ? 'pro' : 'easy'),
}

export type Medal = 'gold' | 'silver' | 'bronze'
/** Worms for bronze / silver / gold in 90 s. A kid steering by hand gets 15-25 on Easy. */
export const MEDALS: Record<MoleLevel, Record<Medal, number>> = {
  easy: { bronze: 10, silver: 20, gold: 30 },
  pro: { bronze: 8, silver: 16, gold: 24 },
}
export function medalFor(level: MoleLevel, worms: number): Medal | null {
  const m = MEDALS[level]
  return worms >= m.gold ? 'gold' : worms >= m.silver ? 'silver' : worms >= m.bronze ? 'bronze' : null
}
