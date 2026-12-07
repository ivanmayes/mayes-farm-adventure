/**
 * Driving moments, made to feel like something (the Horsey Hustle recipe:
 * every big moment fires sound + particles + camera kick + a word together,
 * scaled by how big it was):
 *
 *   landing     soft / hard tiers by how fast you came down: thud, dust ring, kick, rumble
 *   airtime     "Big air 1.2 s!" when you were off the ground over 0.6 s
 *   powerslide  sliding sideways throws an arc of dirt and clods; a long one gets called out
 *   water       a tall splash and drops on the screen when you hit water fast
 *   crash       hitting something hard (a bale, a tree, a shed): debris, a crunch, the sound ducks
 *   gears       a little nudge on each upshift under power
 *
 * One DriveFeel per drive; Vehicles.tsx calls update() every frame and reads
 * `shake` for its camera. Shared bits (praise words, rings, clods, FOV punch,
 * screen drops) come from the juice kit in src/games/fx.ts. While a mini game runs
 * (a race), the game owns the words and rings: this keeps to sound, dust and kicks.
 */
import * as THREE from 'three'
import { juice } from '../games/fx'
import { sfx } from '../audio/sfx'
import { rumble } from '../controls/input'
import { vehicleAudio } from './vehicleAudio'
import { fxBurst } from './bursts'
import type { Drivetrain } from './drivetrain'
import type { VehicleSim } from './sim'
import { activeRun } from '../games/activities'

/** Totals, for tests and the console. */
export const feelCount = { softLanding: 0, hardLanding: 0, air: 0, slide: 0, splash: 0, crash: 0 }

const SURFACE_DIRT: Record<string, string> = { gravel: '#9c9284', dirt: '#7a5a3a', grass: '#5d6b34', mud: '#4a3524', water: '#cfe3e8' }

export class DriveFeel {
  /** Camera shake, 0..~1.2, that the chase camera plays out. */
  shake = 0
  private air = 0
  private lastVy = 0
  private lastWater = 0
  private lastHoriz = 0
  private slideFor = 0
  /** Seconds since the slide last had grip under it: a hop or a wheel lifting doesn't end it. */
  private slideGap = 0
  private slideCooldown = 0
  private crashCooldown = 0
  private rumbleT = 0
  private readonly tmp = new THREE.Vector3()

  reset(v: VehicleSim) {
    const lv = v.body.linvel()
    this.lastVy = lv.y
    this.lastWater = v.waterDepth
    this.lastHoriz = Math.hypot(lv.x, lv.z)
    this.air = 0
    this.slideFor = 0
  }

  update(v: VehicleSim, dtn: Drivetrain, pedal: number, dt: number) {
    const lv = v.body.linvel()
    const sp = Math.abs(v.speed)
    const pos = v.pos
    this.slideCooldown = Math.max(0, this.slideCooldown - dt)
    this.crashCooldown = Math.max(0, this.crashCooldown - dt)

    // ---- Airtime and landings ----
    const grounded = v.wheelsInContact > 0
    const dvy = lv.y - this.lastVy
    if (!grounded) this.air += dt
    if (grounded) {
      if (dvy > 2.2) this.land(v, Math.min(1, (dvy - 2.2) / 6))
      if (this.air > 0.6 && !activeRun()) {
        const t = this.air
        feelCount.air++
        const word = t > 2 ? 'Huge air' : t > 1.2 ? 'Big air' : 'Air'
        juice.praise(`${word} ${t.toFixed(1)} s!`, Math.min(1, t / 2), t > 1.2 ? '#ffd23f' : '#fff6d8')
        if (t > 1.2) juice.sparkles(pos.x, pos.y + 1, pos.z, 10, '#ffd23f', 2.5)
      }
      this.air = 0
    }
    this.lastVy = lv.y

    // ---- Crashes: speed lost in a blink without landing (a bale, a tree, a shed wall) ----
    const horiz = Math.hypot(lv.x, lv.z)
    const lost = this.lastHoriz - horiz
    this.lastHoriz = horiz
    if (lost > 3.5 && this.crashCooldown === 0 && dvy < 2.2) this.crash(v, Math.min(1, (lost - 3.5) / 8))

    // ---- Water: hitting it fast throws up a splash ----
    if (this.lastWater < 0.05 && v.waterDepth >= 0.05 && sp > 2) this.splash(v, Math.min(1, sp / 12))
    this.lastWater = v.waterDepth

    // ---- Powerslides: sideways speed on loose ground ----
    const side = lv.x * v.forward.z - lv.z * v.forward.x
    const sliding = v.surface !== 'water' && Math.abs(side) > 3 && (sp > 4 || Math.hypot(lv.x, lv.z) > 5)
    if (sliding && grounded) {
      this.slideFor += dt
      this.slideGap = 0
      // An arc of dirt off the rear wheels, flung outward from the slide.
      const back = v.toWorld([0, 0, -1.2], this.tmp)
      const out = Math.sign(side)
      const col = SURFACE_DIRT[v.surface] ?? SURFACE_DIRT.dirt
      const rate = Math.min(1, (Math.abs(side) - 3) / 6)
      if (Math.random() < 0.6 + rate * 0.4) {
        fxBurst({ kind: 'arc', x: back.x, y: back.y, z: back.z, vx: -lv.x * 0.25 - v.forward.z * out * (2 + rate * 4), vz: -lv.z * 0.25 + v.forward.x * out * (2 + rate * 4), n: 3 + Math.round(rate * 5), surface: v.surface })
      }
      if (Math.random() < 0.15 + rate * 0.2) juice.clods(back.x, back.y + 0.3, back.z, 2 + Math.round(rate * 3), col, 2 + rate * 2)
      this.shake = Math.max(this.shake, 0.08 + rate * 0.12)
    } else if (this.slideFor > 0 && (this.slideGap += dt) > 0.35) {
      if (this.slideFor > 1.1 && this.slideCooldown === 0 && !activeRun()) {
        feelCount.slide++
        juice.praise(this.slideFor > 2.2 ? `Massive slide ${this.slideFor.toFixed(1)} s!` : `Powerslide ${this.slideFor.toFixed(1)} s!`, Math.min(1, this.slideFor / 2.5), '#ffe2b0')
        this.slideCooldown = 2
      }
      this.slideFor = 0
    }

    // ---- A gear change nudges you ----
    if (dtn.shifted > 0 && pedal > 0.5) { this.shake += 0.12; rumble(0.25, 0, 70) }

    // ---- Rough ground and wheelspin buzz the pad a little, all the time ----
    this.rumbleT -= dt
    if (this.rumbleT <= 0) {
      this.rumbleT = 0.1
      const rough = v.surface === 'gravel' ? 0.35 : v.surface === 'dirt' ? 0.25 : v.surface === 'mud' ? 0.4 : 0.15
      const weak = Math.min(0.5, rough * Math.min(1, sp / 12) + Math.min(0.4, Math.max(0, v.wheelSlip - 1) / 10) + (dtn.rpm / dtn.voice.redline) * 0.06)
      const strong = v.deepFor > 0 && !v.flooded ? 0.35 : 0
      if (weak > 0.04 || strong) rumble(strong, weak, 120)
    }
  }

  private land(v: VehicleSim, k: number) {
    const p = v.pos
    const gy = p.y - 0.4
    const hard = k > 0.35
    if (hard) feelCount.hardLanding++
    else feelCount.softLanding++
    vehicleAudio.thump(k)
    this.shake = Math.min(1.2, this.shake + (hard ? 0.7 + k * 0.5 : 0.3 + k * 0.6))
    rumble(0.4 + 0.6 * k, 0.3 + 0.5 * k, 140 + 160 * k)
    // A ring of dust pushed out from under the wheels: 12 puffs soft, 18 hard.
    fxBurst({ kind: 'ring', x: p.x, y: gy, z: p.z, vx: 0, vz: 0, n: hard ? 18 : 12, surface: v.surface, size: v.spec.mass > 1500 ? 1.4 : 1 })
    if (activeRun()) return // the game does its own landing (race/feel.ts)
    juice.ring(p.x, gy + 0.1, p.z, hard ? 3.2 : 1.8, '#f3e3c0')
    if (hard) {
      juice.punchFov(3 + 2 * k)
      juice.clods(p.x, gy + 0.3, p.z, 8, SURFACE_DIRT[v.surface] ?? SURFACE_DIRT.dirt, 2.5)
    }
  }

  private crash(v: VehicleSim, k: number) {
    feelCount.crash++
    this.crashCooldown = 0.6
    const f = v.toWorld([0, 0.6, v.speed >= 0 ? 2 : -2], this.tmp)
    vehicleAudio.crash(k)
    sfx.thunk(0.5 + 0.5 * k)
    this.shake = Math.min(1.3, this.shake + 0.5 + k * 0.8)
    rumble(0.7 + 0.3 * k, 0.6, 200 + 250 * k)
    // Debris: dirt, bark, straw, a few sparks off metal.
    juice.clods(f.x, f.y, f.z, 6 + Math.round(k * 10), '#7a5a3a', 2.2 + k * 2)
    juice.clods(f.x, f.y + 0.2, f.z, 4 + Math.round(k * 6), '#d9c27a', 2 + k * 2)
    if (k > 0.3) juice.sparkles(f.x, f.y, f.z, 6, '#ffe6a0', 3)
    juice.punchFov(2 + 4 * k)
    if (k > 0.5 && !activeRun()) { juice.flash(0.25 + 0.3 * k, '#fff0d0'); juice.praise(k > 0.8 ? 'CRUNCH!' : 'Bonk!', 0.4 + 0.5 * k, '#ffd0b0') }
  }

  private splash(v: VehicleSim, k: number) {
    feelCount.splash++
    const p = v.pos
    sfx.splash(k)
    this.shake = Math.min(1.2, this.shake + 0.3 + 0.4 * k)
    rumble(0.5, 0.4, 220)
    fxBurst({ kind: 'column', x: p.x, y: p.y - 0.3, z: p.z, vx: v.body.linvel().x * 0.3, vz: v.body.linvel().z * 0.3, n: Math.round(30 + 60 * k), surface: 'water', size: 1 + k })
    juice.ring(p.x, p.y - 0.4, p.z, 2 + 2.5 * k, '#e8f4ff')
    if (k > 0.45) {
      juice.droplets(0.5 + 0.5 * k)
      juice.punchFov(2 + 3 * k)
      if (k > 0.7 && !activeRun()) juice.praise('SPLASH!', 0.6 + 0.4 * k, '#d8f0ff')
    }
  }
}
