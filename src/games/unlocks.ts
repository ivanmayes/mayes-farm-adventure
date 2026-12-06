/**
 * Rewards unlocked by the family score boards (like Horsey Hustle's horses that
 * unlock at 1,250 m): each player (by character name) earns them with places and
 * records, and keeps them in the browser. The skins thread owns what each one
 * looks like and how it's worn (src/player); these are the rules and the ids.
 *
 *   farm-adventure:unlocks = { "<player name>": ["scarf-red", ...] }
 *
 * checkUnlocks(name) runs after every finished game and returns what's new,
 * so the results card can say "Unlocked: Gold scarf!".
 */
import type { ActivitySpec } from './activities'
import type { ScoreRow } from './scoreboard'

export interface Unlock {
  id: string
  name: string
  /** How to get it, for the Records room: "Hold a farm record". */
  how: string
}

/** What a player's standing looks like across every board. */
export interface Standing {
  /** Boards they're on (game@level). */
  boards: number
  /** Different games they're on any board of. */
  games: number
  /** Places in a top 3. */
  podiums: number
  /** Farm records held (first place). */
  records: number
  /** Farm records held on a game's hardest level. */
  hardRecords: number
  /** On the board on every level of at least one game with two or more levels. */
  everyLevel: boolean
}

/** Everyone has these from the start, so every kid has something to wear (skins thread, 2026-12-06). */
export const FREE_UNLOCKS = ['scarf-red', 'cape-blue']

/** Ids match the skins thread's COSMETIC_IDS (src/player/characters/cosmetics.ts), which draws them. */
export const UNLOCKS: (Unlock & { earned: (s: Standing) => boolean })[] = [
  { id: 'scarf-blue', name: 'Blue scarf', how: 'Get on any score board', earned: (s) => s.boards >= 1 },
  { id: 'cape-red', name: 'Red cape', how: 'Make the top 3 on any board', earned: (s) => s.podiums >= 1 },
  { id: 'scarf-gold', name: 'Gold scarf', how: 'Hold a farm record', earned: (s) => s.records >= 1 },
  { id: 'outfit-sunset', name: 'Sunset outfit', how: 'Make the top 3 on 5 boards', earned: (s) => s.podiums >= 5 },
  { id: 'outfit-rainbow', name: 'Rainbow outfit', how: 'Get on every level of one game', earned: (s) => s.everyLevel },
  { id: 'outfit-forest', name: 'Forest outfit', how: 'Get on the boards of 8 different games', earned: (s) => s.games >= 8 },
  { id: 'cape-green', name: 'Green cape', how: 'Hold 3 farm records at once', earned: (s) => s.records >= 3 },
  { id: 'outfit-night', name: 'Night outfit', how: 'Get on 20 boards', earned: (s) => s.boards >= 20 },
  { id: 'cape-gold', name: 'Gold cape', how: 'Hold a farm record on a hardest level', earned: (s) => s.hardRecords >= 1 },
]

const KEY = 'farm-adventure:unlocks'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
function readAll(): Record<string, string[]> {
  try {
    const v = JSON.parse(storage()?.getItem(KEY) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}
function writeAll(v: Record<string, string[]>) {
  try {
    storage()?.setItem(KEY, JSON.stringify(v))
  } catch {
    /* storage blocked: unlocks last this visit */
  }
}

/** A player's unlocked ids. */
export const unlockedBy = (name: string): string[] => [...FREE_UNLOCKS, ...(readAll()[name] ?? [])]
export const isUnlocked = (name: string, id: string) => unlockedBy(name).includes(id)

/** Where `name` stands across the given boards. `boardOf(spec, level)` reads a board (activities.boardFor). */
export function standingOf(name: string, games: ActivitySpec[], boardOf: (spec: ActivitySpec, level: string | null) => ScoreRow[]): Standing {
  const s: Standing = { boards: 0, games: 0, podiums: 0, records: 0, hardRecords: 0, everyLevel: false }
  for (const g of games) {
    const levels = g.difficulty?.levels.map((l) => l.id) ?? [null]
    let onAny = false, onAll = levels.length >= 2
    levels.forEach((lv, i) => {
      const rows = boardOf(g, lv)
      const at = rows.findIndex((r) => r.name === name)
      if (at < 0) { onAll = false; return }
      onAny = true
      s.boards++
      if (at < 3) s.podiums++
      if (at === 0) {
        s.records++
        if (lv !== null && i === levels.length - 1) s.hardRecords++
      }
    })
    if (onAny) s.games++
    if (onAll) s.everyLevel = true
  }
  return s
}

/** Unlocks anything newly earned by `name`; returns the new ones (first earned first). */
export function checkUnlocks(name: string, standing: Standing): Unlock[] {
  const all = readAll()
  const have = new Set(all[name] ?? [])
  const fresh = UNLOCKS.filter((u) => !have.has(u.id) && u.earned(standing))
  if (!fresh.length) return []
  all[name] = [...have, ...fresh.map((u) => u.id)]
  writeAll(all)
  return fresh.map(({ id, name: n, how }) => ({ id, name: n, how }))
}
