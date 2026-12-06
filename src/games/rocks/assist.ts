/**
 * Rock throwing help level (Easy, Normal, Pro), kept in the browser, and the
 * sign by the pond that changes it with E / Y.
 *   Easy    guide arc, tilt locked flat at 20°, always a perfect flick, steep throws still skip
 *   Normal  guide arc, you set the tilt, the release timing sets the spin
 *   Pro     no arc, tighter entry angle
 * Easy and Normal also bend a throw that would just miss a can onto it (canHelp, metres).
 */
import { create } from 'zustand'
import { registerInteractable } from '../interact'
import { shout, type Difficulty } from '../activities'
import { sfx } from '../../audio/sfx'
import type { RockPondLayout } from './layout'

export type RockAssist = 'easy' | 'normal' | 'pro'
export const ROCK_ASSIST: Record<RockAssist, { name: string; arc: boolean; lockTilt: boolean; autoSpin: boolean; window: number; canHelp: number; note: string }> = {
  easy: { name: 'Easy', arc: true, lockTilt: true, autoSpin: true, window: 45, canHelp: 1.0, note: 'flat and spinning every time' },
  normal: { name: 'Normal', arc: true, lockTilt: false, autoSpin: false, window: 32, canHelp: 0.5, note: 'you set the tilt and the flick' },
  pro: { name: 'Pro', arc: false, lockTilt: false, autoSpin: false, window: 25, canHelp: 0, note: 'no arc, keep it low' },
}
const ORDER: RockAssist[] = ['easy', 'normal', 'pro']

const KEY = 'farm-adventure:rocks:assist'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

function load(): RockAssist {
  try {
    const v = storage()?.getItem(KEY)
    return v === 'easy' || v === 'normal' || v === 'pro' ? v : 'normal'
  } catch {
    return 'normal'
  }
}

export const useRockAssist = create<{ level: RockAssist }>(() => ({ level: load() }))
export const rockAssist = () => ROCK_ASSIST[useRockAssist.getState().level]

export function setRockAssist(level: RockAssist) {
  try {
    storage()?.setItem(KEY, level)
  } catch {
    /* storage blocked: keep it for this visit */
  }
  useRockAssist.setState({ level })
}

/** The rock games' levels: bests and the skip board are kept per level, and X on the start card changes it. */
export const ROCK_DIFFICULTY: Difficulty = {
  label: 'Rock help',
  levels: ORDER.map((id) => ({ id, name: ROCK_ASSIST[id].name })),
  current: () => useRockAssist.getState().level,
  set: (id) => setRockAssist(id as RockAssist),
}

export function cycleRockAssist() {
  const cur = useRockAssist.getState().level
  const next = ORDER[(ORDER.indexOf(cur) + 1) % ORDER.length]
  setRockAssist(next)
  shout(`${ROCK_ASSIST[next].name}: ${ROCK_ASSIST[next].note}`)
  sfx.pickup()
}

export function registerRockAssistSign(l: RockPondLayout): () => void {
  return registerInteractable({
    id: 'rocks:assist',
    x: l.sign.x,
    z: l.sign.z,
    radius: 1.5,
    label: () => `rock help: ${rockAssist().name} (change)`,
    use: cycleRockAssist,
  })
}
