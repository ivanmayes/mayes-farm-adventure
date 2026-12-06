/**
 * Your best run on each drone course, kept per level in the browser: the ring
 * split times (so passing a ring tells you if you're ahead, "-1.2"), and the
 * path, flown again by a see-through ghost drone you can race. Plus the medal
 * times for each course.
 *
 *   farm-adventure:drone-ghost:<game id>@<level> = { time, splits: [s...], path: [x, y, z, yaw, ...] }
 */
import type { Assist } from './sim'

/** Ghost samples per second. */
export const GHOST_HZ = 10

export interface BestRun {
  time: number
  /** Seconds at each ring. */
  splits: number[]
  /** x, y, z, yaw at GHOST_HZ from Go. */
  path: number[]
}

const key = (id: string, level: string) => `farm-adventure:drone-ghost:${id}@${level}`
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

export function loadBestRun(id: string, level: string): BestRun | null {
  try {
    const raw = storage()?.getItem(key(id, level))
    if (!raw) return null
    const r = JSON.parse(raw) as BestRun
    return typeof r.time === 'number' && Array.isArray(r.splits) && Array.isArray(r.path) ? r : null
  } catch {
    return null
  }
}

/** Saves the run if it beats the saved one (or there is none). Returns true if saved. */
export function saveIfBest(id: string, level: string, run: BestRun): boolean {
  const old = loadBestRun(id, level)
  if (old && old.time <= run.time) return false
  // Round to centimetres so a 2-minute run stays a few tens of kB.
  const path = run.path.map((v) => Math.round(v * 100) / 100)
  storage()?.setItem(key(id, level), JSON.stringify({ time: run.time, splits: run.splits.map((s) => Math.round(s * 100) / 100), path }))
  return true
}

/** "-1.2" (ahead of your best) or "+0.8" (behind), for a ring callout. */
export function splitText(now: number, best: number | undefined): string {
  if (best === undefined) return ''
  const d = now - best
  return `${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(1)}`
}

/** Where the ghost is at `t` seconds: [x, y, z, yaw], or null past its end. */
export function ghostAt(path: number[], t: number, out: number[]): number[] | null {
  const n = path.length / 4
  if (n < 2) return null
  const f = t * GHOST_HZ
  const i = Math.floor(f)
  if (i >= n - 1) return null
  const k = f - i, a = i * 4, b = a + 4
  out[0] = path[a] + (path[b] - path[a]) * k
  out[1] = path[a + 1] + (path[b + 1] - path[a + 1]) * k
  out[2] = path[a + 2] + (path[b + 2] - path[a + 2]) * k
  let dy = path[b + 3] - path[a + 3]
  dy = Math.atan2(Math.sin(dy), Math.cos(dy))
  out[3] = path[a + 3] + dy * k
  return out
}

/**
 * Medal times (seconds) per course and level: gold is a tidy run near the test
 * autopilot's line, silver a good run, bronze finishing without much trouble.
 * Pro times include the 2 s bump penalties.
 */
export const MEDALS: Record<string, Record<Assist, { gold: number; silver: number; bronze: number }>> = {
  'drone-hay': { easy: { gold: 50, silver: 60, bronze: 80 }, pro: { gold: 58, silver: 85, bronze: 130 } },
  'drone-creek': { easy: { gold: 92, silver: 105, bronze: 130 }, pro: { gold: 95, silver: 150, bronze: 240 } },
  'drone-bluff': { easy: { gold: 118, silver: 132, bronze: 160 }, pro: { gold: 200, silver: 270, bronze: 400 } },
}

export function medalFor(id: string, level: Assist, time: number): 'gold' | 'silver' | 'bronze' | null {
  const m = MEDALS[id]?.[level]
  if (!m) return null
  return time <= m.gold ? 'gold' : time <= m.silver ? 'silver' : time <= m.bronze ? 'bronze' : null
}
