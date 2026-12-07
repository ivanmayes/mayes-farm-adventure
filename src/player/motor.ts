/**
 * Character movement: a Rapier kinematic character controller (capsule) with
 * walking, jogging, sprinting, crouching, jumping, wading, swimming and
 * Minecraft-style creative flight. No React or rendering here, so it can be
 * driven from a test in Node as well as from the game.
 */
import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../terrain/heightmap'
import { waterLevelAt } from '../world/water'
import { GROUP_PLAYER, GROUP_VEHICLE, GROUP_WORLD, groups } from '../physics/colliders'
import { BOUNCE, GRAVITY, TRAMPOLINES, bounceSpeed as bounceOff, trampolineFx, trampolineUnder } from '../world/trampolines'

type Rapier = typeof RAPIER

export const CAPSULE = { radius: 0.3, halfHeight: 0.6 } // 1.8 m tall, like the mannequin

/** Speeds in m/s, accelerations in m/s². Tuned by feel; real people walk ~1.4 m/s. */
export const MOVE = {
  walk: 1.6,
  jog: 4.2,
  sprint: 7.2,
  crouch: 1.4,
  swim: 1.9,
  swimSprint: 3.3,
  fly: 11,
  flyBoost: 32,
  flyVertical: 8,
  gravity: GRAVITY,
  jump: 7.0,
  /** Water deeper than this (at the feet) slows you down. */
  wadeDepth: 0.45,
  /** Start swimming past this depth, stop below SWIM_EXIT (hysteresis). */
  swimEnter: 1.3,
  swimExit: 1.05,
  /** Where the feet hang while swimming: head and shoulders out of the water. */
  swimFloat: 1.45,
  /** Steepest ground you can walk up. Bluffs (28°+ in the elevation data) are mostly steeper. */
  maxSlopeDeg: 33,
  /** Extra push along the facing when you jump (a fox pounce, a horse clearing a log). */
  jumpForward: 0,
  /**
   * Big animals can't turn on the spot at speed: the most they turn (radians a
   * second) at full gallop; slower, they turn quicker. 0 = turn freely (you).
   * Pulling hard against the way you're going also slows you down.
   */
  turnAtSpeed: 0,
}

export type MoveSpec = typeof MOVE

/**
 * A body the player can be: the human, or one of the animals (src/animals/animals.ts).
 * The motor swaps bodies in place with setBody(); position and speed carry over.
 */
export interface BodySpec {
  id: string
  /** Upright capsule. A long animal still uses an upright capsule: it only has to keep the body out of walls. */
  radius: number
  halfHeight: number
  move: MoveSpec
  /** Creative flight (F, double jump). Only the human has it; the eagle flies with its own velocity hook. */
  canFly: boolean
  /**
   * Owns the frame's velocity (the eagle's flight). Called before the motor's own
   * velocity step; return true to skip it. Collisions and ground checks still run.
   */
  velocity?(m: PlayerMotor, dt: number, inp: MotorInput): boolean
}

export const HUMAN_BODY: BodySpec = { id: 'human', ...CAPSULE, move: MOVE, canFly: true }

export interface MotorInput {
  /** World-space wish direction on the ground plane; length 0..1 (analog). */
  wishX: number
  wishZ: number
  up: boolean
  down: boolean
  sprint: boolean
  jump: boolean
  toggleFly: boolean
  /** Analog stick: small tilts walk. Keys always give full tilt. */
  analog: boolean
}

/**
 * Forgiving jumps. Coyote time: a jump still works this long after running off an edge.
 * Jump buffer: a press this long before landing jumps as soon as you land.
 * Short hop: letting go of jump on the way up cuts the jump to this share of its full height.
 */
export const JUMP_ASSIST = { coyote: 0.11, buffer: 0.14, shortHop: 0.66 }

/**
 * Moments the effects layer (characterJuice.ts) reacts to: each counter goes up once per
 * event, with the numbers from the last one. Read-only outside the motor.
 */
export interface MotorEvents {
  jumps: number
  landings: number
  /** Fall speed at the last landing, m/s, and seconds in the air before it. */
  landSpeed: number
  landAir: number
  waterEntries: number
  /** Speed going into the water at the last entry, m/s (all three axes). */
  entrySpeed: number
  waterExits: number
}

/** Most the stick can steer a swing jump in the air, m/s. */
const BALLISTIC_STEER = 1.5

/** A normal mat bounce: no wobble or flop pending. */
const PLAIN_LANDING: { readonly scale: number; readonly speed: number | null } = Object.freeze({ scale: 1, speed: null })

export class PlayerMotor {
  readonly collider: RAPIER.Collider
  readonly controller: RAPIER.KinematicCharacterController
  /** Feet position. */
  readonly pos = new THREE.Vector3()
  readonly vel = new THREE.Vector3()
  /** Actual movement this step / dt (after collisions). */
  readonly actualVel = new THREE.Vector3()

  grounded = false
  flying = false
  swimming = false
  crouching = false
  walkMode = false
  waterDepth = 0
  waterLevel = -Infinity
  airTime = 0
  /** Seconds since the last landing, for the land animation. */
  sinceLanding = 10
  /** Standing on terrain too steep to walk (a bluff face): no jumping, you slide off. */
  onSteep = false
  jumpedAt = -10
  time = 0
  /** Trampoline: bouncing since the last bounce (cleared by landing anywhere else, swimming or flying). */
  bouncing = false
  lastBounceAt = -10
  /** Speed off the mat at the last bounce, m/s. */
  bounceSpeed = 0
  /** Set by C mid-bounce: the next landing on the mat sticks instead of bouncing. */
  stopBounce = false
  /** How early before landing a jump press still pumps you higher (set from the trampoline assist level). */
  pumpWindow = BOUNCE.window
  /**
   * How the next mat landing bounces, set each frame by whoever knows how the body will land
   * (a clean trick bounces normally, a wobbly one lower, a flop at a fixed low speed).
   */
  landing: { scale: number; speed: number | null } = PLAIN_LANDING
  /**
   * Thrown through the air (let go of the swing): keep the horizontal speed instead of
   * braking toward the stick; the stick only steers a little. Cleared on landing,
   * swimming, flying or a teleport.
   */
  ballistic = false
  private steer = { x: 0, z: 0 }
  /** Standing still on a mat after stopping, until you jump or crouch-walk off. */
  private matRest = false
  private jumpPressedAt = -10
  /** Whether the last bounce already got its pump (early or late). */
  lastPumped = false
  /** Seconds before the last landing that its pump was pressed (-1: not pumped). Closer is better. */
  lastPumpLead = -1
  /** Last time the feet were on walkable ground (coyote time counts from here). */
  lastGroundedAt = -10
  /** Last jump press that hasn't been used yet (the jump buffer). */
  private bufferedJumpAt = -10
  /** A normal jump on its way up: where it started and how high it would go if held. */
  private hop: { y: number; full: number } | null = null
  readonly events: MotorEvents = { jumps: 0, landings: 0, landSpeed: 0, landAir: 0, waterEntries: 0, entrySpeed: 0, waterExits: 0 }

  readonly hm: Heightmap
  /** What you are: the human or an animal. Change it with setBody(). */
  body: BodySpec = HUMAN_BODY
  private readonly R: Rapier

  constructor(R: Rapier, world: RAPIER.World, hm: Heightmap, spawn: THREE.Vector3) {
    this.hm = hm
    this.R = R
    this.collider = world.createCollider(
      R.ColliderDesc.capsule(CAPSULE.halfHeight, CAPSULE.radius).setCollisionGroups(groups(GROUP_PLAYER, GROUP_WORLD | GROUP_VEHICLE)),
    )
    const c = world.createCharacterController(0.03)
    c.setUp({ x: 0, y: 1, z: 0 })
    c.setSlideEnabled(true)
    c.enableAutostep(0.45, 0.2, false)
    c.enableSnapToGround(0.5)
    c.setApplyImpulsesToDynamicBodies(true)
    this.controller = c
    this.applySlope()
    this.teleport(spawn)
  }

  /** Height of the capsule's centre above the feet. */
  get centerY() {
    return this.body.radius + this.body.halfHeight
  }

  /**
   * Become another body. The collider changes shape in place, the feet stay where
   * they are (lifted out of the ground if the new body is wider), and speed carries over.
   */
  setBody(body: BodySpec) {
    if (body === this.body) return
    this.body = body
    this.collider.setShape(new this.R.Capsule(body.halfHeight, body.radius))
    this.applySlope()
    if (!body.canFly) this.flying = false
    this.crouching = false
    this.endBounce()
    this.pos.y = Math.max(this.pos.y, sampleHeight(this.hm, this.pos.x, this.pos.z) + 0.05)
    this.syncCollider()
  }

  private applySlope() {
    const max = this.body.move.maxSlopeDeg
    this.controller.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(max))
    this.controller.setMinSlopeSlideAngle(THREE.MathUtils.degToRad(max + 2))
  }

  teleport(p: THREE.Vector3) {
    this.pos.copy(p)
    this.pos.y = Math.max(p.y, sampleHeight(this.hm, p.x, p.z) + 0.05)
    this.vel.set(0, 0, 0)
    this.flying = false
    this.swimming = false
    this.ballistic = false
    this.steer.x = this.steer.z = 0
    this.hop = null
    this.bufferedJumpAt = -10
    this.endBounce()
    this.syncCollider()
  }

  /** Off the trampoline for good (moved away, flying, or stood still on the mat): forget the bounce and any pending landing. */
  private endBounce() {
    this.bouncing = this.stopBounce = this.matRest = false
    this.landing = PLAIN_LANDING
  }

  private syncCollider() {
    this.collider.setTranslation({ x: this.pos.x, y: this.pos.y + this.centerY, z: this.pos.z })
  }

  step(dt: number, inp: MotorInput) {
    this.time += dt
    const M = this.body.move
    if (inp.jump) {
      this.jumpPressedAt = this.time
      this.bufferedJumpAt = this.time
      // A pump pressed a moment too late still pumps, once.
      if (this.bouncing && !this.lastPumped && this.vel.y > 0 && this.time - this.lastBounceAt < BOUNCE.late) {
        this.vel.y = this.bounceSpeed = Math.min(BOUNCE.max, this.vel.y + BOUNCE.kick)
        this.lastPumped = true
      }
    }

    if (inp.toggleFly && this.body.canFly) {
      this.flying = !this.flying
      if (this.flying) {
        this.swimming = false
        this.crouching = false
        this.vel.y = Math.max(this.vel.y, 2) // little lift-off, like Minecraft
      }
    }

    // Water: depth at the feet, with hysteresis so you don't flicker at the threshold.
    this.waterLevel = waterLevelAt(this.pos.x, this.pos.z)
    this.waterDepth = Math.max(0, this.waterLevel - this.pos.y)
    const owned = this.body.velocity?.(this, dt, inp) ?? false
    if (!this.flying) {
      if (!this.swimming && this.waterDepth > M.swimEnter) {
        this.swimming = true
        this.crouching = false
        this.events.waterEntries++
        this.events.entrySpeed = this.vel.length()
        this.vel.y *= 0.2 // splash: water soaks up the fall
        this.hop = null
      } else if (this.swimming && this.waterDepth < M.swimExit) {
        this.swimming = false
        this.events.waterExits++
      }
    }

    if (!owned) this.velocityStep(dt, inp, M)

    const desired = { x: this.vel.x * dt, y: this.vel.y * dt, z: this.vel.z * dt }
    const self = this.collider
    this.controller.computeColliderMovement(self, desired, undefined, undefined, (c) => c.handle !== self.handle)
    const mv = this.controller.computedMovement()
    this.pos.x += mv.x
    this.pos.y += mv.y
    this.pos.z += mv.z
    if (this.ballistic && dt > 0) {
      // Hit a trunk or a wall: lose the speed you couldn't use.
      this.vel.x = mv.x / dt
      this.vel.z = mv.z / dt
    }
    if (this.bouncing) this.keepOnMat()

    // Keep inside the terrain tile and never below the ground (safety net for fast falls).
    const { sizeX, sizeZ } = this.hm.meta
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -sizeX / 2 + 2, sizeX / 2 - 2)
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -sizeZ / 2 + 2, sizeZ / 2 - 2)
    const ground = sampleHeight(this.hm, this.pos.x, this.pos.z)
    if (this.pos.y < ground - 0.5) this.pos.y = ground
    if (this.flying) this.pos.y = Math.min(this.pos.y, ground + 400)
    this.syncCollider()

    const wasGrounded = this.grounded
    // Bluff faces count as "not ground": the terrain under the feet is steeper than you can walk.
    // On the terrain itself: is the ground under the feet too steep? Standing on something
    // (rocks, ledges) near a bluff counts too, so the talus can't be used as a staircase.
    const agl = this.pos.y - ground
    let steep = false
    if (!this.flying && !this.swimming && agl < 8) {
      steep = slopeDegrees(this.hm, this.pos.x, this.pos.z, 1.5) > M.maxSlopeDeg + 4
      if (!steep && agl > 0.3) {
        for (let a = 0; a < 6 && !steep; a++) {
          const x = this.pos.x + Math.cos(a * 1.047) * 5, z = this.pos.z + Math.sin(a * 1.047) * 5
          steep = slopeDegrees(this.hm, x, z, 1.5) > M.maxSlopeDeg + 4
        }
      }
    }
    this.onSteep = steep
    this.grounded = !this.flying && !this.swimming && !this.onSteep && this.controller.computedGrounded()
    if (this.bouncing && (this.flying || this.swimming)) this.endBounce()
    if (this.ballistic && (this.grounded || this.flying || this.swimming)) {
      this.ballistic = false
      this.steer.x = this.steer.z = 0
    }

    // Trampoline: landing on the mat throws you back up. Crouch (C) to stop.
    if (inp.jump) this.matRest = false
    if (this.grounded && !this.crouching && this.time - this.lastBounceAt > 0.15) {
      const t = trampolineUnder(this.hm, this.pos.x, this.pos.y, this.pos.z)
      if (!t) this.matRest = false
      else if (this.stopBounce) {
        this.stopBounce = false
        this.matRest = true
        this.vel.x = this.vel.z = 0
      } else if (!this.matRest) {
        const fall = Math.max(0, -this.vel.y)
        const pumped = this.time - this.jumpPressedAt < this.pumpWindow
        this.lastPumped = pumped
        this.lastPumpLead = pumped ? this.time - this.jumpPressedAt : -1
        const { scale, speed } = this.landing
        this.vel.y = this.bounceSpeed = speed ?? Math.max(BOUNCE.min, bounceOff(fall, pumped) * scale)
        this.landing = PLAIN_LANDING
        this.vel.x *= BOUNCE.carry
        this.vel.z *= BOUNCE.carry
        this.jumpPressedAt = -10
        this.bouncing = true
        this.lastBounceAt = this.time
        this.grounded = false
        trampolineFx.id = t.id
        trampolineFx.at = this.time
        trampolineFx.impact = fall
        trampolineFx.x = this.pos.x - t.x
        trampolineFx.z = this.pos.z - t.z
        trampolineFx.count++
      }
    }
    if (this.bouncing && this.grounded && this.time - this.lastBounceAt > 0.15) {
      // Stopped on the mat (C) or stepped off: keep resting on the mat if stopped there.
      const rest = this.matRest
      this.endBounce()
      this.matRest = rest
    }

    if (this.grounded) {
      if (!wasGrounded && this.airTime > 0.35) this.sinceLanding = 0
      if (!wasGrounded && this.airTime > 0.15) {
        this.events.landings++
        this.events.landSpeed = Math.max(0, -this.vel.y)
        this.events.landAir = this.airTime
      }
      this.lastGroundedAt = this.time
      this.hop = null
      this.airTime = 0
      if (this.vel.y < 0) this.vel.y = 0
    } else {
      this.airTime += dt
    }
    this.sinceLanding += dt
    // Bumped a ceiling (or a branch) on the way up.
    if (this.vel.y > 0 && mv.y < desired.y * 0.5 && !this.swimming && this.lastBounceAt !== this.time) this.vel.y = 0

    // Minecraft-style: flying down onto the ground lands you.
    if (this.flying && inp.down && this.controller.computedGrounded()) this.flying = false

    this.actualVel.set(mv.x / dt, mv.y / dt, mv.z / dt)
  }

  /** The motor's own walking, swimming, falling and creative-flight velocity. */
  private velocityStep(dt: number, inp: MotorInput, M: MoveSpec) {
    // Horizontal target speed.
    const mag = Math.min(1, Math.hypot(inp.wishX, inp.wishZ))
    let speed: number
    if (this.flying) speed = inp.sprint ? M.flyBoost : M.fly
    else if (this.swimming) speed = inp.sprint ? M.swimSprint : M.swim
    else if (this.crouching) speed = M.crouch
    else if (this.walkMode) speed = M.walk
    else speed = inp.sprint ? M.sprint : M.jog
    let target = speed * mag
    // A small stick tilt walks; past that it runs.
    if (inp.analog && !this.flying && !this.swimming && !this.crouching && !this.walkMode && mag < 0.6) {
      target = M.walk * (mag / 0.6)
    }
    if (!this.flying && !this.swimming && this.waterDepth > M.wadeDepth) target *= 0.6

    let dirX = mag > 1e-3 ? inp.wishX / mag : 0
    let dirZ = mag > 1e-3 ? inp.wishZ / mag : 0
    const h = Math.hypot(this.vel.x, this.vel.z)
    if (M.turnAtSpeed && this.grounded && !this.swimming && mag > 1e-3 && h > 2) {
      // A galloping horse swings round in an arc: limit how far the wish can be from where it's heading.
      const k = THREE.MathUtils.clamp((h - 2) / Math.max(1, M.sprint - 2), 0, 1)
      const rate = THREE.MathUtils.lerp(7, M.turnAtSpeed, k)
      const head = Math.atan2(this.vel.x, this.vel.z)
      const want = Math.atan2(dirX, dirZ)
      const diff = Math.atan2(Math.sin(want - head), Math.cos(want - head))
      const turn = THREE.MathUtils.clamp(diff, -rate * dt, rate * dt)
      dirX = Math.sin(head + turn)
      dirZ = Math.cos(head + turn)
      // Hauling round hard checks the pace.
      target *= 1 - 0.45 * Math.min(1, Math.abs(diff) / (Math.PI / 2)) * k
    }
    if (this.ballistic) {
      // Flying off the swing: the stick adds a small steer on top of the launch speed.
      const bx = this.vel.x - this.steer.x, bz = this.vel.z - this.steer.z
      const ks = 1 - Math.exp(-3 * dt)
      this.steer.x += (dirX * mag * BALLISTIC_STEER - this.steer.x) * ks
      this.steer.z += (dirZ * mag * BALLISTIC_STEER - this.steer.z) * ks
      this.vel.x = bx + this.steer.x
      this.vel.z = bz + this.steer.z
    } else {
      const control = this.grounded || this.flying || this.swimming ? 12 : 3
      const k = 1 - Math.exp(-control * dt)
      this.vel.x += (dirX * target - this.vel.x) * k
      this.vel.z += (dirZ * target - this.vel.z) * k
    }

    // Vertical.
    if (this.flying) {
      const vy = ((inp.up ? 1 : 0) - (inp.down ? 1 : 0)) * M.flyVertical * (inp.sprint ? 2 : 1)
      this.vel.y += (vy - this.vel.y) * (1 - Math.exp(-8 * dt))
    } else if (this.swimming) {
      // Float with head above water, bob gently; jump gives a kick to climb out at the edge.
      const bob = Math.sin(this.time * 2.2) * 0.04
      let targetY = this.waterLevel - M.swimFloat + bob
      // Near the shore the bottom comes up to meet you: let the feet ride up the bank so you can walk out.
      if (mag > 0.05) {
        const ahead = sampleHeight(this.hm, this.pos.x + dirX * 0.7, this.pos.z + dirZ * 0.7)
        targetY = Math.max(targetY, ahead + 0.05)
      }
      this.vel.y = THREE.MathUtils.clamp((targetY - this.pos.y) * 3, -3, 3)
      if (inp.jump) { this.vel.y = 4.5; this.bufferedJumpAt = -10 }
    } else {
      // A press now, or one buffered just before landing; on the ground, or just off an edge
      // (coyote time, and not if this airtime came from a jump). Never on a bluff face.
      const wantJump = this.time - this.bufferedJumpAt < JUMP_ASSIST.buffer
      const canJump = this.grounded || (this.time - this.lastGroundedAt < JUMP_ASSIST.coyote && this.jumpedAt < this.lastGroundedAt)
      if (wantJump && canJump && !this.onSteep && !this.bouncing && this.time - this.jumpedAt > 0.25) {
        this.bufferedJumpAt = -10
        this.vel.y = M.jump * (this.crouching ? 0.7 : 1)
        this.hop = { y: this.pos.y, full: (this.vel.y * this.vel.y) / (2 * M.gravity) }
        this.events.jumps++
        if (M.jumpForward) {
          // Pounce / leap: push along the way you're going (or facing, standing still).
          const h = Math.hypot(this.vel.x, this.vel.z)
          // From low (a fox stalking), it's a tall short hop: up and over, nose down.
          const push = M.jumpForward * (this.crouching ? 0.4 : 1)
          if (h > 0.5) { this.vel.x += (this.vel.x / h) * push; this.vel.z += (this.vel.z / h) * push }
        }
        this.jumpedAt = this.time
        this.grounded = false
      }
      this.vel.y -= M.gravity * dt
      // Let go on the way up: keep only enough speed to reach the short-hop height.
      if (this.hop && !inp.up && this.vel.y > 0 && !this.ballistic) {
        const left = this.hop.full * JUMP_ASSIST.shortHop - (this.pos.y - this.hop.y)
        this.vel.y = Math.min(this.vel.y, Math.sqrt(2 * M.gravity * Math.max(0, left)))
        this.hop = null
      }
      if (this.vel.y <= 0) this.hop = null
      if (this.onSteep && this.pos.y - sampleHeight(this.hm, this.pos.x, this.pos.z) < 0.3) {
        // Slide down the face instead of hopping up it.
        const gx = sampleHeight(this.hm, this.pos.x + 1, this.pos.z) - sampleHeight(this.hm, this.pos.x - 1, this.pos.z)
        const gz = sampleHeight(this.hm, this.pos.x, this.pos.z + 1) - sampleHeight(this.hm, this.pos.x, this.pos.z - 1)
        const gl = Math.hypot(gx, gz) || 1
        this.vel.x -= (gx / gl) * M.gravity * 0.6 * dt
        this.vel.z -= (gz / gl) * M.gravity * 0.6 * dt
      }
      if (this.waterDepth > M.wadeDepth) this.vel.y = Math.max(this.vel.y, -6) // water drag
      this.vel.y = Math.max(this.vel.y, -55)
    }
  }

  /** Bouncing: an invisible wall just inside the mat's edge, so you can't bounce off. Stop (C) to walk off. */
  private keepOnMat() {
    const t = TRAMPOLINES.find((t) => t.id === trampolineFx.id)
    if (!t) return
    const dx = this.pos.x - t.x, dz = this.pos.z - t.z
    const d = Math.hypot(dx, dz), r = t.radius - 0.15
    if (d <= r) return
    const nx = dx / d, nz = dz / d
    this.pos.x = t.x + nx * r
    this.pos.z = t.z + nz * r
    const out = this.vel.x * nx + this.vel.z * nz
    if (out > 0) { this.vel.x -= out * nx; this.vel.z -= out * nz }
  }
}

/** The live character, for code outside the Player component (HUD readout, debug view). */
export const player: { motor: PlayerMotor | null } = { motor: null }
