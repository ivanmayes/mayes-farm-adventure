/**
 * Easy / Pro for the animal home games, kept in the browser per game. Easy is
 * the first-time default (the youngest are likeliest to try first); X on the
 * start card switches, and bests are kept per level (docs/mini-games.md).
 */
import type { Difficulty } from '../activities'

export type AnimalLevel = 'easy' | 'pro'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

export interface EasyPro {
  difficulty: Difficulty
  pro: () => boolean
  set: (l: AnimalLevel) => void
}

/** Levels for one game, stored at farm-adventure:<game>:level. */
export function easyPro(game: string, label = 'Level'): EasyPro {
  const key = `farm-adventure:${game}:level`
  let level: AnimalLevel = storage()?.getItem(key) === 'pro' ? 'pro' : 'easy'
  const set = (l: AnimalLevel) => {
    level = l
    storage()?.setItem(key, l)
  }
  return {
    difficulty: {
      label,
      levels: [{ id: 'easy', name: 'Easy' }, { id: 'pro', name: 'Pro' }],
      current: () => level,
      set: (id) => set(id === 'pro' ? 'pro' : 'easy'),
    },
    pro: () => level === 'pro',
    set,
  }
}

export interface Medals { gold: number; silver: number; bronze: number }
type MedalTable = Record<AnimalLevel, Medals>

/**
 * The results card line: "Gold medal!" and what the next medal needs. Time games
 * (lower is better) and points games (higher is better). Numbers come from the
 * headless playtest (npm run dogfood:animals): gold is about the bot's run,
 * silver a good adult run, bronze what most kids manage.
 */
export function medalNote(table: MedalTable, scoring: 'time' | 'points', unit: string, pro: () => boolean) {
  return (_run: unknown, result: { value: number; completed: boolean }) => {
    if (!result.completed) return ''
    const m = table[pro() ? 'pro' : 'easy']
    const v = result.value
    const ok = (t: number) => (scoring === 'time' ? v <= t : v >= t)
    const medal = ok(m.gold) ? 'Gold' : ok(m.silver) ? 'Silver' : ok(m.bronze) ? 'Bronze' : null
    const want = (name: string, t: number) => ` ${name} is ${scoring === 'time' ? `${t} s` : `${t} ${unit}`}.`
    const next = medal === 'Gold' ? '' : medal === 'Silver' ? want('Gold', m.gold) : medal === 'Bronze' ? want('Silver', m.silver) : want('Bronze', m.bronze)
    return (medal ? `${medal} medal!` : 'Nice try!') + next
  }
}
