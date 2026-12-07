import { create } from 'zustand'
import { useWorld } from '../../world/store'
import { ALWAYS_FOUND, GOALS, PLACES } from '../../world/places'

/**
 * HUD state: what's open, what's found, what's tracked.
 * Found places and goal progress are kept in localStorage so a family
 * session carries on where it stopped (except in ?test runs, which start clean).
 */

export type Tracked = { kind: 'goal' } | { kind: 'place'; id: string } | { kind: 'pin'; at: [number, number] } | null

export interface Toast {
  id: number
  title: string
  detail?: string
  tone: 'found' | 'goal' | 'info' | 'spotted'
}

interface HudState {
  /** Full-screen map. */
  mapOpen: boolean
  setMapOpen: (open: boolean) => void
  /** Builder layer: mode buttons, readouts, status (F3). */
  dev: boolean
  toggleDev: () => void
  /** Controls list (H). */
  help: boolean
  toggleHelp: () => void
  /** Has the player opened the controls once? Hides the first-run hint. */
  helpSeen: boolean

  found: string[]
  find: (id: string) => void
  unlockAll: () => void

  /** Index of the current step of the active goal; steps.length when done. */
  goalStep: number
  advanceGoal: () => void

  tracked: Tracked
  track: (t: Tracked) => void

  toasts: Toast[]
  toast: (t: Omit<Toast, 'id'>) => void
  dropToast: (id: number) => void

  /** "Entering ..." banner. */
  area: string
  setArea: (a: string) => void
}

const TEST = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test')
const KEY = 'farm-adventure.hud.v1'

interface Saved { found: string[]; goalStep: number; helpSeen: boolean; tracked: Tracked }
const load = (): Partial<Saved> => {
  if (TEST || typeof localStorage === 'undefined') return {}
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} }
}
const saved = load()

let nextToast = 1

export const useHud = create<HudState>((set, get) => ({
  mapOpen: false,
  setMapOpen: (mapOpen) => set({ mapOpen }),
  dev: TEST,
  toggleDev: () => set((s) => ({ dev: !s.dev })),
  help: false,
  toggleHelp: () => set((s) => ({ help: !s.help, helpSeen: true })),
  helpSeen: saved.helpSeen ?? false,

  found: saved.found ?? [...ALWAYS_FOUND],
  find: (id) => {
    if (get().found.includes(id)) return
    set((s) => ({ found: [...s.found, id] }))
  },
  unlockAll: () => set({ found: PLACES.map((p) => p.id) }),

  goalStep: saved.goalStep ?? 0,
  advanceGoal: () => set((s) => ({ goalStep: Math.min(s.goalStep + 1, GOALS[0].steps.length) })),

  tracked: saved.tracked === undefined ? { kind: 'goal' } : saved.tracked,
  track: (tracked) => set({ tracked }),

  toasts: [],
  toast: (t) => {
    const id = nextToast++
    set((s) => ({ toasts: [...s.toasts.slice(-2), { ...t, id }] }))
    if (!TEST) setTimeout(() => get().dropToast(id), 4200)
  },
  dropToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  area: '',
  setArea: (area) => set({ area }),
}))

if (!TEST && typeof localStorage !== 'undefined') {
  useHud.subscribe((s) => {
    const out: Saved = { found: s.found, goalStep: s.goalStep, helpSeen: s.helpSeen, tracked: s.tracked }
    try { localStorage.setItem(KEY, JSON.stringify(out)) } catch { /* private mode */ }
  })
}

export const hud = () => useHud.getState()

// The "H controls · Tab map" hint leaves on its own after a while.
if (!TEST && typeof window !== 'undefined') setTimeout(() => useHud.setState({ helpSeen: true }), 25_000)

/** Pause menu (Esc, pad Start): the world stops and the menu takes the controls. */
export type PausePage = 'main' | 'player' | 'controls' | 'settings'
export const usePause = create<{ open: boolean; page: PausePage }>(() => ({ open: false, page: 'main' }))

export function openPause(page: PausePage = 'main') {
  if (useHud.getState().mapOpen) toggleMap(false)
  if (document.pointerLockElement) document.exitPointerLock()
  usePause.setState({ open: true, page })
  // Tests keep the loop under their own control (advanceTime), so only pause it for real play.
  useWorld.setState({ uiBlocking: true, paused: !TEST })
}

export function closePause() {
  usePause.setState({ open: false, page: 'main' })
  useWorld.setState({ uiBlocking: false, paused: false })
}

/** Opens or closes the full map (Tab, pad Select, the minimap button). */
export function toggleMap(open = !useHud.getState().mapOpen) {
  if (open && document.pointerLockElement) document.exitPointerLock()
  useHud.getState().setMapOpen(open)
  if (open) useHud.setState({ helpSeen: true })
  useWorld.setState({ uiBlocking: open })
}

/**
 * Start screen: shown once when the game opens, over the live world. ?play skips it
 * (straight into the game, for testing and quick reloads); ?test skips it too (unless &title).
 */
const QUERY = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams()
// ?test&title shows it anyway, for its own test.
const SKIP_TITLE = QUERY.has('play') || (TEST && !QUERY.has('title'))
export const useTitle = create<{ open: boolean }>(() => ({ open: !SKIP_TITLE }))

export function closeTitle() {
  useTitle.setState({ open: false })
  useWorld.setState({ uiBlocking: false })
}
