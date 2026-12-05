import type { VehicleSim } from './sim'

/** The live vehicles and the one you're driving, for code outside the Vehicles component. */
export const garage: { sims: VehicleSim[]; driving: VehicleSim | null } = { sims: [], driving: null }

/** The vehicle you could get into from (x, z), if any: nearest within its reach of the body. */
export function vehicleWithinReach(x: number, z: number): VehicleSim | null {
  let best: VehicleSim | null = null
  let bestD = Infinity
  for (const v of garage.sims) {
    const d = Math.hypot(v.pos.x - x, v.pos.z - z)
    const reach = v.spec.reach + 1.2
    if (d < reach && d < bestD) { best = v; bestD = d }
  }
  return best
}
