/**
 * Haw's drone: flight model and collisions, no React, so the game and Node
 * checks (tools/check-drone.ts) fly the same drone.
 *
 * Moved by a Rapier kinematic character controller with a small ball, like the
 * player motor: it slides along the ground, trunks, buildings, rocks and
 * vehicles. A hard knock "bumps" it (a short wobble with no control), it never
 * crashes. Tree crowns have no colliders: flying into leaves just slows it.
 *
 *   Easy: the sticks set the speed. Let go and it stops and holds its height.
 *   Pro:  the sticks tilt it; it keeps drifting, and the throttle climbs.
 */
import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { GROUP_DRONE, GROUP_VEHICLE, GROUP_WORLD, groups } from '../../physics/colliders'
import { treeSpots } from '../../scene/Trees'
import { placeTrees, TREE_KINDS } from '../../scene/Forest'

type Rapier = typeof RAPIER
export type Assist = 'easy' | 'pro'

export const DRONE = {
  radius: 0.25,
  easy: { speed: 10, boost: 22, climb: 4, response: 4 },
  pro: { maxTilt: THREE.MathUtils.degToRad(35), drag: 0.25, climbAccel: 9, climbDrag: 0.6, maxSpeed: 22, boostPush: 2.1, boostMaxSpeed: 32 },
  /**
   * Boosting (Shift / LT, or a boost pickup) is fast but stiff: turning works at this
   * fraction, so you line up first and then boost (Ivan, 2026-12-06).
   */
  boostTurn: 0.3,
  /**
   * The boost battery (0..1): Shift drains it in `drain` seconds of boosting and it refills
   * in `refill` seconds after `delay` without boosting. Orbs fill it up (boosts.ts).
   */
  battery: { drain: 4, refill: 10, delay: 0.6 },
  /** A boost pickup: this many seconds of full boost, pushing forward even without the stick. */
  turbo: { time: 2.5, easySpeed: 28, proMaxSpeed: 36 },
  /** Below `height` Easy comes down no faster than `speed` plus a little per metre up, so holding Down lands softly. */
  softLanding: { height: 3, speed: 1.2 },
  /** In the leaves: this fraction of the top speed. */
  leafSlow: 0.45,
  /** A knock faster than this (m/s into the surface) bumps the drone. */
  bumpSpeed: 4,
  bumpTime: 0.6,
  ceiling: 120,
  /** A close shave: this close (m, from the drone's edge) to something solid, faster than `shaveSpeed`, without a bump. */
  closeShave: 1,
  shaveSpeed: 6,
  range: 650,
  homeSpeed: 9,
}

export interface DroneControls {
  /** Stick: strafe right (+) and forward (+), -1..1. */
  moveX: number
  moveY: number
  /** Yaw change this step, radians (mouse / right stick); positive turns left. */
  turn: number
  /** Up (+1) / down (-1). */
  vertical: number
  boost: boolean
}

export const NO_CONTROLS: DroneControls = { moveX: 0, moveY: 0, turn: 0, vertical: 0, boost: false }

/** Unit look direction for a heading (yaw, 0 = north) tipped up by `pitch` radians. */
export function aimDir(yaw: number, pitch: number, out = new THREE.Vector3()) {
  const cp = Math.cos(pitch)
  return out.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp)
}

const DRONE_GROUPS = groups(GROUP_DRONE, GROUP_WORLD | GROUP_VEHICLE)

export class DroneSim {
  readonly collider: RAPIER.Collider
  readonly controller: RAPIER.KinematicCharacterController
  /** Centre of the drone. */
  readonly pos = new THREE.Vector3()
  /** Where it was before the last step (for ring crossing). */
  readonly prev = new THREE.Vector3()
  readonly vel = new THREE.Vector3()
  /** Heading: 0 = north (-z), PI/2 = west, like the camera yaw. */
  yaw = 0
  /** Body tilt for the model (radians): nose down when going forward, roll into strafes. */
  pitch = 0
  roll = 0
  bumpT = 0
  /** Bumps so far (the game compares counts to add penalties). */
  bumps = 0
  /** On the ground (resting, not just touching). */
  grounded = true
  inLeaves = false
  /** Set each frame by Drone.tsx from the season: bare hardwoods have no leaves to slow it. */
  winter = false
  /** Leaf entries so far (for the rustle). */
  leafHits = 0
  /** Too far from the pad: flying itself home. */
  homing = false
  /** Pressing against the height limit. */
  atCeiling = false
  /** Seconds of pickup boost left. */
  turboT = 0
  /** Seconds of free boost left (a Perfect streak's Turbo): Shift costs no battery. */
  freeBoostT = 0
  /** Boost battery, 0..1. */
  battery = 1
  /** Ran the battery flat: no Shift boost until it's a quarter full again. */
  spent = false
  private sinceBoost = 0
  /** Boosting this step (Shift held or a pickup's boost): the model and effects read it. */
  boosting = false
  /** How fast it's turning (rad/s, smoothed), for banking the model. */
  turnRate = 0
  /** Close shaves so far: passed within DRONE.closeShave of a trunk, rock or post at speed without bumping it. */
  closeShaves = 0
  private shaveHandle = -1
  private shaveBumps = 0
  /** Stick input this step, for leaning the model. */
  readonly stick = new THREE.Vector2()
  readonly home = new THREE.Vector2()
  private readonly hm: Heightmap
  private readonly crowns: CrownIndex
  private readonly notSelf: (c: RAPIER.Collider) => boolean
  private readonly R: Rapier
  private readonly world: RAPIER.World
  private nearShape: RAPIER.Ball | null = null

  constructor(R: Rapier, world: RAPIER.World, hm: Heightmap, home: { x: number; z: number }) {
    this.hm = hm
    this.R = R
    this.world = world
    this.home.set(home.x, home.z)
    this.collider = world.createCollider(R.ColliderDesc.ball(DRONE.radius).setCollisionGroups(DRONE_GROUPS))
    const self = this.collider
    this.notSelf = (h) => h.handle !== self.handle
    const c = world.createCharacterController(0.02)
    c.setUp({ x: 0, y: 1, z: 0 })
    c.setSlideEnabled(true)
    c.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(89))
    c.setMinSlopeSlideAngle(THREE.MathUtils.degToRad(89))
    this.controller = c
    this.crowns = crownIndex(hm)
    this.place(home.x, home.z, 0)
  }

  /** Sit on the ground at (x, z), facing `yaw`, stopped. */
  place(x: number, z: number, yaw: number, above = 0) {
    this.pos.set(x, sampleHeight(this.hm, x, z) + DRONE.radius + 0.02 + above, z)
    this.prev.copy(this.pos)
    this.vel.set(0, 0, 0)
    this.yaw = yaw
    this.pitch = this.roll = 0
    this.bumpT = 0
    this.turboT = this.turnRate = this.freeBoostT = 0
    this.boosting = false
    this.battery = 1
    this.spent = false
    this.sinceBoost = 0
    this.grounded = above === 0
    this.inLeaves = this.homing = this.atCeiling = false
    this.sync()
  }

  get aboveGround() {
    return this.pos.y - DRONE.radius - sampleHeight(this.hm, this.pos.x, this.pos.z)
  }
  get speed() {
    return this.vel.length()
  }
  get fromHome() {
    return Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.y)
  }

  private sync() {
    this.collider.setTranslation(this.pos)
  }

  /** Something solid within `reach` of the drone's edge (not the ground, not the drone itself): its collider handle, or -1. */
  private notGround?: (c: RAPIER.Collider) => boolean
  nearSolid(reach: number): number {
    this.nearShape ??= new this.R.Ball(DRONE.radius + reach)
    let found = -1
    // Skip the ground before the shape test: testing a ball against the terrain heightfield is slow.
    this.notGround ??= (c) => c.shapeType() !== this.R.ShapeType.HeightField
    this.world.intersectionsWithShape(this.pos, { x: 0, y: 0, z: 0, w: 1 }, this.nearShape, (c) => {
      found = c.handle
      return false
    }, undefined, DRONE_GROUPS, this.collider, undefined, this.notGround)
    return found
  }

  /** Counts a close shave when the drone leaves something it flew past at speed without bumping it. */
  private checkCloseShave() {
    // Slowed right down or landed by it: that's not a shave.
    if (this.speed <= DRONE.shaveSpeed || this.grounded) { this.shaveHandle = -1; return }
    const near = this.nearSolid(DRONE.closeShave)
    if (near >= 0) {
      if (near !== this.shaveHandle) { this.shaveHandle = near; this.shaveBumps = this.bumps }
    } else if (this.shaveHandle >= 0) {
      if (this.bumps === this.shaveBumps && this.bumpT === 0) this.closeShaves++
      this.shaveHandle = -1
    }
  }

  step(dt: number, input: DroneControls, assist: Assist) {
    this.prev.copy(this.pos)
    let c = input
    // Past the range: turn back towards the pad on its own until well inside again.
    const far = this.fromHome
    if (far > DRONE.range) this.homing = true
    else if (far < DRONE.range - 30) this.homing = false
    if (this.bumpT > 0) {
      this.bumpT = Math.max(0, this.bumpT - dt)
      c = NO_CONTROLS
    }
    this.turboT = Math.max(0, this.turboT - dt)
    this.freeBoostT = Math.max(0, this.freeBoostT - dt)
    const turbo = this.turboT > 0 && !this.homing && this.bumpT === 0
    // A pickup boost flies forward on its own; the stick still steers (stiffly).
    // Shift boosts only while the battery lasts; a pickup's boost is free.
    // Run it flat and it's spent until a quarter has come back.
    if (this.battery <= 0) this.spent = true
    else if (this.battery >= 0.25) this.spent = false
    if (c.boost && !turbo && this.spent && this.freeBoostT === 0) c = { ...c, boost: false }
    if (turbo) c = { ...c, moveY: Math.max(c.moveY, 1), boost: true }
    this.boosting = c.boost && (c.moveX !== 0 || c.moveY !== 0 || c.vertical !== 0)
    const B = DRONE.battery
    if (this.boosting && !turbo && this.freeBoostT === 0) { this.battery = Math.max(0, this.battery - dt / B.drain); this.sinceBoost = 0 }
    else if ((this.sinceBoost += dt) > B.delay) this.battery = Math.min(1, this.battery + dt / B.refill)
    const turn = c.turn * (this.boosting ? DRONE.boostTurn : 1)
    this.yaw += turn
    this.turnRate += (turn / Math.max(dt, 1e-3) - this.turnRate) * (1 - Math.exp(-10 * dt))
    this.stick.set(c.moveX, c.moveY)
    const fwd = tmp.fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    const right = tmp.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw))
    const ground = sampleHeight(this.hm, this.pos.x, this.pos.z)
    const agl = this.pos.y - DRONE.radius - ground
    const slow = this.inLeaves ? DRONE.leafSlow : 1

    if (this.homing) {
      // Straight home at a steady speed, level.
      const hx = this.home.x - this.pos.x, hz = this.home.y - this.pos.z, hl = Math.hypot(hx, hz) || 1
      const k = 1 - Math.exp(-3 * dt)
      this.vel.x += ((hx / hl) * DRONE.homeSpeed - this.vel.x) * k
      this.vel.z += ((hz / hl) * DRONE.homeSpeed - this.vel.z) * k
      this.vel.y += (0 - this.vel.y) * k
      const homeYaw = Math.atan2(-hx, -hz)
      this.yaw += Math.atan2(Math.sin(homeYaw - this.yaw), Math.cos(homeYaw - this.yaw)) * k
    } else if (assist === 'easy') {
      const E = DRONE.easy
      const top = (turbo ? DRONE.turbo.easySpeed : c.boost ? E.boost : E.speed) * slow
      const k = 1 - Math.exp(-E.response * dt)
      const tx = (fwd.x * c.moveY + right.x * c.moveX) * top, tz = (fwd.z * c.moveY + right.z * c.moveX) * top
      this.vel.x += (tx - this.vel.x) * k
      this.vel.z += (tz - this.vel.z) * k
      const vy = c.vertical * E.climb * (c.boost ? 2 : 1)
      this.vel.y += (vy - this.vel.y) * (1 - Math.exp(-6 * dt))
      // Coming down near the ground: slower the lower it gets, so holding Down lands softly.
      const soft = DRONE.softLanding
      if (agl < soft.height) this.vel.y = Math.max(this.vel.y, -(soft.speed + agl * 0.8))
    } else {
      const P = DRONE.pro
      // The sticks tilt the drone; tilt pushes it along, drag slows it a little.
      const push = 9.81 * Math.tan(P.maxTilt) * (c.boost ? P.boostPush : 1)
      const ax = (fwd.x * c.moveY + right.x * c.moveX) * push
      const az = (fwd.z * c.moveY + right.z * c.moveX) * push
      this.vel.x += (ax - this.vel.x * P.drag) * dt
      this.vel.z += (az - this.vel.z * P.drag) * dt
      this.vel.y += (c.vertical * P.climbAccel - this.vel.y * P.climbDrag) * dt
      const hs = Math.hypot(this.vel.x, this.vel.z)
      const cap = (turbo ? DRONE.turbo.proMaxSpeed : c.boost ? P.boostMaxSpeed : P.maxSpeed) * slow
      if (hs > cap) { this.vel.x *= cap / hs; this.vel.z *= cap / hs }
    }
    if (this.inLeaves && assist === 'pro') this.vel.multiplyScalar(Math.exp(-1.5 * dt))

    // Height limit.
    this.atCeiling = agl >= DRONE.ceiling - 0.5 && this.vel.y >= 0 && c.vertical > 0
    if (agl >= DRONE.ceiling && this.vel.y > 0) this.vel.y = 0

    // Move, sliding along whatever it touches.
    const want = tmp.want.copy(this.vel).multiplyScalar(dt)
    this.controller.computeColliderMovement(this.collider, want, undefined, DRONE_GROUPS, this.notSelf)
    const mv = this.controller.computedMovement()
    this.pos.x += mv.x
    this.pos.y += mv.y
    this.pos.z += mv.z
    const { sizeX, sizeZ } = this.hm.meta
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -sizeX / 2 + 2, sizeX / 2 - 2)
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -sizeZ / 2 + 2, sizeZ / 2 - 2)
    const g2 = sampleHeight(this.hm, this.pos.x, this.pos.z) + DRONE.radius
    const unclamped = this.pos.y
    this.pos.y = THREE.MathUtils.clamp(this.pos.y, g2, g2 + DRONE.ceiling)
    // Where the smooth ground sits above the physics heightfield, this clamp is what stops it: count it as blocked too.
    const pushedUp = this.pos.y - unclamped
    this.sync()

    // How hard did it hit? The part of the move that was blocked, as a speed.
    const blocked = tmp.blocked.set(want.x - mv.x, want.y - mv.y - pushedUp, want.z - mv.z).divideScalar(Math.max(dt, 1e-4))
    const touchingGround = this.pos.y - g2 < 0.06
    // Settling onto the ground slowly is a landing, not a bump.
    // Arriving on the ground fast counts too: the move can end just above it without being blocked.
    const hit = Math.max(blocked.length(), touchingGround ? -this.vel.y : 0)
    if (hit > DRONE.bumpSpeed && this.bumpT === 0) {
      this.bumps++
      this.bumpT = DRONE.bumpTime
      // Bounce back the way it came, a little.
      const n = this.controller.numComputedCollisions() > 0 ? this.controller.computedCollision(0)?.normal1 : null
      const bounce = n ? tmp.n.set(n.x, n.y, n.z) : blocked.lengthSq() > 1e-6 ? tmp.n.copy(blocked).normalize().negate() : tmp.n.set(0, 1, 0)
      this.vel.copy(bounce.multiplyScalar(Math.min(4, hit * 0.4)))
    } else {
      // Slide along: drop the blocked part of the velocity.
      if (hit > 0.01) this.vel.sub(blocked.multiplyScalar(0.9))
    }
    // Sitting on the ground it doesn't skate: Pro's drift stops once it's down, so a landing sticks.
    if (touchingGround && assist === 'pro' && c.vertical <= 0) {
      const f = Math.exp(-6 * dt)
      this.vel.x *= f
      this.vel.z *= f
    }
    this.grounded = touchingGround && Math.abs(this.vel.y) < 0.5 && Math.hypot(this.vel.x, this.vel.z) < 1
    if (touchingGround && this.vel.y < 0) this.vel.y = 0

    this.checkCloseShave()

    // Leaves.
    const wasIn = this.inLeaves
    this.inLeaves = this.crowns.inside(this.pos.x, this.pos.y, this.pos.z, this.winter)
    if (this.inLeaves && !wasIn) this.leafHits++

    // Body tilt for the model: lean into the motion.
    const lf = this.vel.x * fwd.x + this.vel.z * fwd.z, ls = this.vel.x * right.x + this.vel.z * right.z
    const kt = 1 - Math.exp(-8 * dt)
    const wobble = this.bumpT > 0 ? Math.sin(this.bumpT * 40) * 0.4 * (this.bumpT / DRONE.bumpTime) : 0
    // Lean with the stick and with the speed (whichever is more), harder when boosting, and bank into turns.
    const T = DRONE.pro.maxTilt * (this.boosting ? 1.3 : 1)
    const ref = assist === 'easy' ? DRONE.easy.speed : 14
    const leanF = THREE.MathUtils.clamp(Math.abs(lf / ref) > Math.abs(this.stick.y) ? lf / ref : this.stick.y, -1, 1)
    // Easy: sideways lean from the stick only (in a turn its velocity lags the heading, which would lean it the wrong way).
    const leanS = assist === 'easy' ? this.stick.x : THREE.MathUtils.clamp(Math.abs(ls / ref) > Math.abs(this.stick.x) ? ls / ref : this.stick.x, -1, 1)
    const bank = THREE.MathUtils.clamp(this.turnRate / 3, -1, 1) * 0.35
    this.pitch += (-leanF * T - this.pitch) * kt
    this.roll += (-leanS * T + bank + wobble - this.roll) * kt
  }
}

const tmp = { fwd: new THREE.Vector3(), right: new THREE.Vector3(), want: new THREE.Vector3(), blocked: new THREE.Vector3(), n: new THREE.Vector3() }

// ---------------------------------------------------------------------------
// Tree crowns: where the leaves are, roughly, for "in the leaves" (no colliders).

export interface CrownIndex {
  /** In winter the hardwoods are drawn bare (Forest.tsx inSeason), so only conifers count. */
  inside(x: number, y: number, z: number, winter?: boolean): boolean
}

const CELL = 20
const crownCache = new WeakMap<Heightmap, CrownIndex>()

/**
 * Each leafy tree's crown as an ellipsoid: the kit trees are ~7 m tall in model
 * units, scaled per tree; broadleaf crowns are widened (Forest.tsx `spread`).
 */
export function crownIndex(hm: Heightmap): CrownIndex {
  let idx = crownCache.get(hm)
  if (idx) return idx
  type Crown = [cx: number, cy: number, cz: number, rh: number, rv: number, deciduous: boolean]
  const grid = new Map<number, Crown[]>()
  const EMPTY: Crown[] = []
  const key = (gx: number, gz: number) => (gx + 2048) * 4096 + (gz + 2048)
  for (const t of placeTrees(treeSpots(hm))) {
    if (TREE_KINDS.bare.has(t.model)) continue
    const h = 7 * t.scale
    const conifer = TREE_KINDS.conifer.has(t.model)
    const deciduous = TREE_KINDS.deciduous.has(t.model)
    const crown: Crown = conifer
      ? [t.spot.x, t.spot.y + h * 0.5, t.spot.z, h * 0.16, h * 0.4, deciduous]
      : [t.spot.x, t.spot.y + h * 0.68, t.spot.z, h * 0.24 * t.spread, h * 0.28, deciduous]
    const k = key(Math.floor(t.spot.x / CELL), Math.floor(t.spot.z / CELL))
    let cell = grid.get(k)
    if (!cell) grid.set(k, (cell = []))
    cell.push(crown)
  }
  idx = {
    inside(x, y, z, winter = false) {
      const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL)
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        for (const [cx, cy, cz, rh, rv, deciduous] of grid.get(key(gx + dx, gz + dz)) ?? EMPTY) {
          if (winter && deciduous) continue
          const u = (x - cx) / rh, v = (y - cy) / rv, w = (z - cz) / rh
          if (u * u + v * v + w * w < 1) return true
        }
      }
      return false
    },
  }
  crownCache.set(hm, idx)
  return idx
}
