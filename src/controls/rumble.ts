/**
 * Controller rumble for game moments (a bite, a fish running, a catch).
 * Uses the Gamepad vibrationActuator where the browser has it; does nothing
 * otherwise, and only when the last input came from the pad.
 *   rumble(0.6, 0.3, 180)   // strong motor, weak motor (0..1), milliseconds
 */
import { lastInputWasPad } from './input'

/** Last few calls, for tests (headless browsers have no pads). */
export const rumbleLog: { strong: number; weak: number; ms: number }[] = []

export function rumble(strong: number, weak: number, ms: number) {
  rumbleLog.push({ strong, weak, ms })
  if (rumbleLog.length > 20) rumbleLog.shift()
  if (typeof navigator === 'undefined' || !lastInputWasPad()) return
  for (const p of navigator.getGamepads?.() ?? []) {
    const act = (p as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }) | null)?.vibrationActuator
    if (!p?.connected || !act?.playEffect) continue
    act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {})
    return
  }
}
