/**
 * The mole's movement: burrowing just under the grass, or scurrying on top.
 * No Rapier body: under the ground it follows the terrain 0.18 m down, and the
 * dig map (digMap.ts) says what stops it. Pure TypeScript, driven from Node too.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import type { DigMap } from './digMap'

export const MOLE = {
  /** Body centre below the surface while burrowing, metres. */
  depth: 0.18,
  burrow: 3.2,
  burrowFast: 5,
  scurry: 1.6,
  scurryFast: 2.4,
  /** Slow ground (roots, packed dirt) multiplies speed by this. */
  slow: 0.6,
  /** Radians per second the heading can turn. */
  turn: 7,
  /** A new ridge point every this many metres. */
  trailStep: 0.25,
  /** Ridge points kept (1.5 km at 0.25 m). */
  trailCap: 6000,
  hillCap: 120,
  bonkTime: 0.35,
}

export interface MoleInput {
  /** World-space wish direction on the ground, length 0..1. */
  wishX: number
  wishZ: number
  fast: boolean
  /** Pop up / dive back in this frame. */
  pop: boolean
}

export type MoleEvent =
  | { type: 'bonk'; why: string }
  | { type: 'pop' }
  | { type: 'dive' }
  | { type: 'noDive'; why: string }

export class MoleSim {
  x = 0
  z = 0
  y = 0
  /** Facing, radians: 0 = +z (south), like atan2(dx, dz). */
  heading = 0
  under = true
  /** Ground speed this step, m/s. */
  speed = 0
  /** Seconds above ground since the last pop. */
  upFor = 0
  /** Speed multiplier (the Dig Frenzy). */
  boost = 1
  bonkT = 0
  /** Things that happened this step (cleared by whoever reads them). */
  readonly events: MoleEvent[] = []

  // Ridge: a ring buffer of points; `run` changes at every pop so segments never join across one.
  readonly trailX = new Float32Array(MOLE.trailCap)
  readonly trailZ = new Float32Array(MOLE.trailCap)
  readonly trailRun = new Int32Array(MOLE.trailCap)
  /** Points ever written (index = n % cap). */
  trailCount = 0
  private run = 0
  readonly hills: { x: number; z: number }[] = []
  /** Molehills ever made (index = n % hillCap), for the renderer. */
  hillCount = 0

  readonly hm: Heightmap
  readonly dig: DigMap

  constructor(hm: Heightmap, dig: DigMap) {
    this.hm = hm
    this.dig = dig
  }

  ground(x = this.x, z = this.z) {
    return sampleHeight(this.hm, x, z)
  }

  place(x: number, z: number, under: boolean) {
    this.x = x
    this.z = z
    this.under = under
    this.upFor = 0
    this.speed = 0
    this.run++
    this.y = this.ground() - (under ? MOLE.depth : 0)
    if (under) this.addTrail()
  }

  addHill(x = this.x, z = this.z) {
    if (this.hills.length >= MOLE.hillCap) this.hills.shift()
    this.hills.push({ x, z })
    this.hillCount++
  }

  private addTrail() {
    const i = this.trailCount % MOLE.trailCap
    this.trailX[i] = this.x
    this.trailZ[i] = this.z
    this.trailRun[i] = this.run
    this.trailCount++
  }

  private lastTrail() {
    if (!this.trailCount) return null
    const i = (this.trailCount - 1) % MOLE.trailCap
    return this.trailRun[i] === this.run ? { x: this.trailX[i], z: this.trailZ[i] } : null
  }

  step(dt: number, inp: MoleInput) {
    if (inp.pop) this.togglePop()

    const mag = Math.min(1, Math.hypot(inp.wishX, inp.wishZ))
    this.bonkT = Math.max(0, this.bonkT - dt)
    this.speed = 0
    if (mag > 0.05 && this.bonkT <= 0) {
      // Turn toward the stick, at most MOLE.turn rad/s.
      const want = Math.atan2(inp.wishX, inp.wishZ)
      let d = want - this.heading
      d = Math.atan2(Math.sin(d), Math.cos(d))
      this.heading += Math.max(-MOLE.turn * dt, Math.min(MOLE.turn * dt, d))
      const dx = Math.sin(this.heading), dz = Math.cos(this.heading)
      const here = this.dig.at(this.x, this.z)
      let speed = this.under ? (inp.fast ? MOLE.burrowFast : MOLE.burrow) : inp.fast ? MOLE.scurryFast : MOLE.scurry
      if (this.under && here.level === 1) speed *= MOLE.slow
      speed *= mag * this.boost
      const nx = this.x + dx * speed * dt, nz = this.z + dz * speed * dt
      // Look a snout's length ahead.
      const ahead = this.dig.at(nx + dx * 0.25, nz + dz * 0.25)
      const blocked = this.under ? ahead.level >= 2 : ahead.level >= 3
      if (blocked) {
        this.bonkT = MOLE.bonkTime
        this.x -= dx * 0.12
        this.z -= dz * 0.12
        this.events.push({ type: 'bonk', why: ahead.why })
      } else {
        this.x = nx
        this.z = nz
        this.speed = speed
      }
    }
    // Keep inside the terrain tile.
    const { sizeX, sizeZ } = this.hm.meta
    this.x = Math.min(Math.max(this.x, -sizeX / 2 + 2), sizeX / 2 - 2)
    this.z = Math.min(Math.max(this.z, -sizeZ / 2 + 2), sizeZ / 2 - 2)
    this.y = this.ground() - (this.under ? MOLE.depth : 0)

    if (this.under) {
      const last = this.lastTrail()
      if (!last || Math.hypot(last.x - this.x, last.z - this.z) >= MOLE.trailStep) this.addTrail()
      this.upFor = 0
    } else {
      this.upFor += dt
    }
  }

  /** Space / A: pop out of the ground, or dive back in where the ground is diggable. */
  togglePop() {
    if (this.under) {
      this.under = false
      this.upFor = 0
      this.addHill()
      this.events.push({ type: 'pop' })
      return
    }
    const here = this.dig.at(this.x, this.z)
    if (here.level >= 2) {
      this.events.push({ type: 'noDive', why: here.why })
      return
    }
    this.dive()
  }

  dive() {
    this.under = true
    this.run++
    this.addHill()
    this.addTrail()
    this.events.push({ type: 'dive' })
  }
}
