/**
 * The skip board by the pond: each player's best results, kept in the browser
 * so they're still there after a reload, one board per rock help level (Easy,
 * Normal, Pro) so a little one on Easy isn't up against a grown-up on Pro.
 * A player is the character they play as (its name from src/player/characters), for now.
 *
 *   recordBest('throw', 14)          // on the level you're on now; only replaces a worse value
 *   boardRows()                      // that level's board, best throw first
 *   boardRows('pro')                 // another level's
 */
import { characterById } from '../../player/characters'
import { useWorld } from '../../world/store'
import { useRockAssist, type RockAssist } from './assist'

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
// The sign shows the level you're on: redraw it when the level changes.
useRockAssist.subscribe((st, prev) => { if (st.level !== prev.level) boardVersion.n++ })

type Rows = Record<string, BoardRow>
interface Stored { v: 2; levels: Partial<Record<RockAssist, Rows>> }

/** The rock help level now: whose board a throw goes on. */
export const boardLevel = (): RockAssist => useRockAssist.getState().level

function read(): Stored {
  try {
    const raw = storage()?.getItem(BOARD_KEY)
    const s = raw ? JSON.parse(raw) : null
    if (s && s.v === 2 && s.levels && typeof s.levels === 'object') return s as Stored
    // One board from before the split: it goes on the level the pond is set to now.
    if (s && s.v === 1 && s.rows && typeof s.rows === 'object') return { v: 2, levels: { [boardLevel()]: s.rows } }
  } catch {
    /* missing, blocked or corrupt: start a fresh board */
  }
  return { v: 2, levels: {} }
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
export function recordBest(stat: BoardStat, value: number, name = playerName(), now = Date.now(), level: RockAssist = boardLevel()): boolean {
  if (!Number.isFinite(value) || value <= 0) return false
  const s = read()
  const rows = (s.levels[level] ??= {})
  const had = rows[name]
  const row = had?.best && had.at ? had : { name, best: {}, at: {} } // start over on a broken row
  const old = row.best[stat]
  if (typeof old === 'number' && old >= value) return false
  row.best[stat] = value
  row.at[stat] = now
  rows[name] = row
  write(s)
  boardVersion.n++
  return true
}

export const bestOf = (stat: BoardStat, name = playerName(), level: RockAssist = boardLevel()) => read().levels[level]?.[name]?.best?.[stat] ?? null

/** Every player on one level's board (default: the level you're on), best single throw first. */
export function boardRows(level: RockAssist = boardLevel()): BoardRow[] {
  const rows = Object.values(read().levels[level] ?? {}).filter((r) => r && typeof r.name === 'string' && r.best)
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
