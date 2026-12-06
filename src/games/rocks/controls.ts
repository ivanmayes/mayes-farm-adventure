/**
 * The rock throwing keys, for the HUD strip while you hold rocks and in every
 * rock game (src/ui/ActivityPanel.tsx). Matches src/controls/input.ts and aim.ts.
 */
import type { GameControl } from '../activities'

export const ROCK_CONTROLS: GameControl[] = [
  { key: 'Right mouse', pad: 'LT', label: 'aim (arc shows)' },
  { key: 'Hold left mouse', pad: 'Hold RT', label: 'throw: let go when full' },
  { key: 'Wheel', pad: 'LB / RB', label: 'tilt the stone' },
  { key: 'C', pad: 'X', label: 'crouch: lower throw' },
]

/** Big rocks don't tilt. */
export const HEAVE_CONTROLS: GameControl[] = ROCK_CONTROLS.filter((c) => c.label !== 'tilt the stone')
