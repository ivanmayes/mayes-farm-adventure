/**
 * The trampoline's keys, for the HUD strip while bouncing and in every
 * trampoline game (src/ui/ActivityPanel.tsx). Kept in one place so the strip
 * matches src/controls/input.ts.
 */
import type { GameControl } from '../activities'

export const BOUNCE_CONTROLS: GameControl[] = [
  { key: 'Space', pad: 'A', label: 'just before landing: higher' },
  { key: 'Space', pad: 'A', label: 'going up: flip · hold to tuck' },
  { key: 'S + Space', pad: 'Stick back + A', label: 'back flip' },
  { key: 'A / D', pad: 'Stick', label: 'twist' },
  { key: 'Q', pad: 'B', label: 'seat drop' },
  { key: 'C', pad: 'X', label: 'stop, then walk off' },
]

/** Sky stars: the stick steers in the air instead of twisting. */
export const STEER_CONTROLS: GameControl[] = BOUNCE_CONTROLS.map((c) => (c.label === 'twist' ? { key: 'WASD', pad: 'Stick', label: 'steer in the air' } : c))
