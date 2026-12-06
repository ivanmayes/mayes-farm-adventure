/**
 * The range's helper level (Little, Big kid, Grown-up), kept in the browser,
 * and the sign at the firing line that changes it with E / Y.
 */
import { create } from 'zustand'
import { HELPERS, HELPER_ORDER, RANGE, LAYOUT, type HelperLevel } from './rules'
import { registerInteractable } from '../interact'
import { activeRun, shout, type Difficulty } from '../activities'
import { sfx } from '../../audio/sfx'

const KEY = 'farm-adventure:range:helper'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

function load(): HelperLevel {
  const v = storage()?.getItem(KEY)
  return v === 'little' || v === 'big' || v === 'grown' ? v : 'big'
}

export const useHelper = create<{ level: HelperLevel }>(() => ({ level: load() }))
export const helperLevel = () => useHelper.getState().level

export function setHelperLevel(level: HelperLevel) {
  storage()?.setItem(KEY, level)
  useHelper.setState({ level })
}

const SAYS: Record<HelperLevel, string> = {
  little: 'the whole aim line, near misses count, no wind',
  big: 'half the aim line, a little wind',
  grown: 'a few aim dots, gusty wind',
}

/** The range's levels: bests are kept per level, and X on the start card changes it. */
export const RANGE_DIFFICULTY: Difficulty = {
  label: 'Helper',
  levels: HELPER_ORDER.map((id) => ({ id, name: HELPERS[id].name })),
  current: () => helperLevel(),
  set: (id) => setHelperLevel(id as HelperLevel),
}

export function cycleHelperLevel() {
  const next = HELPER_ORDER[(HELPER_ORDER.indexOf(helperLevel()) + 1) % HELPER_ORDER.length]
  setHelperLevel(next)
  shout(`${HELPERS[next].name}: ${SAYS[next]}`)
  sfx.pickup()
}

/** The sign beside the firing line; hidden while a game runs. */
export function registerHelperSign(): () => void {
  return registerInteractable({
    id: 'range:helper',
    x: RANGE.x + LAYOUT.sign.dx,
    z: RANGE.z + LAYOUT.sign.dz,
    radius: 1.3,
    label: () => (activeRun() ? null : `helper: ${HELPERS[helperLevel()].name} (change)`),
    use: cycleHelperLevel,
  })
}
