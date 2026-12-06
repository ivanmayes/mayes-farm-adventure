/** Free swing: sit on the swing and swing. No clock, no score. E gets you off; letting go ends it when you land. */
import { cancelActivity, registerActivity } from '../activities'
import { onGameEvent } from '../events'
import { seatRider, swingRider } from './rider'
import { swingLevel } from './level'
import { endSwing, swingSpec, PUMP, LET_GO, FLIP, SLOW } from './shared'

export function registerFreeSwing(): () => void {
  let off: (() => void) | null = null
  return registerActivity({
    id: 'swing-free',
    name: 'Free swing',
    blurb: 'Swing as high as you like. No score, just fun.',
    goal: 'Pump to swing higher. Let go to fly off, or get off with E.',
    rules: [
      'Pump right at the end of each swing to go higher.',
      'Drag your feet to slow down.',
      'Let go and you fly! Land and the swing is free again.',
    ],
    ...swingSpec('Free swing', 0),
    controls: [PUMP, LET_GO, FLIP, SLOW, { key: 'E', pad: 'Y', label: 'get off' }],
    scoring: 'points',
    scoreless: true,
    countdown: 0,
    onStart: () => {
      seatRider('free', swingLevel())
      swingRider.onGetOff = () => cancelActivity()
      off = onGameEvent('swing:landed', () => cancelActivity())
    },
    onEnd: () => {
      off?.()
      off = null
      endSwing()
    },
  })
}
