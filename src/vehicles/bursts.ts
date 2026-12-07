import type { Surface } from './sim'

/**
 * One-off bursts asked for by driving moments (feel.ts):
 *   ring    dust pushed out in a ring (a landing)
 *   arc     dirt thrown sideways off a powerslide (vx, vz: the throw)
 *   column  a tall splash of water (hitting water fast)
 */
export interface Burst { kind: 'ring' | 'arc' | 'column'; x: number; y: number; z: number; vx: number; vz: number; n: number; surface: Surface; size?: number }
/** Drained each frame by VehicleEffects.tsx. */
export const bursts: Burst[] = []
export function fxBurst(b: Burst) {
  if (bursts.length < 32) bursts.push(b)
}

