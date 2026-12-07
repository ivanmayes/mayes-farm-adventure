/**
 * What the three rock games share: one start ring on the bank with a card tab
 * per game (LB / RB switch), the rock help level on X, and the run's mission chip.
 */
import { setMission, addPoints, type ActivitySpec } from '../activities'
import { juice } from '../fx'
import { sfx } from '../../audio/sfx'
import { ROCK_DIFFICULTY } from './assist'
import type { RockPondLayout } from './layout'

export function rockSpec(l: RockPondLayout, tab: string, order: number): Pick<ActivitySpec, 'group' | 'place' | 'start' | 'leaveRadius' | 'difficulty'> {
  return {
    group: { id: 'rocks', name: 'Rock throwing', tab, order },
    place: 'rocks',
    start: { x: l.starts.cans.x, z: l.starts.cans.z, radius: 1.6 },
    leaveRadius: 30,
    difficulty: ROCK_DIFFICULTY,
  }
}

/** A small goal for the run, shown in the corner; done once gives a bonus. */
export interface Mission { text: string; total: number; bonus: number }

/** The missions of one game take turns, a new one each run. */
export function missionPicker(list: Mission[]) {
  let i = 0
  return () => list[i++ % list.length]
}

/** Keeps a run's mission chip up to date and pays the bonus once when it's done. */
export function missionTracker(m: Mission) {
  let done = 0
  let paid = false
  setMission({ text: m.text, done: 0, total: m.total })
  return {
    get done() { return done },
    /** Set progress (it never goes down). */
    progress(n: number) {
      if (n <= done || paid) return
      done = Math.min(m.total, n)
      setMission({ text: m.text, done, total: m.total })
      if (done >= m.total) {
        paid = true
        sfx.chime(1.5, true)
        juice.praise('Mission done!', 0.7, '#b8f28a')
        addPoints(m.bonus, `Mission +${m.bonus}`)
      }
    },
  }
}
