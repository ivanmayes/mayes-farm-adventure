/**
 * Cross the Creek's ghost: your best crossing on each level, kept in the browser, played back
 * beside you as a see-through kid (CreekView.tsx) so you can race it. 15 samples a second of
 * the body's x, y, z and facing, on the run's own clock (crawdad seconds don't move it).
 */
import { create } from 'zustand'
import type { CreekLevel } from './balance'
import type { CrossState } from './cross'

export interface CreekGhost {
  /** The result it got (seconds, crawdads taken off): a new ghost has to beat it. */
  score: number
  every: number
  /** x, y, z, facing per sample. */
  path: number[]
}

export interface GhostRecorder { t: number; next: number; path: number[] }

export const GHOST_EVERY = 1 / 15
/** Long enough for a slow Shale Master run; past this it stops recording. */
const MAX_SAMPLES = 15 * 180

/** The ghost racing you now and the run's clock (CreekView reads both every frame). */
export const useCreekGhost = create<{ ghost: CreekGhost | null; t: number }>(() => ({ ghost: null, t: 0 }))

const KEY = (level: CreekLevel) => `farm-adventure:creek-ghost:${level}`
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

export function loadCreekGhost(level: CreekLevel): CreekGhost | null {
  try {
    const raw = storage()?.getItem(KEY(level))
    if (!raw) return null
    const g = JSON.parse(raw) as CreekGhost
    return Array.isArray(g.path) && g.path.length >= 8 && g.every > 0 && Number.isFinite(g.score) ? g : null
  } catch {
    return null
  }
}

export const newRecorder = (): GhostRecorder => ({ t: 0, next: 0, path: [] })

export function recordGhost(r: GhostRecorder, s: CrossState, dt: number) {
  r.t += dt
  if (r.t < r.next || r.path.length >= MAX_SAMPLES * 4) return
  r.next += GHOST_EVERY
  const b = s.body
  r.path.push(Math.round(b.x * 100) / 100, Math.round(b.y * 100) / 100, Math.round(b.z * 100) / 100, Math.round(b.facing * 100) / 100)
}

/** Keep this run as the ghost if it beat the one saved. Returns whether it did. */
export function saveCreekGhost(level: CreekLevel, score: number, r: GhostRecorder): boolean {
  const old = loadCreekGhost(level)
  if (old && old.score <= score) return false
  try {
    storage()?.setItem(KEY(level), JSON.stringify({ score, every: GHOST_EVERY, path: r.path } satisfies CreekGhost))
    return true
  } catch {
    return false
  }
}

/** Where the ghost is `t` seconds in (null once it has finished). */
export function ghostAt(g: CreekGhost, t: number): { x: number; y: number; z: number; facing: number } | null {
  const n = g.path.length / 4
  const f = t / g.every
  const i = Math.floor(f)
  if (i >= n - 1) return null
  const k = f - i
  const p = g.path, a = i * 4, b = a + 4
  let df = p[b + 3] - p[a + 3]
  if (df > Math.PI) df -= Math.PI * 2
  if (df < -Math.PI) df += Math.PI * 2
  return { x: p[a] + (p[b] - p[a]) * k, y: p[a + 1] + (p[b + 1] - p[a + 1]) * k, z: p[a + 2] + (p[b + 2] - p[a + 2]) * k, facing: p[a + 3] + df * k }
}
