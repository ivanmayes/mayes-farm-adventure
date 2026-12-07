/**
 * What the three tree swing games share: the one ring and card tab group, the
 * Easy / Pro difficulty, the controls lists and what the scene draws
 * (Swing.tsx reads `swingScene`).
 */
import type { ActivitySpec, GameControl } from '../activities'
import { ringOf } from '../../world/swings'
import { standUp, swingRider } from './rider'
import { SWING_DIFFICULTY } from './level'
import { juice } from '../fx'

/** What the scene shows besides the swing itself. */
export const swingScene = {
  /** Swing Jump: metre lines, medal flags and the best-jump flag. */
  lines: false,
  bestFlag: null as number | null,
  /** Shoe Kick: the bale's distance out along the launch line (null: no bale), and boots stuck on top. */
  bale: null as number | null,
  bootsOnTop: 0,
  /** Swing Jump: a peg where each jump this run came down, coloured by its medal. */
  pegs: [] as { x: number; y: number; z: number; dist: number; colour: string }[],
  /** Swing Jump: the best jump's flight path this run (x, y, z flat), drawn faintly. */
  bestTrail: null as number[] | null,
}

/** Shared by the three games: one ring, one card with a tab each, Easy / Pro on X. */
export function swingSpec(tab: string, order: number): Pick<ActivitySpec, 'group' | 'place' | 'start' | 'leaveRadius' | 'difficulty'> {
  const ring = ringOf()
  return {
    group: { id: 'swing', name: 'Tree swing', tab, order },
    place: 'swing',
    start: { x: ring.x, z: ring.z, radius: ring.radius },
    // Long jumps land ~10 m from the ring: don't cancel on those.
    leaveRadius: 25,
    difficulty: SWING_DIFFICULTY,
  }
}

export const PUMP: GameControl = { key: 'Space', pad: 'RT', label: 'pump (at the end of a swing)' }
export const LET_GO: GameControl = { key: 'Enter', pad: 'A', label: 'let go' }
export const FLIP: GameControl = { key: 'Space', pad: 'A', label: 'flip in the air' }
export const SLOW: GameControl = { key: 'C', pad: 'B', label: 'drag feet (slow down)' }

/** Every game's onEnd: off the swing and the props cleared. */
export function endSwing() {
  standUp()
  swingRider.onKick = swingRider.onGetOff = null
  swingScene.lines = false
  swingScene.bestFlag = null
  swingScene.bale = null
  swingScene.bootsOnTop = 0
  swingScene.pegs = []
  swingScene.bestTrail = null
  juice.clear()
}
