import type { VehicleSim } from './sim'

/** The live vehicles and the one you're driving, for code outside the Vehicles component. */
export const garage: { sims: VehicleSim[]; driving: VehicleSim | null } = { sims: [], driving: null }

/**
 * The vehicle you could get into from (x, z, y), if any: nearest within its reach of the body.
 * Vertical reach is generous so you can swim down to one that sank in a pond.
 */
export function vehicleWithinReach(x: number, z: number, y = NaN): VehicleSim | null {
  let best: VehicleSim | null = null
  let bestD = Infinity
  for (const v of garage.sims) {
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
