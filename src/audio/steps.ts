/**
 * Recorded footsteps (Kenney Impact Sounds, CC0) by surface. sfx.step(surface, k)
 * tries these first and falls back to its synthesized step while they load, or for
 * surfaces with no recording (water, mud).
 *
 *   stepSample('gravel', 0.6, dest)   true if it played
 *
 * Surfaces: the ground's own (grass, gravel, dirt, mud, water) plus what a collider
 * under you is made of (physics/colliders.ts colliderSurface: wood, stone, hay).
 */
import { playSample, type SampleName } from './samples'

export type StepSurface = 'grass' | 'gravel' | 'dirt' | 'mud' | 'water' | 'wood' | 'stone' | 'hay' | 'snow'

/** Which recording, how loud, and at what pitch, per surface. */
const STEP: Partial<Record<StepSurface, { name: SampleName; gain: number; rate: number }>> = {
  grass: { name: 'step-grass', gain: 0.5, rate: 1 },
  hay: { name: 'step-grass', gain: 0.55, rate: 0.85 },
  dirt: { name: 'step-grass', gain: 0.45, rate: 0.75 },
  gravel: { name: 'step-gravel', gain: 0.4, rate: 1.05 },
  snow: { name: 'step-gravel', gain: 0.4, rate: 0.85 },
  wood: { name: 'step-wood', gain: 0.45, rate: 1 },
  stone: { name: 'step-stone', gain: 0.5, rate: 1 },
}

/** Footsteps played, by surface (tests read this). */
export const stepLog: StepSurface[] = []

/** k 0..1: how hard the foot comes down (sprinting louder, crouching soft). */
export function stepSample(surface: StepSurface, k: number, dest: AudioNode): boolean {
  stepLog.push(surface)
  if (stepLog.length > 50) stepLog.shift()
  const s = STEP[surface]
  if (!s) return false
  return playSample(s.name, { gain: s.gain * (0.45 + 0.55 * Math.max(0, Math.min(1, k))), rate: s.rate, jitter: 0.07, dest })
}
