/**
 * Who's bouncing: the trampoline assist level (Little bouncer, Normal, Pro), kept
 * in the browser, and the sign beside the trampoline that changes it with E / Y.
 */
import { create } from 'zustand'
import { ASSIST, ASSIST_ORDER, type AssistLevel } from './tricks'
import { registerInteractable } from '../interact'
import { shout, type Difficulty } from '../activities'
import { TRAMPOLINES } from '../../world/trampolines'
import { sfx } from '../../audio/sfx'

const KEY = 'farm-adventure:trampoline:assist'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

function load(): AssistLevel {
  const v = storage()?.getItem(KEY)
  return v === 'little' || v === 'normal' || v === 'pro' ? v : 'normal'
}

export const useAssist = create<{ level: AssistLevel }>(() => ({ level: load() }))
export const assistLevel = () => useAssist.getState().level

export function setAssistLevel(level: AssistLevel) {
  storage()?.setItem(KEY, level)
  useAssist.setState({ level })
}

/** Every trampoline game's levels: bests are kept per level, and X on the start card changes it. */
export const BOUNCE_DIFFICULTY: Difficulty = {
  label: "Who's bouncing",
  levels: ASSIST_ORDER.map((id) => ({ id, name: ASSIST[id].name })),
  current: () => assistLevel(),
  set: (id) => setAssistLevel(id as AssistLevel),
}

export function cycleAssistLevel() {
  const next = ASSIST_ORDER[(ASSIST_ORDER.indexOf(assistLevel()) + 1) % ASSIST_ORDER.length]
  setAssistLevel(next)
  shout(`${ASSIST[next].name}${next === 'little' ? ': every flip lands' : next === 'pro' ? ': tight landings' : ''}`)
  sfx.pickup()
}

/** Where the sign stands, from the trampoline's centre (west of the mat). */
export const ASSIST_SIGN = { dx: -3.6, dz: 1.2 }

/** The sign on the house side of the mat. */
export function registerAssistSign(): () => void {
  const t = TRAMPOLINES[0]
  return registerInteractable({
    id: 'trampoline:assist',
    x: t.x + ASSIST_SIGN.dx,
    z: t.z + ASSIST_SIGN.dz,
    radius: 1.4,
    label: () => `who's bouncing: ${ASSIST[assistLevel()].name} (change)`,
    use: cycleAssistLevel,
  })
}
