/**
 * Ghosts: the best run on each course x ride x level, kept in the browser
 * (10 samples a second of x, z, and the time at each gate for splits).
 */
export interface Ghost {
  /** Its finishing time, seconds. */
  time: number
  /** Seconds between samples. */
  every: number
  /** x0, z0, x1, z1, ... */
  path: number[]
  /** Clock at each gate passed (the splits shown against it). */
  splits: number[]
}

const KEY = (id: string, level: string) => `farm-adventure:race-ghost:${id}@${level}`
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

export function loadGhost(id: string, level: string): Ghost | null {
  try {
    const raw = storage()?.getItem(KEY(id, level))
    if (!raw) return null
    const g = JSON.parse(raw) as Ghost
    return Array.isArray(g.path) && Array.isArray(g.splits) && g.every > 0 ? g : null
  } catch {
    return null
  }
}

export function saveGhost(id: string, level: string, g: Ghost) {
  try {
    storage()?.setItem(KEY(id, level), JSON.stringify(g))
  } catch {
    /* storage full or blocked: no ghost this time */
  }
}

/** Where the ghost is `t` seconds in (null once it has finished). */
export function ghostAt(g: Ghost, t: number): { x: number; z: number; heading: number } | null {
  const n = g.path.length / 2
  const f = t / g.every
  const i = Math.floor(f)
  if (i >= n - 1) return null
  const k = f - i
  const x0 = g.path[i * 2], z0 = g.path[i * 2 + 1], x1 = g.path[i * 2 + 2], z1 = g.path[i * 2 + 3]
  return { x: x0 + (x1 - x0) * k, z: z0 + (z1 - z0) * k, heading: Math.atan2(-(x1 - x0), -(z1 - z0)) }
}
