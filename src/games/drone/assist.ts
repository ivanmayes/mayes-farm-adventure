/**
 * Easy or Pro for Haw's drone, kept in the browser, and the sign at the pad
 * that switches it with E / Y (X on a start card does too). Switching re-registers
 * the drone games with that level's rules (droneGames.ts); each keeps a best per level.
 */
import { create } from 'zustand'
import type { Assist } from './sim'
import { registerInteractable } from '../interact'
import { activeRun, shout, type Difficulty } from '../activities'
import { sfx } from '../../audio/sfx'
import { PAD } from './courses'

const KEY = 'farm-adventure:drone:assist'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)

export const ASSIST_NAMES: Record<Assist, string> = { easy: 'Easy', pro: 'Pro' }

export const useDroneAssist = create<{ level: Assist }>(() => ({ level: storage()?.getItem(KEY) === 'pro' ? 'pro' : 'easy' }))
export const droneAssist = () => useDroneAssist.getState().level

export function setDroneAssist(level: Assist) {
  storage()?.setItem(KEY, level)
  useDroneAssist.setState({ level })
}

/** The drone games' levels: bests are kept per level, and X on the start card changes it. */
export const DRONE_DIFFICULTY: Difficulty = {
  label: 'Drone',
  levels: [{ id: 'easy', name: ASSIST_NAMES.easy }, { id: 'pro', name: ASSIST_NAMES.pro }],
  current: () => droneAssist(),
  set: (id) => setDroneAssist(id as Assist),
}

export function cycleDroneAssist() {
  const next: Assist = droneAssist() === 'easy' ? 'pro' : 'easy'
  setDroneAssist(next)
  shout(next === 'easy' ? 'Easy: let go and it stops' : 'Pro: it drifts, bumps cost 2 s')
  sfx.pickup()
}

/** The sign stands north-east of the pad, clear of the start rings. */
export const ASSIST_SIGN = { x: PAD.x + 4.5, z: PAD.z - 4.5, radius: 1.4 }

export function registerDroneAssistSign(): () => void {
  return registerInteractable({
    id: 'drone:assist',
    x: ASSIST_SIGN.x,
    z: ASSIST_SIGN.z,
    radius: ASSIST_SIGN.radius,
    label: () => (activeRun() ? null : `drone: ${ASSIST_NAMES[droneAssist()]} (change)`),
    use: cycleDroneAssist,
  })
}
