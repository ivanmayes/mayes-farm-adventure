/**
 * Family score boards: for each game and difficulty level, the top players by
 * name (the character they play as), one row each with their best, kept in the
 * browser so they last.
 *
 *   farm-adventure:scores:<id>@<level> = [{ name, value, at }, ...]   best first, at most BOARD_SIZE
 *
 * A best saved before boards had names shows as one "Old record" row until
 * somebody beats it. Pure (localStorage only): activities.ts files results,
 * the start card, results card and Records room read them.
 */
import type { Scoring } from './activities'

export interface ScoreRow {
  name: string
  value: number
  /** When it was set, ms since epoch. */
  at: number
}

/** Rows kept per board. */
export const BOARD_SIZE = 5
/** The name on a best saved before boards had names. */
export const OLD_RECORD = 'Old record'

export const SCORES_KEY = (id: string, level: string | null) => `farm-adventure:scores:${id}${level ? `@${level}` : ''}`
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

const better = (s: Scoring, a: number, b: number) => (s === 'time' ? a < b : a > b)
const sortRows = (s: Scoring, rows: ScoreRow[]) => rows.sort((a, b) => (s === 'time' ? a.value - b.value : b.value - a.value) || a.at - b.at)

function load(id: string, level: string | null): ScoreRow[] | null {
  try {
    const raw = storage()?.getItem(SCORES_KEY(id, level))
    if (!raw) return null
    const rows = JSON.parse(raw)
    if (!Array.isArray(rows)) return null
    return rows.filter((r) => r && typeof r.name === 'string' && Number.isFinite(r.value)).map((r) => ({ name: r.name, value: r.value, at: Number(r.at) || 0 }))
  } catch {
    return null // corrupt: start fresh
  }
}

function save(id: string, level: string | null, rows: ScoreRow[]) {
  try {
    storage()?.setItem(SCORES_KEY(id, level), JSON.stringify(rows))
  } catch {
    /* storage blocked or full: the board lasts this visit only */
  }
}

/** A board, best first. `legacyBest` (the old nameless best) fills an empty board as "Old record". */
export function readBoard(id: string, level: string | null, scoring: Scoring, legacyBest: number | null = null): ScoreRow[] {
  const rows = load(id, level)
  if (rows) return sortRows(scoring, rows).slice(0, BOARD_SIZE)
  return legacyBest === null ? [] : [{ name: OLD_RECORD, value: legacyBest, at: 0 }]
}

export interface Filed {
  /** 1-based place on the board after this run, or null when it didn't make the board. */
  rank: number | null
  /** Beat this player's own best (or their first time on the board). */
  personalBest: boolean
  /** Now first on the board, and it beat whoever was first before (or the board was empty). */
  record: boolean
  /** The player's best before this run. */
  previous: number | null
  rows: ScoreRow[]
}

/** Files a finished run on its board. Only a player's best stays, and only the top BOARD_SIZE. */
export function fileScore(id: string, level: string | null, scoring: Scoring, name: string, value: number, now = Date.now(), legacyBest: number | null = null): Filed {
  const rows = readBoard(id, level, scoring, legacyBest)
  const leader = rows[0] ?? null
  const mine = rows.find((r) => r.name === name)
  const previous = mine?.value ?? null
  const personalBest = !mine || better(scoring, value, mine.value)
  if (personalBest) {
    const next = rows.filter((r) => r.name !== name)
    next.push({ name, value, at: now })
    sortRows(scoring, next)
    rows.length = 0
    rows.push(...next.slice(0, BOARD_SIZE))
    save(id, level, rows)
  }
  const i = rows.findIndex((r) => r.name === name)
  const rank = i < 0 ? null : i + 1
  const record = rank === 1 && personalBest && (!leader || leader.name === name || better(scoring, value, leader.value))
  return { rank, personalBest, record, previous, rows }
}

/** Clears one board (tests, or a fresh start). */
export function clearScores(id: string, level: string | null) {
  try {
    storage()?.removeItem(SCORES_KEY(id, level))
  } catch {
    /* nothing to clear */
  }
}

export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`

const LAST_KEY = 'farm-adventure:records:last'
/** Remember the game just played (and its level), so the Records room opens on it. */
export function noteLastPlayed(id: string, level: string | null) {
  try {
    storage()?.setItem(LAST_KEY, JSON.stringify({ id, level }))
  } catch {
    /* private mode */
  }
}
export function lastPlayed(): { id: string; level: string | null } | null {
  try {
    const v = JSON.parse(storage()?.getItem(LAST_KEY) ?? 'null')
    return v && typeof v.id === 'string' ? v : null
  } catch {
    return null
  }
}
