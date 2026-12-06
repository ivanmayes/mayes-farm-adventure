/**
 * The fight once a fish is hooked: one dimension, distance along the line.
 *
 * The fish pulls in bursts that fade as it tires, and every few seconds a
 * fighter (not a boot) makes a run: it takes line even while you reel, and
 * reeling against it spikes the tension, so ease off until it turns. Reeling pulls it in and
 * raises the tension; letting go lets the fish take line but eases the
 * tension. Tension at or over 1 for the mode's snapTime snaps the line
 * (Normal 0.8 s, Pro 0.45 s; Helper caps tension under 1 and never snaps).
 *
 *   const f = newFight(species, 12.5, 'normal', 14, rng)
 *   stepFight(f, dt, reeling, rng)   // f.tension, f.distance, f.landed, f.snapped
 */
import { MODES, type Mode, type ModeId, type Rng, type Species } from './species'

export interface Fight {
  species: Species
  length: number
  mode: Mode
  /** Metres of line out, rod tip to fish. */
  distance: number
  tension: number
  /** 1 fresh, 0 worn out. */
  stamina: number
  /** How hard it pulls right now, 0..~1.2. */
  pull: number
  /** The fish's top pull, from species, size and mode. */
  strength: number
  burstLeft: number
  nextBurst: number
  /** Seconds left of the current run (0 when not running). */
  runLeft: number
  nextRun: number
  runs: number
  /** Seconds spent at or over full tension (cools down slowly below it). */
  over: number
  elapsed: number
  landed: boolean
  snapped: boolean
}

/** Species pulling at least this hard make runs (bluegill and boots don't). */
export const RUN_MIN_PULL = 0.4

/** Metres from the rod at which the fish is in hand. */
export const LAND_DISTANCE = 1.2

export function newFight(species: Species, length: number, mode: ModeId, distance: number, rng: Rng): Fight {
  const [a, b] = species.len
  const size = b > a ? (length - a) / (b - a) : 0.5
  const m = MODES[mode]
  return {
    species, length, mode: m, distance, tension: 0.3, stamina: 1, pull: 0,
    strength: species.pull * (0.8 + 0.4 * size) * m.pullScale,
    burstLeft: 0, nextBurst: 0.3 + rng() * 0.6, runLeft: 0, nextRun: 2.5 + rng() * 2, runs: 0, over: 0, elapsed: 0, landed: false, snapped: false,
  }
}

export function stepFight(f: Fight, dt: number, reeling: boolean, rng: Rng): Fight {
  if (f.landed || f.snapped) return f
  f.elapsed += dt
  // Bursts: a hard run every 0.6-1.8 s, further apart and weaker as it tires.
  if (f.burstLeft > 0) f.burstLeft -= dt
  else {
    f.nextBurst -= dt
    if (f.nextBurst <= 0) {
      f.burstLeft = 0.5 + rng() * 0.7
      f.nextBurst = (0.6 + rng() * 1.2) / (0.4 + 0.6 * f.stamina)
      f.pull = f.strength * (0.7 + 0.3 * f.stamina) * (0.85 + 0.3 * rng())
    }
  }
  // Runs: only fish that really fight, and not once they're worn out.
  if (f.runLeft > 0) f.runLeft = Math.max(0, f.runLeft - dt)
  else if (f.species.pull >= RUN_MIN_PULL && f.stamina > 0.2) {
    f.nextRun -= dt
    if (f.nextRun <= 0) {
      f.runLeft = 1.1 + rng() * 0.8
      f.nextRun = 3.5 + rng() * 3.5
      f.runs++
    }
  }
  const running = f.runLeft > 0
  const pull = running ? f.strength * (1 + 0.25 * f.stamina) : f.burstLeft > 0 ? f.pull : f.strength * 0.25 * f.stamina
  const target = reeling ? (running ? 0.5 : 0.35) + pull : pull * (running ? 0.55 : 0.4)
  f.tension += (target - f.tension) * Math.min(1, dt * 6)
  f.tension = Math.min(f.tension, f.mode.tensionCap)
  if (running) f.distance += pull * (reeling ? 0.8 : 2) * dt
  else if (reeling) f.distance -= Math.max(0.15, 1.9 - pull * 1.9) * dt
  else f.distance += pull * 1.6 * dt
  f.stamina = Math.max(0, f.stamina - (dt / f.species.stamina) * (reeling ? 1 : 0.5))
  if (f.tension >= 1) {
    f.over += dt
    if (f.over >= f.mode.snapTime) f.snapped = true
  } else f.over = Math.max(0, f.over - dt * 0.25)
  if (f.distance <= LAND_DISTANCE) f.landed = true
  return f
}
