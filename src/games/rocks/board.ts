/**
 * The skip board by the pond: each player's best results, kept in the browser
 * so they're still there after a reload. A player is the character they play as
 * (its name from src/player/characters), for now.
 *
 *   recordBest('throw', 14)   // only replaces a worse value
 *   boardRows()               // best throw first
 */
import { characterById } from '../../player/characters'
import { useWorld } from '../../world/store'

export type BoardStat = 'throw' | 'skipIt' | 'cans' | 'splash'
export const BOARD_STATS: BoardStat[] = ['throw', 'skipIt', 'cans', 'splash']

export interface BoardRow {
  name: string
  /** Best per stat (higher is better), and when it was set (ms since epoch). */
  best: Partial<Record<BoardStat, number>>
  at: Partial<Record<BoardStat, number>>
}

export const BOARD_KEY = 'farm-adventure:board:rocks'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

/** Bumped on every change so the sign knows to redraw. */
export const boardVersion = { n: 0 }

interface Stored { v: 1; rows: Record<string, BoardRow> }

function read(): Stored {
  try {
    const raw = storage()?.getItem(BOARD_KEY)
    const s = raw ? (JSON.parse(raw) as Stored) : null
    if (s && s.v === 1 && s.rows && typeof s.rows === 'object') return s
  } catch {
    /* missing, blocked or corrupt: start a fresh board */
  }
  return { v: 1, rows: {} }
}

function write(s: Stored) {
  try {
    storage()?.setItem(BOARD_KEY, JSON.stringify(s))
  } catch {
    /* storage blocked or full: the board lasts this visit only */
  }
}

/** Who's playing: the current character's name. */
export const playerName = () => characterById(useWorld.getState().character).name

/** Saves `value` as `name`'s best for `stat` if it beats the old one. Returns true when it's a new best. */
export function recordBest(stat: BoardStat, value: number, name = playerName(), now = Date.now()): boolean {
  if (!Number.isFinite(value) || value <= 0) return false
  const s = read()
  const had = s.rows[name]
  const row = had?.best && had.at ? had : { name, best: {}, at: {} } // start over on a broken row
  const old = row.best[stat]
  if (typeof old === 'number' && old >= value) return false
  row.best[stat] = value
  row.at[stat] = now
  s.rows[name] = row
  write(s)
  boardVersion.n++
  return true
}

export const bestOf = (stat: BoardStat, name = playerName()) => read().rows[name]?.best?.[stat] ?? null

/** Every player on the board, best single throw first. */
export function boardRows(): BoardRow[] {
  const rows = Object.values(read().rows).filter((r) => r && typeof r.name === 'string' && r.best)
  const k = (r: BoardRow) => r.best.throw ?? 0
  return rows.sort((a, b) => k(b) - k(a) || (b.best.skipIt ?? 0) - (a.best.skipIt ?? 0))
}

export function clearBoard() {
  try {
    storage()?.removeItem(BOARD_KEY)
  } catch {
    /* nothing to clear */
  }
  boardVersion.n++
}
