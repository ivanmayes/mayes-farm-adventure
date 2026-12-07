/**
 * One fishing line, from cast to catch: a small state machine with no three.js
 * or React, so tools/check-fishing.ts can play it headless.
 *
 *   idle -> flying (bobber in the air) -> floating (wait, fake nibbles)
 *        -> bite (the dunk: hook now!) -> fight (reel, watch the tension)
 *        -> landed (fish in hand a moment) -> idle
 *
 * Anything can end early with an outcome: missed the water, not a pond, the
 * fish got scared, stole the bait, snapped the line, reeled in, time's up.
 * The game around it (fishing.ts) turns events into sounds, splashes and HUD.
 */
import { MODES, lengthFor, rollCatch, type ModeId, type Rng, type Species } from './species'
import { LAND_DISTANCE, newFight, stepFight, type Fight } from './fight'

export type LineState = 'idle' | 'flying' | 'floating' | 'bite' | 'fight' | 'landed'
export type Outcome = 'missed' | 'notPond' | 'spooked' | 'stolen' | 'snapped' | 'reeledIn' | 'lost' | 'timeUp'

export const OUTCOME_TEXT: Record<Outcome, string> = {
  missed: 'Missed the water',
  notPond: 'Cast into a pond',
  spooked: 'It got scared',
  stolen: 'It stole the bait',
  snapped: 'The line snapped',
  reeledIn: 'Reeled in',
  lost: 'It got away',
  timeUp: "Time's up",
}

export type SessionEvent =
  | { type: 'plop' }
  | { type: 'nibble' }
  | { type: 'bite' }
  | { type: 'hooked' }
  | { type: 'run' }
  | { type: 'jump' }
  | { type: 'landed'; species: Species; length: number; mode: ModeId }
  | { type: 'end'; outcome: Outcome }

export interface SessionDeps {
  rng: Rng
  mode: () => ModeId
  hour: () => number
  /** Pond water depth at (x, z), 0 on land or outside a pond. */
  depthAt: (x: number, z: number) => number
  emit: (e: SessionEvent) => void
}

/** This frame's buttons: hook (Space / A or a fresh click / RT), reel (held click / RT), reel in early (Q / B). */
export interface SessionInput { hook: boolean; reel: boolean; reelIn: boolean }

/** Seconds a nibble lasts: striking inside it scares the fish (Normal and Pro). */
export const NIBBLE_TIME = 0.45
/** Species that jump out of the water when they run. */
export const JUMPERS = new Set(['bass'])
/** Seconds a jump lasts, out of the water and back. */
export const JUMP_TIME = 0.9

/** Seconds the catch is shown off: it leaps out of the water into your hands, then you hold it up. */
export const SHOW_TIME = 5
/** Seconds of the leap from the water to your hands. */
export const LEAP_TIME = 0.7
/** After this long, a button puts the fish away early. */
export const SKIP_AFTER = 1.5

export class LineSession {
  state: LineState = 'idle'
  /** Seconds in the current state. */
  t = 0
  /** Where the bobber is (floating and fighting), and the water level it floats on. */
  bobber = { x: 0, y: 0, z: 0 }
  /** Where the angler stands (set when the bobber lands). */
  rod = { x: 0, z: 0 }
  /** Seconds after landing on the water when the bite comes. */
  biteAt = 0
  nibbles: number[] = []
  /** Seconds since the last nibble began (Infinity: none yet). */
  sinceNibble = Infinity
  depth = 0
  species: Species | null = null
  length = 0
  fight: Fight | null = null
  /** The mode the fish was hooked on (its catch goes in that mode's journal). */
  mode: ModeId = 'normal'
  /** Metres the fish has swung sideways off the line (runs pull it left or right). */
  side = 0
  private sideAim = 0
  /** Direction from the rod out to where the bobber landed (unit, horizontal). */
  private dir = { x: 1, z: 0 }

  /** Seconds until the bite while the bobber floats (Infinity otherwise). */
  get untilBite() {
    return this.state === 'floating' ? this.biteAt - this.t : Infinity
  }

  /** Which way the line runs from the rod (radians, 0 = +z, like player facing). */
  get heading() {
    return Math.atan2(this.dir.x, this.dir.z)
  }

  private deps: SessionDeps
  constructor(deps: SessionDeps) {
    this.deps = deps
  }

  private go(s: LineState) {
    this.state = s
    this.t = 0
  }

  /** The bobber leaves the rod. */
  cast() {
    if (this.state !== 'idle') return false
    this.go('flying')
    return true
  }

  /** The bobber came down on water at (x, y, z), the angler at (rodX, rodZ). Not in a pond: reel back. */
  splashdown(x: number, y: number, z: number, rodX: number, rodZ: number) {
    if (this.state !== 'flying') return
    const depth = this.deps.depthAt(x, z)
    if (depth <= 0) return this.end('notPond')
    this.bobber = { x, y, z }
    this.rod = { x: rodX, z: rodZ }
    const d = Math.hypot(x - rodX, z - rodZ) || 1
    this.dir = { x: (x - rodX) / d, z: (z - rodZ) / d }
    this.depth = depth
    const m = MODES[this.deps.mode()]
    const r = this.deps.rng
    this.biteAt = m.wait[0] + r() * (m.wait[1] - m.wait[0])
    const n = Math.floor(r() * (m.nibbles + 1))
    const lo = 0.5, hi = this.biteAt - 0.6
    this.nibbles = hi > lo ? Array.from({ length: n }, () => lo + r() * (hi - lo)).sort((a, b) => a - b) : []
    this.sinceNibble = Infinity
    this.go('floating')
    this.deps.emit({ type: 'plop' })
  }

  /** The bobber hit the ground (or a tree, a wall). */
  missed() {
    if (this.state === 'flying') this.end('missed')
  }

  /** Ends the line, saying why (or quietly with no outcome). */
  end(outcome?: Outcome) {
    const was = this.state
    this.go('idle')
    this.fight = null
    this.species = null
    if (outcome && was !== 'idle') this.deps.emit({ type: 'end', outcome })
  }

  /** Bites now (test hook), optionally a given catch. */
  forceBite(catchOf?: { species: Species; length: number }, inSecs = 0) {
    if (this.state !== 'floating') return
    this.nibbles = []
    this.biteAt = this.t + inSecs
    this.forced = catchOf ?? null
  }
  private forced: { species: Species; length: number } | null = null

  get lineOut() {
    return this.state !== 'idle'
  }

  step(dt: number, inp: SessionInput) {
    this.t += dt
    const m = MODES[this.deps.mode()]
    switch (this.state) {
      case 'floating': {
        this.sinceNibble += dt
        if (inp.reelIn) return this.end('reeledIn')
        if (inp.hook && this.sinceNibble < NIBBLE_TIME && m.earlyScares) return this.end('spooked')
        if (this.nibbles.length && this.t >= this.nibbles[0]) {
          this.nibbles.shift()
          this.sinceNibble = 0
          this.deps.emit({ type: 'nibble' })
        }
        if (this.t >= this.biteAt) {
          this.species = this.forced?.species ?? rollCatch(this.depth, this.deps.hour(), this.deps.rng)
          this.length = this.forced?.length ?? lengthFor(this.species, this.deps.rng)
          this.forced = null
          this.go('bite')
          this.deps.emit({ type: 'bite' })
        }
        return
      }
      case 'bite': {
        if (inp.reelIn) return this.end('reeledIn')
        if (inp.hook || (m.autoHook > 0 && this.t >= m.autoHook)) {
          const dist = Math.hypot(this.bobber.x - this.rod.x, this.bobber.z - this.rod.z)
          this.mode = this.deps.mode()
          this.side = 0
          this.sideAim = 0
          this.fight = newFight(this.species!, this.length, this.mode, Math.max(dist, LAND_DISTANCE + 0.5), this.deps.rng)
          this.go('fight')
          this.deps.emit({ type: 'hooked' })
        } else if (this.t > m.hookWindow) this.end('stolen')
        return
      }
      case 'fight': {
        const f = this.fight!
        if (inp.reelIn) return this.end('lost')
        const before = f.distance, runs = f.runs, sideBefore = this.side
        stepFight(f, dt, inp.reel, this.deps.rng)
        if (f.snapped) return this.end('snapped')
        if (f.runs > runs) {
          // It turns and runs off to one side.
          this.sideAim = (this.deps.rng() < 0.5 ? -1 : 1) * Math.min(3, f.distance * 0.3)
          this.deps.emit({ type: 'run' })
          // Bass are jumpers: most runs end in a leap and a headshake.
          if (JUMPERS.has(f.species.id) && this.deps.rng() < 0.7) this.deps.emit({ type: 'jump' })
        }
        if (f.runLeft <= 0) this.sideAim = 0
        this.side += (this.sideAim * Math.min(1, f.distance / 6) - this.side) * Math.min(1, dt * 1.5)
        // Sideways is (-dir.z, dir.x).
        const at = (d: number, sd: number) => [this.rod.x + this.dir.x * d - this.dir.z * sd, this.rod.z + this.dir.z * d + this.dir.x * sd]
        let [x, z] = at(f.distance, this.side)
        if (this.deps.depthAt(x, z) <= 0.05 && this.side !== sideBefore) {
          // Not up onto the bank sideways.
          this.side = sideBefore
          this.sideAim = 0;
          [x, z] = at(f.distance, this.side)
        }
        const wet = this.deps.depthAt(x, z) > 0.05
        // The fish can't run up onto the far bank; reeled up onto this bank, it's landed.
        if (!wet && f.distance > before) {
          f.distance = before;
          [x, z] = at(before, this.side)
        } else if (!wet) f.landed = true
        this.bobber.x = x
        this.bobber.z = z
        if (f.landed) {
          this.go('landed')
          this.deps.emit({ type: 'landed', species: f.species, length: f.length, mode: this.mode })
        }
        return
      }
      case 'landed':
        if (this.t >= SHOW_TIME || (this.t >= SKIP_AFTER && (inp.hook || inp.reelIn))) this.end()
        return
    }
  }
}
