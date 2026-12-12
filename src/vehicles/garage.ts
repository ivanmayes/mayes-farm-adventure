import type { Drivetrain } from './drivetrain'
import type { DriveControls, VehicleSim } from './sim'

/**
 * The live vehicles, the one you're driving and its pretend gearbox (engine sound,
 * rev counter, exhaust puffs), for code outside the Vehicles component.
 */
export const garage: { sims: VehicleSim[]; driving: VehicleSim | null; drivetrain: Drivetrain | null } = { sims: [], driving: null, drivetrain: null }

/** A game can help the driver (a race on Easy: gas and steering): it gets the pedals and wheel and returns new ones. */
/**
 * Extra camera feel for the chase camera (a race sets these): `fov` degrees added to the
 * view while it's set, and `jolt` (metres, decays by itself) a landing knock.
 */
export const camFx = { fov: 0, jolt: 0 }

/** Shared-farm hook: moves vehicles other people drive before they are drawn (src/net/remoteVehicles.ts). */
export const vehicleHooks: { beforeDraw: ((elapsed: number) => void) | null } = { beforeDraw: null }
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
