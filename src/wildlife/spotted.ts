/**
 * The kids' animal collection: the first time you see each species a
 * "Spotted: Red-tailed hawk!" toast pops with a chime, and the map lists who
 * you have seen (7 of 18). Kept in localStorage; not saved in ?test runs.
 */
import { create } from 'zustand'

const KEY = 'farm-adventure:wildlife-seen'
const TEST = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test')

const load = (): string[] => {
  if (TEST || typeof localStorage === 'undefined') return []
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] }
}

interface SpottedState {
  /** Species ids seen so far, in the order they were spotted. */
  seen: string[]
  /** Every species that lives here (id and name), set by the wildlife system. */
  all: { id: string; name: string }[]
  setAll: (all: { id: string; name: string }[]) => void
  /** Marks a species seen; false if it already was. */
  spot: (id: string) => boolean
}

export const useSpotted = create<SpottedState>((set, get) => ({
  seen: load(),
  all: [],
  setAll: (all) => set({ all }),
  spot: (id) => {
    if (get().seen.includes(id)) return false
    const seen = [...get().seen, id]
    set({ seen })
    if (!TEST) try { localStorage.setItem(KEY, JSON.stringify(seen)) } catch { /* private mode: keep it for this visit */ }
    return true
  },
}))
