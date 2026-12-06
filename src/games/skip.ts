/**
 * How a thrown flat stone meets the water, after Bocquet and Clanet's skipping
 * experiments: it skips best when tilted about 20 degrees to the water, coming in
 * shallow and spinning. Each skip keeps most of the forward speed, trades the dive
 * for a smaller hop and loses some spin; once the spin is low the tilt wobbles,
 * which ends the run. Pure functions, so tests and the projectile code share them.
 *
 *   const r = skipModel({ vh: 12, vy: -3, stone })   // r.skip, r.vy, r.keep
 */

/** What a skipping stone carries through its flight (projectiles.ts `skipper`). */
export interface Skipper {
  /** Tilt of the stone's face to the water, degrees (best ~20). */
  tilt: number
  /** Spin, revolutions per second (12 = a perfect flick). */
  spin: number
  /** Steepest entry (degrees below horizontal) that can still skip. */
  window: number
  /** 1 flat skimmer, ~0.55 a round chunk, 0 a big rock (never skips). */
  shape: number
}

export const BEST_TILT = 20
export const MAX_SPIN = 12

/** 0..1: how well the tilt and shape suit a skip. */
export const skipQuality = (s: Skipper) => Math.exp(-(((s.tilt - BEST_TILT) / 14) ** 2)) * s.shape

export interface SkipResult {
  skip: boolean
  /** Upward speed after the skip, m/s. */
  vy: number
  /** Fraction of the horizontal speed kept. */
  keep: number
}

/**
 * The stone touches the water with horizontal speed `vh` and vertical speed `vy`
 * (negative, going down). Mutates `s` (spin decays, tilt wobbles) when it skips.
 * `rand` returns 0..1 (seeded in tests).
 */
export function skipModel(vh: number, vy: number, s: Skipper, rand: () => number = Math.random): SkipResult {
  const entry = (Math.atan2(-vy, vh) * 180) / Math.PI
  const q = skipQuality(s)
  if (!(s.shape > 0 && vh > 2.2 && entry < s.window && q > 0.15 && s.spin > 1.5)) return { skip: false, vy: 0, keep: 0 }
  const spinF = Math.min(1, s.spin / 6)
  // A poor shape or tilt both bounces lower and drags more, so a round chunk dies in a couple of hops.
  const up = Math.max(-vy * 0.5 * q * q, 0.11 * vh * q * q * spinF)
  s.spin *= 0.9
  if (s.spin < 4) s.tilt += (rand() - 0.5) * 12
  return { skip: true, vy: up, keep: 0.7 + 0.24 * q }
}

/**
 * Spin from how the throw was let go: `overHold` is how long fire stayed held
 * after the charge filled (aim.ts), `power` the charge 0..1. Letting go within
 * a quarter second of full is a perfect flick; holding on longer loses it;
 * letting go early throws softer with a medium flick.
 */
export function spinFromRelease(overHold: number, power: number): number {
  if (power < 0.999) return 5 + 5 * power
  if (overHold <= 0.25) return MAX_SPIN
  return Math.max(2, MAX_SPIN - (overHold - 0.25) * 20)
}

/** Words for the release, shown after a throw. */
export function releaseWord(overHold: number, power: number): string {
  if (power < 0.999) return 'soft'
  return overHold <= 0.25 ? 'perfect flick' : overHold <= 0.5 ? 'late' : 'way late'
}
