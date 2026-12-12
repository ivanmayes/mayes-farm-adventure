import * as THREE from 'three'
import type { Drivetrain } from './drivetrain'
import type { DriveControls, VehicleSim } from './sim'

/**
 * The live vehicles, the one you're driving and its pretend gearbox (engine sound,
 * rev counter, exhaust puffs), for code outside the Vehicles component.
 */
export const garage: {
  sims: VehicleSim[]
  driving: VehicleSim | null
  /** The vehicle you ride in as a passenger (a two-seater someone else drives, or a parked one). */
  riding: VehicleSim | null
  drivetrain: Drivetrain | null
  /** In the shared farm (src/net/NetSync.tsx keeps these): passenger seats only exist with company. */
  shared: boolean
  /** Vehicles whose passenger seat someone else is in (indices into sims). */
  ridersTaken: Set<number>
} = { sims: [], driving: null, riding: null, drivetrain: null, shared: false, ridersTaken: new Set() }

/** The vehicle you're in, at either seat. */
export const inVehicle = () => garage.driving ?? garage.riding

const tmpLocal = new THREE.Vector3()
const tmpInv = new THREE.Quaternion()

/** Its passenger seat is there and free. */
export function passengerFree(v: VehicleSim) {
  return !!v.spec.passenger && !garage.ridersTaken.has(garage.sims.indexOf(v))
}

/**
 * Which seat E puts you in from (x, z, y), if any. Playing alone it's always the wheel. In the
 * shared farm: someone else's two-seater takes you in beside them; a free one takes you to the
 * seat on the side you walked up to, so a kid can climb in and
 * wait for whoever drives.
 */
export function seatWithinReach(x: number, z: number, y = NaN): { v: VehicleSim; ride: boolean } | null {
  let best: { v: VehicleSim; ride: boolean } | null = null
  let bestD = Infinity
  for (const v of garage.sims) {
    if (Math.abs(v.pos.y - y) > 6) continue
    const d = Math.hypot(v.pos.x - x, v.pos.z - z)
    if (d >= v.spec.reach + 1.2 || d >= bestD) continue
    let ride: boolean
    if (v.remote) {
      // Someone else is driving: only the passenger seat, if there is one and it's free.
      if (!garage.shared || !passengerFree(v)) continue
      ride = true
    } else {
      tmpLocal.set(x - v.pos.x, 0, z - v.pos.z).applyQuaternion(tmpInv.copy(v.quat).invert())
      ride = garage.shared && passengerFree(v) && tmpLocal.x * Math.sign(v.spec.passenger!.seat[0]) > 0.25
    }
    best = { v, ride }
    bestD = d
  }
  return best
}

/** A game can help the driver (a race on Easy: gas and steering): it gets the pedals and wheel and returns new ones. */
/**
 * Extra camera feel for the chase camera (a race sets these): `fov` degrees added to the
 * view while it's set, and `jolt` (metres, decays by itself) a landing knock.
 */
export const camFx = { fov: 0, jolt: 0 }
export const driveHelp: { fn: ((v: VehicleSim, c: DriveControls) => DriveControls) | null } = { fn: null }

/**
 * The vehicle you could get into from (x, z, y), if any: nearest within its reach of the body.
 * Vertical reach is generous so you can swim down to one that sank in a pond.
 */
export function vehicleWithinReach(x: number, z: number, y = NaN): VehicleSim | null {
  let best: VehicleSim | null = null
  let bestD = Infinity
  for (const v of garage.sims) {
    // Someone else in the shared farm is driving it.
    if (v.remote) continue
    if (Math.abs(v.pos.y - y) > 6) continue
    const d = Math.hypot(v.pos.x - x, v.pos.z - z)
    const reach = v.spec.reach + 1.2
    if (d < reach && d < bestD) { best = v; bestD = d }
  }
  return best
}

/** Sunk, drowned or on its roof: it needs towing out rather than driving. */
export function isStranded(v: VehicleSim) {
  return v.flooded || v.waterDepth > 0.3 || v.stuck === 'flipped' || v.up.y < 0.35
}

/** A stranded vehicle you can see from the bank and could have towed out (E), within 18 m. */
export function strandedNear(x: number, z: number): VehicleSim | null {
  let best: VehicleSim | null = null
  let bestD = 18
  for (const v of garage.sims) {
    if (v === garage.driving || !isStranded(v)) continue
    const d = Math.hypot(v.pos.x - x, v.pos.z - z)
    if (d < bestD) { best = v; bestD = d }
  }
  return best
}
