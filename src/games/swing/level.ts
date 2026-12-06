/**
 * Who's swinging: Easy or Pro, kept in the browser. Changed with X on the swing's
 * start card (the card's option row). Easy is the first-time default: the youngest
 * is the likeliest first swinger.
 */
import { create } from 'zustand'
import type { SwingLevel } from './pendulum'

const KEY = 'farm-adventure:swing:level'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
const load = (): SwingLevel => (storage()?.getItem(KEY) === 'pro' ? 'pro' : 'easy')

export const useSwingLevel = create<{ level: SwingLevel }>(() => ({ level: load() }))
export const swingLevel = () => useSwingLevel.getState().level
export const SWING_LEVEL_NAME: Record<SwingLevel, string> = { easy: 'Easy', pro: 'Pro' }

export function setSwingLevel(level: SwingLevel) {
  storage()?.setItem(KEY, level)
  useSwingLevel.setState({ level })
}
export const toggleSwingLevel = () => setSwingLevel(swingLevel() === 'easy' ? 'pro' : 'easy')
