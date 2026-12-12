/**
 * The mole's keys, for the HUD strip while you're the mole and on the Worm
 * Hunt card. Match src/controls/input.ts and tickMole() in mole.ts.
 */
import type { GameControl } from '../activities'

export const MOLE_CONTROLS: GameControl[] = [
  { key: 'WASD', pad: 'Stick', label: 'burrow' },
  { key: 'Shift', pad: 'RT', label: 'dig fast' },
  { key: 'Space', pad: 'A', label: 'pop up / dig back in' },
  { key: 'Q', pad: 'B', label: 'worm sense' },
  { key: 'C', pad: 'X', label: 'dig deep' },
  { key: 'E', pad: 'Y', label: 'be yourself again' },
  { key: 'B', pad: 'D-pad down', label: 'animals' },
]

export const DEEP_CONTROLS: GameControl[] = [
  { key: 'WASD', pad: 'Stick', label: 'dig: left, right, up, down' },
  { key: 'C / Space', pad: 'X / A', label: 'back up to the surface' },
  { key: 'E', pad: 'Y', label: 'be yourself again' },
]
