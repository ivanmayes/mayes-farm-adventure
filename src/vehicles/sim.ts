/**
 * Vehicle physics: a Rapier dynamic rigid body (the chassis) driven by Rapier's
 * ray-cast vehicle controller (suspension, tyre grip, engine and brakes per wheel).
 * On top of that, what makes farm driving interesting:
 *  - grip depends on the ground: gravel roads grip best, wet banks next to creeks
 *    and ponds are mud, and steep ground loses grip fast so bluffs stay barriers;
 *  - 2WD / 4WD and the tractor's low range change what you can get up and out of;
 *  - water slows you down and floods the engine past the vehicle's wading depth;
 *  - getting stuck (wheels spinning, high-centred, too steep, flooded) and flipping
 *    over are detected and explained, and "recover" gets you going again.
 * No React or rendering here, so tools/check-vehicles.ts can drive it in Node.
 */
import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../terrain/heightmap'
import { waterLevelAt } from '../world/water'
import { layout } from '../world/layout'
import { GROUP_DRONE, GROUP_VEHICLE, GROUP_WORLD, GROUP_PLAYER, groups } from '../physics/colliders'
import type { VehicleSpec } from './specs'

type Rapier = typeof RAPIER

export interface DriveControls {
  /** 0..1 */
  throttle: number
  /** 0..1: brakes while moving forward, reverses once stopped. */
  brake: number
  /** -1 (left) .. 1 (right) */
  steer: number
  handbrake: boolean
}

export const NO_CONTROLS: DriveControls = { throttle: 0, brake: 0, steer: 0, handbrake: false }

export type Surface = 'gravel' | 'dirt' | 'grass' | 'mud' | 'water'
export type StuckReason = '' | 'spinning' | 'high-centered' | 'too-steep' | 'mud' | 'deep-water' | 'flooded' | 'flipped'

/**
 * Seconds a vehicle can push through water deeper than its wading depth before the engine
 * drowns (fording a creek takes a few). Water over twice the wading depth drowns it in 1 s.
 */
export const FLOOD_GRACE = 8

/** Grip multiplier for each surface (on top of the tyre's own grip). */
const SURFACE_GRIP: Record<Surface, number> = { gravel: 1.1, dirt: 1.0, grass: 0.9, mud: 0.5, water: 0.4 }

/**
 * Grip falls off on steep ground, so a 4WD can claw up about 30° but never a bluff
 * face (37°+): full grip to 22°, down to 0.15 by 34°.
 */
export function slopeGrip(deg: number) {
  return THREE.MathUtils.clamp(1 - ((deg - 22) / 12) * 0.85, 0.15, 1)
}

/** Distance from a point to a polyline. */
function distToPath(x: number, z: number, pts: [number, number][]) {
  let best = Infinity
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1]
    const vx = bx - ax, vz = bz - az
    const t = THREE.MathUtils.clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1), 0, 1)
    best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t))
  }
  return best
}

/** What the ground is at (x, z), for tyre grip. */
export function surfaceAt(x: number, z: number, groundY: number): Surface {
  const level = waterLevelAt(x, z)
  if (level > groundY + 0.05) return 'water'
  for (const p of layout.paths) {
    if (distToPath(x, z, p.points) < p.width / 2 + 0.3) return p.kind === 'dirt' ? 'dirt' : 'gravel'
  }
  // Wet banks: water within a few metres and not far below.
  for (const [ox, oz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) {
    const l = waterLevelAt(x + ox, z + oz)
    if (l > -Infinity && groundY - l < 0.8) return 'mud'
  }
  return 'grass'
}

/** A safe place to put the vehicle back to: on its wheels, on dry and gentle ground. */
interface Crumb { x: number; z: number; heading: number; t: number }

const UP = new THREE.Vector3(0, 1, 0)
const FWD = new THREE.Vector3(0, 0, 1)
const tmpV = new THREE.Vector3()
const tmpLeanQ = new THREE.Quaternion()
/** Which way the skid steer's sides push for a steer to the right (checked in tools/check-vehicles.ts). */
const SKID_SIGN = 1
/** Vehicle bodies hit the ground, the player, each other and the drone. */
export const VEHICLE_GROUPS = groups(GROUP_VEHICLE, GROUP_WORLD | GROUP_PLAYER | GROUP_VEHICLE | GROUP_DRONE)
/** Ground steeper than this under a wheel counts as bluff rock (CLAUDE.md: bluffs are barriers). */
const BLUFF_DEG = 36

export class VehicleSim {
  readonly spec: VehicleSpec
  readonly body: RAPIER.RigidBody
  readonly controller: RAPIER.DynamicRayCastVehicleController
  readonly colliders: RAPIER.Collider[] = []

  /** Signed forward speed, m/s. */
  speed = 0
  steer = 0
  fourWD = false
  lowRange = false
  flooded = false
  /** Seconds spent in water deeper than the wading depth (the engine drowns at FLOOD_GRACE). */
  deepFor = 0
  /** Seconds the vehicle has been upside down / on its side. */
  flippedFor = 0
  /** Seconds the driver has been pressing on without getting anywhere. */
  stuckFor = 0
  stuck: StuckReason = ''
  /** Ground under the vehicle and its slope, for the HUD and tests. */
  surface: Surface = 'grass'
  slope = 0
  waterDepth = 0
  wheelsInContact = 0
  /** Mean wheel surface speed minus ground speed: high means spinning. */
  wheelSlip = 0
  time = 0
  /** Something got in or out: when it was last driven. */
  occupied = false

  readonly pos = new THREE.Vector3()
  readonly quat = new THREE.Quaternion()
  readonly up = new THREE.Vector3()
  readonly forward = new THREE.Vector3()

  private readonly hm: Heightmap
  private readonly world: RAPIER.World
  private readonly R: Rapier
  private crumbs: Crumb[] = []
  private crumbTimer = 0
  private prevRot: number[] = []
  /** The player's collider, which the wheel rays must ignore. */
  ignore: RAPIER.Collider | null = null

  constructor(R: Rapier, world: RAPIER.World, hm: Heightmap, spec: VehicleSpec, x: number, z: number, heading: number) {
    this.R = R
    this.world = world
    this.hm = hm
    this.spec = spec
    const s = spec
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setCanSleep(true)
        .setCcdEnabled(true)
        .setLinearDamping(0.05)
        .setAngularDamping(0.4)
        .setAdditionalMassProperties(
          s.mass,
          { x: s.com[0], y: s.com[1], z: s.com[2] },
          { x: s.inertia[0], y: s.inertia[1], z: s.inertia[2] },
          { x: 0, y: 0, z: 0, w: 1 },
        ),
    )
    this.body = body
    const g = VEHICLE_GROUPS
    for (const [cx, cy, cz, hx, hy, hz] of s.boxes) {
      this.colliders.push(world.createCollider(
        R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(cx, cy, cz).setDensity(0).setFriction(0.6).setRestitution(0.05).setCollisionGroups(g),
        body,
      ))
    }

    const c = world.createVehicleController(body)
    c.indexUpAxis = 1
    c.setIndexForwardAxis = 2
    for (const [i, w] of s.wheels.entries()) {
      c.addWheel({ x: w.x, y: w.y, z: w.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, s.suspension.rest, w.radius)
      c.setWheelSuspensionStiffness(i, s.suspension.stiffness)
      c.setWheelMaxSuspensionTravel(i, s.suspension.travel)
      c.setWheelSuspensionCompression(i, s.suspension.compression)
      c.setWheelSuspensionRelaxation(i, s.suspension.relaxation)
      c.setWheelMaxSuspensionForce(i, s.suspension.maxForce)
      c.setWheelFrictionSlip(i, s.grip)
      c.setWheelSideFrictionStiffness(i, s.sideStiffness)
      this.prevRot.push(0)
    }
    this.controller = c
    this.fourWD = !s.switchable4wd
    this.place(x, z, heading)
  }

  /** Heading in radians, same convention as the camera yaw: 0 faces north (-z), π/2 faces west. */
  get heading() {
    return Math.atan2(-this.forward.x, -this.forward.z)
  }

  /** Puts the vehicle upright on its wheels at (x, z), stopped. */
  place(x: number, z: number, heading: number) {
    const s = this.spec
    const q = new THREE.Quaternion().setFromAxisAngle(UP, heading + Math.PI)
    // High enough that every wheel (at full droop) clears the ground under it.
    let lift = -Infinity
    const v = new THREE.Vector3()
    for (const w of s.wheels) {
      v.set(w.x, 0, w.z).applyQuaternion(q)
      const gy = sampleHeight(this.hm, x + v.x, z + v.z)
      lift = Math.max(lift, gy - (w.y - s.suspension.rest - w.radius))
    }
    lift = Math.max(lift, sampleHeight(this.hm, x, z) + 0.2)
    this.body.setTranslation({ x, y: lift + 0.15, z }, true)
    this.body.setRotation(q, true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    this.flooded = false
    this.deepFor = 0
    this.flippedFor = 0
    this.stuckFor = 0
    this.stuck = ''
    this.readPose()
  }

  private readPose() {
    const t = this.body.translation(), r = this.body.rotation()
    this.pos.set(t.x, t.y, t.z)
    this.quat.set(r.x, r.y, r.z, r.w)
    this.up.set(0, 1, 0).applyQuaternion(this.quat)
    this.forward.set(0, 0, 1).applyQuaternion(this.quat)
  }

  /** World position of a point given in the chassis frame. */
  toWorld(local: [number, number, number] | THREE.Vector3, out = new THREE.Vector3()) {
    if (Array.isArray(local)) out.set(local[0], local[1], local[2])
    else out.copy(local)
    return out.applyQuaternion(this.quat).add(this.pos)
  }

  /**
   * Right the vehicle, or tow it back to the last good spot.
   * Flipped: back on its wheels where it is. Stuck, flooded or stranded: the last
   * place it was driving happily, so you can't recover your way up a bluff.
   */
  recover(): 'righted' | 'towed' {
    this.readPose()
    const flipped = this.up.y < 0.5
    const wet = this.waterDepth > 0.1 || this.flooded
    if (flipped && !wet && this.slope < 25) {
      this.place(this.pos.x, this.pos.z, this.heading)
      return 'righted'
    }
    // Most recent safe spot a few metres from here (the stuck spot itself isn't safe).
    let crumb: Crumb | undefined
    for (let i = this.crumbs.length - 1; i >= 0; i--) {
      const c = this.crumbs[i]
      if (Math.hypot(c.x - this.pos.x, c.z - this.pos.z) > 6) { crumb = c; break }
    }
    if (crumb && this.clearAt(crumb.x, crumb.z, crumb.heading)) {
      this.place(crumb.x, crumb.z, crumb.heading)
      this.crumbs = this.crumbs.filter((c) => c.t <= crumb!.t)
    } else {
      // Nowhere remembered (it was parked in the water, say): the nearest dry, gentle, open ground.
      const [x, z] = this.nearestDry(this.pos.x, this.pos.z, this.heading)
      // Face away from the water, so driving off doesn't put you straight back in.
      this.place(x, z, Math.atan2(-(x - this.pos.x), -(z - this.pos.z)))
    }
    return 'towed'
  }

  /** Room for the vehicle at (x, z): dry, not mud, not steep, no tree, rock or building in the way. */
  private clearAt(x: number, z: number, heading: number) {
    const gy = sampleHeight(this.hm, x, z)
    if (waterLevelAt(x, z) > -Infinity || surfaceAt(x, z, gy) === 'mud' || slopeDegrees(this.hm, x, z, 2) > 15) return false
    const half = Math.max(...this.spec.boxes.map(([, , cz, hx, , hz]) => Math.max(hx, Math.abs(cz) + hz)))
    // No water anywhere under or just around it, or a towed truck rolls straight back into the pond.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, r = half + 2
      if (waterLevelAt(x + Math.cos(a) * r, z + Math.sin(a) * r) > -Infinity) return false
    }
    const q = new THREE.Quaternion().setFromAxisAngle(UP, heading + Math.PI)
    const hit = this.world.intersectionWithShape({ x, y: gy + 1.2, z }, q, new this.R.Cuboid(half, 0.9, half),
      undefined, undefined, undefined, this.body, (c) => c !== this.ignore && c.shapeType() !== this.R.ShapeType.HeightField)
    return !hit
  }

  private nearestDry(x: number, z: number, heading: number): [number, number] {
    for (let r = 4; r <= 80; r += 3) {
      const n = Math.ceil((2 * Math.PI * r) / 3)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r
        if (this.clearAt(px, pz, heading)) return [px, pz]
      }
    }
    return [x, z]
  }

  /** Steepest ground in the next few metres ahead (dir 1) or behind (dir -1): stalled at the foot of a face is "too steep". */
  private steepAhead(dir: number) {
    const fx = this.forward.x * dir, fz = this.forward.z * dir
    const fl = Math.hypot(fx, fz) || 1
    let m = 0
    for (const d of [2, 4, 6, 8]) m = Math.max(m, slopeDegrees(this.hm, this.pos.x + (fx / fl) * d, this.pos.z + (fz / fl) * d, 1.5))
    return m
  }

  toggle4wd() {
    if (this.spec.switchable4wd) this.fourWD = !this.fourWD
    return this.fourWD
  }

  toggleRange() {
    if (this.spec.lowRange) this.lowRange = !this.lowRange
    return this.lowRange
  }

  /** The mower's deck down / the skid steer's bucket up (spec.tool), and how far it has moved (0..1). */
  toolOn = false
  toolPos = 0
  toggleTool() {
    if (this.spec.tool) this.toolOn = !this.toolOn
    return this.toolOn
  }

  /**
   * The dirt bike's lean into a turn, radians about its forward axis (drawn only: the physics
   * body stays upright on its paired rays). Positive tips the top toward chassis -x.
   */
  lean = 0
  private updateLean(dt: number, forwardSpeed: number, yawRate: number) {
    if (!this.spec.bike) return
    const want = THREE.MathUtils.clamp(-Math.atan((forwardSpeed * yawRate) / 9.81), -0.75, 0.75)
    this.lean += (want - this.lean) * (1 - Math.exp(-dt * 4))
  }

  /** A point in the chassis frame as drawn, i.e. leaned with the bike (the rider's seat). */
  toDrawn(local: readonly number[], out = new THREE.Vector3()) {
    out.set(local[0], local[1], local[2])
    if (this.lean) out.applyAxisAngle(FWD, this.lean)
    return this.toWorld(out, out)
  }

  /** The drawn orientation: the body's, leaned with the bike. */
  drawnQuat(out = new THREE.Quaternion()) {
    out.copy(this.quat)
    if (this.lean) out.multiply(tmpLeanQ.setFromAxisAngle(FWD, this.lean))
    return out
  }

  /** Call once per physics step, before world.step(). */
  step(dt: number, ctl: DriveControls) {
    const s = this.spec
    const c = this.controller
    this.time += dt
    this.readPose()
    if (this.occupied || ctl.throttle || ctl.brake) this.body.wakeUp()

    // ---- Steering: slower lock at speed, eased toward the target ----
    const fwdSpeed = c.currentVehicleSpeed()
    this.speed = fwdSpeed
    const lock = s.steerMax / (1 + Math.max(0, Math.abs(fwdSpeed) - 2) / s.steerFadeSpeed)
    const targetSteer = s.skid ? 0 : -ctl.steer * lock
    const maxStep = s.steerRate * dt
    this.steer += THREE.MathUtils.clamp(targetSteer - this.steer, -maxStep, maxStep)

    // ---- Ground under the vehicle ----
    const groundY = sampleHeight(this.hm, this.pos.x, this.pos.z)
    this.slope = slopeDegrees(this.hm, this.pos.x, this.pos.z, 2)
    this.surface = surfaceAt(this.pos.x, this.pos.z, groundY)
    const level = waterLevelAt(this.pos.x, this.pos.z)
    const floor = this.toWorld([0, Math.min(...s.wheels.map((w) => w.y)) - 0.1, 0]).y
    this.waterDepth = level > -Infinity ? Math.max(0, level - floor) : 0
    // Too deep: the engine coughs and loses power, and drowns if you stay in too long.
    // Getting back into shallower water lets it recover.
    if (this.waterDepth > s.wadeDepth) this.deepFor += dt * (this.waterDepth > s.wadeDepth * 2 ? FLOOD_GRACE : 1)
    else this.deepFor = Math.max(0, this.deepFor - dt * 2)
    if (this.deepFor > FLOOD_GRACE) this.flooded = true

    // ---- Engine and brakes ----
    const low = this.lowRange && s.lowRange
    const top = low ? s.lowRange!.topSpeed : s.engine.topSpeed
    const forceMax = s.engine.maxForce * (low ? s.lowRange!.force : 1)
    let drive = 0
    let brake = 0
    if (!this.flooded) {
      if (ctl.throttle > 0.02 && fwdSpeed > -0.5) {
        // Constant power past the low-speed force limit, tapering to zero at top speed.
        const v = Math.max(0, fwdSpeed)
        const f = Math.min(forceMax, s.engine.power / Math.max(v, 0.1))
        drive = ctl.throttle * f * THREE.MathUtils.clamp((top - v) / (top * 0.12), 0, 1)
        // Running away downhill past the gear's top speed: the engine holds it back.
        if (v > top * 1.04) { drive = 0; brake = s.engine.coastBrake * 2 * Math.min(1, (v - top) / (top * 0.1)) }
      } else if (ctl.throttle > 0.02) {
        brake = s.brakeForce * ctl.throttle // rolling backwards: throttle brakes first
      }
      if (ctl.brake > 0.02) {
        if (fwdSpeed > 0.8) brake = Math.max(brake, s.brakeForce * ctl.brake)
        else {
          const v = Math.max(0, -fwdSpeed)
          const rtop = low ? Math.min(s.engine.reverseSpeed, top) : s.engine.reverseSpeed
          drive = -ctl.brake * forceMax * 0.7 * THREE.MathUtils.clamp((rtop - v) / (rtop * 0.2), 0, 1)
        }
      }
    }
    if (this.deepFor > 0 && !this.flooded) drive *= 0.75 + 0.15 * Math.sin(this.time * 17) // spluttering
    const coasting = drive === 0 && brake === 0
    const driven = s.wheels.map((w) => w.drive === 'always' || (w.drive === 'awd' && this.fourWD))
    const nDriven = driven.filter(Boolean).length || 1

    // ---- Per wheel: grip from the ground under it, then forces ----
    let inContact = 0
    let spin = 0
    let steepest = this.slope
    for (let i = 0; i < s.wheels.length; i++) {
      const w = s.wheels[i]
      c.setWheelSteering(i, w.steer ? this.steer : 0)
      // Rapier's brake is an impulse per step, and only acts on wheels with no engine force.
      const handbrake = ctl.handbrake && !w.steer
      // Skid steer: one side drives against the other.
      const skidPush = s.skid && !this.flooded ? SKID_SIGN * Math.sign(w.x) * ctl.steer * forceMax * 0.35 / s.wheels.length : 0
      c.setWheelEngineForce(i, driven[i] && !handbrake ? drive / nDriven + skidPush : 0)
      let b = brake / s.wheels.length
      // Parked (stopped, or nobody in it at all, like a truck just towed onto a bank): brakes on.
      if (coasting) b = (Math.abs(fwdSpeed) < 0.4 || (!this.occupied && !ctl.throttle && !ctl.brake) ? s.brakeForce : s.engine.coastBrake) / s.wheels.length
      if (handbrake) b = s.handbrakeForce / 2
      if (this.flooded) b = Math.max(b, s.brakeForce / s.wheels.length)
      c.setWheelBrake(i, b * dt)
      if (c.wheelIsInContact(i)) {
        inContact++
        const p = c.wheelContactPoint(i)
        if (p) {
          const gy = sampleHeight(this.hm, p.x, p.z)
          const onTerrain = p.y - gy < 0.25
          let grip = s.grip
          if (onTerrain) {
            const deg = slopeDegrees(this.hm, p.x, p.z, 1.5)
            steepest = Math.max(steepest, deg)
            grip *= SURFACE_GRIP[surfaceAt(p.x, p.z, gy)] * slopeGrip(deg)
          }
          c.setWheelFrictionSlip(i, grip)
        }
      }
      // Wheel surface speed from its rotation this step.
      const rot = c.wheelRotation(i) ?? 0
      spin += ((rot - this.prevRot[i]) / dt) * w.radius
      this.prevRot[i] = rot
    }
    this.wheelsInContact = inContact
    this.wheelSlip = Math.abs(spin / s.wheels.length) - Math.abs(fwdSpeed)

    // ---- Water: drag and a little buoyancy ----
    if (this.waterDepth > 0.05) {
      const lv = this.body.linvel()
      const k = Math.min(1, this.waterDepth / 0.8) * s.mass * 1.2
      this.body.resetForces(true)
      this.body.addForce({ x: -lv.x * k, y: -lv.y * k * 0.5 + s.mass * 9.81 * Math.min(0.5, this.waterDepth * 0.35), z: -lv.z * k }, true)
    } else {
      this.body.resetForces(true)
    }

    // ---- Bluff faces are rock, not ramps: no charging up them on momentum ----
    if (steepest > BLUFF_DEG && inContact > 0) {
      const e = 1.5
      const gx = sampleHeight(this.hm, this.pos.x + e, this.pos.z) - sampleHeight(this.hm, this.pos.x - e, this.pos.z)
      const gz = sampleHeight(this.hm, this.pos.x, this.pos.z + e) - sampleHeight(this.hm, this.pos.x, this.pos.z - e)
      const gl = Math.hypot(gx, gz)
      if (gl > 1e-3) {
        const ux = gx / gl, uz = gz / gl
        const lv = this.body.linvel()
        const into = lv.x * ux + lv.z * uz
        if (into > 0) {
          const k = 1 - Math.exp(-12 * dt)
          this.body.setLinvel({ x: lv.x - ux * into * k, y: lv.y > 0 ? lv.y * (1 - k) : lv.y, z: lv.z - uz * into * k }, true)
        }
      }
    }

    // ---- Skid steer: turn on the spot. Tyres scrub sideways (low side grip), the yaw follows the stick. ----
    if (s.skid && inContact >= 2 && !this.flooded) {
      const av = this.body.angvel()
      const want = SKID_SIGN * -ctl.steer * s.skid.yawRate * (Math.abs(fwdSpeed) > 0.5 && fwdSpeed < 0 ? -1 : 1)
      if (ctl.steer || Math.abs(av.y) > 0.05) {
        const k = 1 - Math.exp(-dt * 6)
        this.body.setAngvel({ x: av.x, y: av.y + (want - av.y) * k, z: av.z }, true)
      }
    }

    // ---- Dirt bike: hold it upright (the rays keep it on its wheels, this keeps it off its side) ----
    if (s.bike) {
      const av = this.body.angvel()
      // How far the body rolls about its forward axis, and how fast.
      const roll = tmpV.crossVectors(this.up, UP).dot(this.forward)
      const rollRate = av.x * this.forward.x + av.y * this.forward.y + av.z * this.forward.z
      // Stiffer on the ground, gentle in the air (so jumps still look like jumps).
      const k = inContact > 0 ? 60 : 12
      const imp = (roll * k - rollRate * 9) * s.inertia[2] * dt
      this.body.applyTorqueImpulse({ x: this.forward.x * imp, y: this.forward.y * imp, z: this.forward.z * imp }, true)
      // Wheelies, yes; looping it over backwards, no: past ~10 degrees nose-up a torque eases it back down.
      const noseUp = this.forward.y - 0.17
      if (noseUp > 0 && inContact > 0) {
        const n = tmpV.crossVectors(UP, this.forward).normalize()
        const rising = Math.max(0, -(av.x * n.x + av.y * n.y + av.z * n.z))
        const p = (noseUp * 90 + rising * 8) * s.inertia[0] * dt
        this.body.applyTorqueImpulse({ x: n.x * p, y: n.y * p, z: n.z * p }, true)
      }
      this.updateLean(dt, fwdSpeed, av.y)
    }

    const self = this
    c.updateVehicle(dt, undefined, undefined, (col) => col !== self.ignore && col.parent()?.handle !== self.body.handle)

    // ---- Flipped / stuck ----
    const pushing = ctl.throttle > 0.3 || ctl.brake > 0.3
    const flipped = this.up.y < 0.35
    this.flippedFor = flipped ? this.flippedFor + dt : 0
    const moving = Math.hypot(this.body.linvel().x, this.body.linvel().z) > 0.7
    if (this.flooded) this.stuckFor += dt
    else if (pushing && !moving) this.stuckFor += dt
    else this.stuckFor = Math.max(0, this.stuckFor - dt * 2)

    if (this.flippedFor > 1.2) this.stuck = 'flipped'
    else if (this.flooded) this.stuck = 'flooded'
    else if (this.deepFor > 0.5) this.stuck = 'deep-water'
    else if (this.stuckFor > 2.5) {
      // A bluff ledge or face right ahead wins over "high-centred": the nose (a tractor's loader) jammed against rock
      // with the front wheels up reads as two wheels down, but the cure is to back down, not to rock it.
      const ahead = this.steepAhead(fwdSpeed < -0.3 || ctl.brake > ctl.throttle ? -1 : 1)
      if (ahead > 32 || steepest > 32) this.stuck = 'too-steep'
      else if (inContact <= 2 && this.up.y > 0.7) this.stuck = 'high-centered'
      else if (steepest > 27 || ahead > 27) this.stuck = 'too-steep'
      else if (this.surface === 'mud' || this.surface === 'water') this.stuck = 'mud'
      else this.stuck = 'spinning'
    } else if (this.stuckFor === 0) this.stuck = ''

    // ---- Breadcrumbs: remember good places to tow back to ----
    this.crumbTimer += dt
    if (this.crumbTimer > 1) {
      this.crumbTimer = 0
      if (this.up.y > 0.9 && inContact >= s.wheels.length - 1 && this.waterDepth === 0 && this.slope < 20 &&
          this.surface !== 'mud' && !this.flooded) {
        const last = this.crumbs[this.crumbs.length - 1]
        if (!last || Math.hypot(last.x - this.pos.x, last.z - this.pos.z) > 3) {
          this.crumbs.push({ x: this.pos.x, z: this.pos.z, heading: this.heading, t: this.time })
          if (this.crumbs.length > 60) this.crumbs.shift()
        }
      }
    }
  }

  /**
   * Parked and settled: let Rapier put it to sleep, so it costs nothing until
   * someone bumps into it or gets in. The suspension keeps a parked vehicle
   * jiggling by a hair, so Rapier would never do it on its own.
   */
  settle(dt: number) {
    const lv = this.body.linvel(), av = this.body.angvel()
    const still = Math.hypot(lv.x, lv.y, lv.z) < 0.15 && Math.hypot(av.x, av.y, av.z) < 0.1 && this.wheelsInContact === this.spec.wheels.length
    this.stillFor = still && !this.occupied ? this.stillFor + dt : 0
    if (this.stillFor > 1) {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, false)
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, false)
      this.body.sleep()
      this.stillFor = 0
    }
  }
  private stillFor = 0

  /**
   * Driven by someone else in the shared farm (src/net/NetSync.tsx): the body is kinematic
   * and follows their device; step() isn't called. Wheels turn from `remoteSpin`.
   */
  remote = false
  remoteSpin = 0
  /** Remote: velocity and yaw rate worked out from the poses it follows (a passenger's camera and engine note). */
  readonly remoteVel = { x: 0, y: 0, z: 0 }
  remoteYawRate = 0

  setRemote(on: boolean) {
    if (this.remote === on) return
    this.remote = on
    const T = this.R.RigidBodyType
    this.body.setBodyType(on ? T.KinematicPositionBased : T.Dynamic, true)
    if (!on) {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      this.speed = 0
      this.steer = 0
    }
  }

  /** Remote: the pose for the next physics step, plus what the wheels should show. */
  follow(p: readonly number[], q: readonly number[], speed: number, steer: number, dt: number) {
    this.body.setNextKinematicTranslation({ x: p[0], y: p[1], z: p[2] })
    this.body.setNextKinematicRotation({ x: q[0], y: q[1], z: q[2], w: q[3] })
    this.speed = speed
    this.steer = steer
    this.remoteSpin += (speed * dt) / (this.spec.wheels[0]?.radius || 0.4)
    if (dt > 0) {
      const k = 1 - Math.exp(-dt * 10)
      this.remoteVel.x += ((p[0] - this.pos.x) / dt - this.remoteVel.x) * k
      this.remoteVel.y += ((p[1] - this.pos.y) / dt - this.remoteVel.y) * k
      this.remoteVel.z += ((p[2] - this.pos.z) / dt - this.remoteVel.z) * k
      const before = this.heading
      this.pos.set(p[0], p[1], p[2])
      this.quat.set(q[0], q[1], q[2], q[3])
      this.forward.set(0, 0, 1).applyQuaternion(this.quat)
      const turn = Math.atan2(Math.sin(this.heading - before), Math.cos(this.heading - before))
      this.remoteYawRate += (turn / dt - this.remoteYawRate) * k
      this.updateLean(dt, speed, this.remoteYawRate)
    }
    this.pos.set(p[0], p[1], p[2])
    this.quat.set(q[0], q[1], q[2], q[3])
    this.up.set(0, 1, 0).applyQuaternion(this.quat)
    this.forward.set(0, 0, 1).applyQuaternion(this.quat)
  }

  /** Put down where another device left it (dynamic again, at rest). */
  putAt(p: readonly number[], q: readonly number[]) {
    this.body.setTranslation({ x: p[0], y: p[1], z: p[2] }, true)
    this.body.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    this.readPose()
  }

  /** Remember where the vehicle starts as a safe place. */
  rememberHere() {
    this.readPose()
    this.crumbs.push({ x: this.pos.x, z: this.pos.z, heading: this.heading, t: this.time })
  }

  dispose() {
    this.world.removeVehicleController(this.controller)
    this.world.removeRigidBody(this.body)
  }

  /** Used by the HUD and the tests. */
  get rapier() {
    return this.R
  }
}
