/**
 * Drops into the ripple simulation on the water around the player (scene/waterRipples.ts).
 * Pure data, so anything can poke the water: fx.splash / fx.ripple do it for every game, the
 * player's wading and swimming do it from the simulation itself.
 *   rippleDrop(x, z, 0.6)          a stone plopping in
 *   rippleDrop(x, z, 1, 0.8)       a big splash, wider
 */
export interface RippleDrop {
  x: number
  z: number
  /** 0..1-ish: how hard it hits. */
  strength: number
  /** Metres. */
  radius: number
}

const MAX = 16
export const rippleDrops: RippleDrop[] = []

export function rippleDrop(x: number, z: number, strength = 0.5, radius = 0.35) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return
  if (rippleDrops.length >= MAX) rippleDrops.shift()
  rippleDrops.push({ x, z, strength, radius })
}
