/**
 * Held tools that aim and fire: a hand of stones, a slingshot, a foam blaster,
 * a fishing rod. The player holds at most one. With a tool in hand:
 *
 *   right mouse / LT (held)   aim: over-the-shoulder camera, the throw arc shows
 *   left click / RT           fire (hold to charge, if the tool charges)
 *
 * Clicking without aiming throws straight where the camera looks. A game gives
 * the player a tool with equipTool(tool) and takes it back with equipTool(null).
 *
 *   equipTool({ id: 'stones', name: 'Stones', speed: 16, chargeTime: 0.8, arc: true,
 *               clip: { aim: 'Pistol_Aim_Neutral', fire: 'OverhandThrow' },
 *               fire: (shot) => launch({ kind: 'stone', pos: shot.origin, vel: shot.velocity, skip: true }) })
 */
import * as THREE from 'three'
import { predictPath } from './projectiles'

export interface Tool {
  id: string
  name: string
  /** Launch speed at full power, m/s. */
  speed: number
  /** Launch speed with no charge (default: speed, i.e. no charging). */
  minSpeed?: number
  /** Seconds of holding fire to reach full power (0 / omitted: fires on press). */
  chargeTime?: number
  /** Gravity used for the aim arc (match what fire() launches). Default 9.81. */
  gravity?: number
  /** Draw the predicted arc while aiming. */
  arc?: boolean
  /** How much of the arc to show, 0..1 (default 1, the whole way to where it lands; always at least 3 points). */
  arcLength?: number
  /** Raise the aim this many degrees above the camera's look direction (throws feel better a bit up). */
  loft?: number
  /** Seconds between shots. */
  cooldown?: number
  /** Ammo left; omit for unlimited. fire() isn't called at 0. */
  ammo?: number
  /** The mouse wheel / LB-RB adjust something on the tool while aiming (rocks: the stone's tilt) instead of zooming the camera. */
  tilt?: boolean
  /** Clips on the mannequin while aiming and on firing (see scripts/build-mannequin.ts). */
  clip?: { aim?: string; fire?: string }
  fire: (shot: Shot) => void
}

export interface Shot {
  origin: THREE.Vector3
  dir: THREE.Vector3
  /** 0..1 */
  power: number
  speed: number
  velocity: THREE.Vector3
  /** Seconds fire stayed held after the charge was full (release timing). */
  overHold: number
}

export const aimState = {
  tool: null as Tool | null,
  aiming: false,
  charging: false,
  /** 0..1 while charging. */
  charge: 0,
  /** Seconds the charge has sat full. */
  full: 0,
  origin: new THREE.Vector3(),
  dir: new THREE.Vector3(0, 0, -1),
  path: [] as THREE.Vector3[],
  lastFired: -10,
  time: 0,
  shots: 0,
}

export function equipTool(tool: Tool | null) {
  aimState.tool = tool
  aimState.aiming = aimState.charging = false
  aimState.charge = 0
  aimState.path.length = 0
}
export const heldTool = () => aimState.tool

const tmp = new THREE.Vector3()

/**
 * Called by the player each frame with the hand position and the camera's look
 * direction. Returns the fire clip to play when a shot went off this frame.
 */
export function updateAim(dt: number, inp: { aim: boolean; fireHeld: boolean; firePressed: boolean }, hand: THREE.Vector3, look: THREE.Vector3): string | null {
  const s = aimState
  s.time += dt
  const tool = s.tool
  if (!tool) return null
  s.aiming = inp.aim
  s.origin.copy(hand)
  // Aim direction: the camera's, lofted a little for throws.
  s.dir.copy(look).normalize()
  const loft = THREE.MathUtils.degToRad(tool.loft ?? 0)
  if (loft) {
    const pitch = Math.asin(THREE.MathUtils.clamp(s.dir.y, -1, 1)) + loft
    const h = Math.hypot(s.dir.x, s.dir.z) || 1
    s.dir.set((s.dir.x / h) * Math.cos(pitch), Math.sin(pitch), (s.dir.z / h) * Math.cos(pitch))
  }
  const charges = (tool.chargeTime ?? 0) > 0
  const ready = s.time - s.lastFired >= (tool.cooldown ?? 0.35) && (tool.ammo === undefined || tool.ammo > 0)
  let fired: string | null = null
  const power = charges ? s.charge : 1
  const speedNow = (tool.minSpeed ?? tool.speed) + (tool.speed - (tool.minSpeed ?? tool.speed)) * power

  if (charges) {
    if (inp.firePressed && ready) { s.charging = true; s.charge = 0; s.full = 0 }
    if (s.charging) {
      if (s.charge >= 1) s.full += dt
      s.charge = Math.min(1, s.charge + dt / tool.chargeTime!)
      if (!inp.fireHeld) { fired = shoot(tool, speedNow, power, s.full); s.charging = false; s.charge = 0; s.full = 0 }
    }
  } else if (inp.firePressed && ready) {
    fired = shoot(tool, speedNow, 1, 0)
  }

  if (tool.arc && (s.aiming || s.charging)) {
    predictPath(s.origin, tmp.copy(s.dir).multiplyScalar(speedNow), tool.gravity ?? 9.81, s.path)
    if (tool.arcLength !== undefined && tool.arcLength < 1) s.path.length = Math.min(s.path.length, Math.max(3, Math.ceil(s.path.length * tool.arcLength)))
  } else s.path.length = 0
  return fired
}

function shoot(tool: Tool, speed: number, power: number, overHold: number): string | null {
  const s = aimState
  s.lastFired = s.time
  s.shots++
  if (tool.ammo !== undefined) tool.ammo--
  tool.fire({ origin: s.origin.clone(), dir: s.dir.clone(), power, speed, velocity: s.dir.clone().multiplyScalar(speed), overHold })
  return tool.clip?.fire ?? null
}
