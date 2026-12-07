/**
 * Controller rumble, where the browser and pad support it (Chrome, Edge, most
 * Xbox / PlayStation pads). Does nothing otherwise, in tests, or when the last
 * input came from the keyboard or mouse.
 *
 *   rumble(0.6, 0.3, 120)   // strong motor, weak motor (0..1), milliseconds
 */
import { TEST_MODE } from '../debug/testHooks'
import { lastInputWasPad } from './input'

interface Actuator { playEffect?: (type: string, p: { duration: number; strongMagnitude: number; weakMagnitude: number }) => Promise<unknown> }

export function rumble(strong: number, weak: number, ms: number) {
  if (TEST_MODE || typeof navigator === 'undefined' || !navigator.getGamepads || !lastInputWasPad()) return
  for (const pad of navigator.getGamepads()) {
    const a = (pad as (Gamepad & { vibrationActuator?: Actuator }) | null)?.vibrationActuator
    if (!pad?.connected || !a?.playEffect) continue
    a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {})
    return
  }
}
