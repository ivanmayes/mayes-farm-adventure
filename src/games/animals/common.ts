/** Shared bits for the animal home games: where the ground is good, and turning into the animal at the start. */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../../terrain/heightmap'
import { waterLevelAt } from '../../world/water'
import { mulberry32 } from '../../world/geometry'

/** A dry spot no steeper than maxSlope within [rMin, rMax] of (x, z), or the centre if none turns up. */
export function spotNear(hm: Heightmap, x: number, z: number, rMin: number, rMax: number, rand: () => number, maxSlope = 24): [number, number] {
  for (let i = 0; i < 60; i++) {
    const a = rand() * Math.PI * 2, r = rMin + rand() * (rMax - rMin)
    const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r
    if (slopeDegrees(hm, px, pz, 1.5) > maxSlope) continue
    if (waterLevelAt(px, pz) > sampleHeight(hm, px, pz) - 0.05) continue
    return [px, pz]
  }
  return [x, z]
}

/** A seeded random per game round (a fresh seed unless one is given, as tests do). */
export const roundRandom = (seed = Date.now() & 0xffff) => mulberry32(seed)
