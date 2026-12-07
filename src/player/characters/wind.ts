import * as THREE from 'three'
import { WIND } from '../../scene/natureModels'

/**
 * The wind at a spot on the farm, in m/s, on the same clock and gust rhythm as the swaying trees
 * (scene/natureModels addWind), so hair, capes and scarves lean the way the branches do.
 * When the environment thread exports a shared wind model, read it here: this is the only caller.
 */
export function windAt(x: number, z: number, out: THREE.Vector3) {
  const t = WIND.time.value
  const phase = t * 1.3 + x * 0.045 + z * 0.03
  const gust = 0.65 + 0.35 * Math.sin(t * 0.31 + x * 0.004)
  return out.set((Math.sin(phase) * 0.7 + 0.9) * 1.6 * gust, 0, Math.sin(phase * 1.37) * 0.8 * gust)
}

/** The clock the wind runs on (seconds). The forest advances it; the character viewer does it itself. */
export const windClock = WIND.time
