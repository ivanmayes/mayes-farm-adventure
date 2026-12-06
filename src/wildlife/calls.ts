/**
 * Wildlife calls: a deer's snort when it spots you, a squirrel chattering from its
 * trunk, frogs and owls at night, coyotes yipping far off, elk bugling in fall.
 * Synthesized in sfx.ts; loudness falls off with distance. Each species calls at
 * most every few seconds, so a startled herd snorts once, not twenty times.
 */
import { sfx } from '../audio/sfx'
import type { Agent } from './brain'
import type { CallName, Species } from './species'
import type { Season } from '../world/time'

/** Calls on alert/flee are heard this far, metres. */
const EVENT_RANGE = 120
/** At most one call per species this often, seconds. */
const MIN_GAP = 4

const last = new Map<Species, number>()

function play(name: CallName, sp: Species, now: number, d: number, range: number) {
  if (d > range || now - (last.get(sp) ?? -Infinity) < MIN_GAP) return
  last.set(sp, now)
  sfx[name](Math.max(0.15, 1 - d / range))
}

const isNight = (hour: number) => hour < 6.5 || hour > 18

/** Called once a frame after the brains have run. */
export function playCalls(agents: readonly Agent[], px: number, pz: number, now: number, dt: number, hour: number, season: Season, rand: () => number) {
  for (const a of agents) {
    if (!a.present || a.hidden) continue
    const calls = a.sp.calls
    if (!calls) continue
    const d = Math.hypot(a.x - px, a.z - pz)
    const fleeCall = calls.flee ?? calls.alert
    if (a.event === 'alert' && calls.alert) play(calls.alert, a.sp, now, d, EVENT_RANGE)
    else if (a.event === 'flee' && fleeCall) play(fleeCall, a.sp, now, d, EVENT_RANGE)
    const idle = calls.idle
    if (!idle || a.meter > 0.3 || d > idle.range) continue
    if (idle.seasons && !idle.seasons.includes(season)) continue
    if (idle.night && !isNight(hour)) continue
    if (rand() < dt / idle.every) play(idle.name, a.sp, now, d, idle.range)
  }
}
