import * as THREE from 'three'
import { WIND } from '../../scene/natureModels'
import { windAt as farmWind } from '../../world/wind'

/**
 * The wind at a spot on the farm, in m/s: the shared farm wind (world/wind.ts), the same one that
 * sways the grass and trees and rolls gust fronts across the fields, so hair, capes and scarves lean
 * the way the branches do and lift as each gust goes by.
 */
export function windAt(x: number, z: number, out: THREE.Vector3) {
  const w = farmWind(x, z)
  // A little flutter on top of the steady push, so cloth never hangs dead still.
  const t = WIND.time.value
  const flutter = Math.sin(t * 2.3 + x * 0.3) * 0.25 * (0.5 + w.gust)
  return out.set(w.x * (1 + flutter), 0, w.z * (1 - flutter))
}

/** The clock the wind runs on (seconds). The forest advances it; the character viewer does it itself. */
export const windClock = WIND.time
