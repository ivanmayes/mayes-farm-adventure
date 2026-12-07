/**
 * Wildlife calls: a deer's snort when it spots you, a squirrel chattering from its
 * trunk, frogs and owls at night, coyotes yipping far off, elk bugling in fall.
 * Synthesized in sfx.ts; each call comes from where the animal is (left/right,
 * duller and quieter the farther off). Each species calls at
 * most every few seconds, so a startled herd snorts once, not twenty times.
 */
import { sfx, spatial } from '../audio/sfx'
import type { Agent } from './brain'
import type { CallName, Species } from './species'
import type { Season } from '../world/time'

/** Calls on alert/flee are heard this far, metres. */
const EVENT_RANGE = 120
/** At most one call per species this often, seconds. */
const MIN_GAP = 4

const last = new Map<Species, number>()
/** The listener: where they stand and which way is their right (unit x, z). */
const ear = { x: 0, z: 0, rx: 1, rz: 0 }

function play(name: CallName, a: Agent, now: number, d: number, range: number) {
  if (d > range || now - (last.get(a.sp) ?? -Infinity) < MIN_GAP) return
  last.set(a.sp, now)
  const pan = d > 0.5 ? (((a.x - ear.x) * ear.rx + (a.z - ear.z) * ear.rz) / d) * 0.85 : 0
  spatial(pan, d / range, () => sfx[name](Math.max(0.15, 1 - d / range)))
}

const isNight = (hour: number) => hour < 6.5 || hour > 18

/**
 * Called once a frame after the brains have run. (fx, fz) is the way the camera
 * looks, flat, so calls pan to the side they come from.
 */
export function playCalls(agents: readonly Agent[], px: number, pz: number, fx: number, fz: number, now: number, dt: number, hour: number, season: Season, rand: () => number) {
  const f = Math.hypot(fx, fz) || 1
  ear.x = px; ear.z = pz; ear.rx = -fz / f; ear.rz = fx / f
  for (const a of agents) {
    if (!a.present || a.hidden) continue
    const calls = a.sp.calls
    if (!calls) continue
    const d = Math.hypot(a.x - px, a.z - pz)
    const fleeCall = calls.flee ?? calls.alert
    if (a.event === 'alert' && calls.alert) play(calls.alert, a, now, d, EVENT_RANGE)
    else if (a.event === 'flee' && fleeCall) play(fleeCall, a, now, d, EVENT_RANGE)
    const idle = calls.idle
    if (!idle || a.meter > 0.3 || d > idle.range) continue
    if (idle.seasons && !idle.seasons.includes(season)) continue
    if (idle.night && !isNight(hour)) continue
    if (rand() < dt / idle.every) play(idle.name, a, now, d, idle.range)
  }
}
