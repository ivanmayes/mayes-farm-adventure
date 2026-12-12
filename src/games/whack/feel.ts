/**
 * Garden Guard's game feel: what whack.ts saw happen this frame, for the
 * scene to show (dirt clods, score pop-ups, shockwave rings, hit-stop, the
 * carrot tug). Kept apart from the rules so the rules stay pure and testable.
 */
import type { MoleKind } from './rules'

export type FeelEvent =
  | { kind: 'bonk'; hole: number; points: number; moleKind: MoleKind; combo: number }
  | { kind: 'clank' | 'cat' | 'pop' | 'dust'; hole: number }
  | { kind: 'steal'; hole: number; carrot: number }
  | { kind: 'slam' | 'whiff' }

export const feel = {
  /** Waiting for the scene's next frame. */
  queue: [] as FeelEvent[],
  /** Seconds left of the hit-stop: the bonked mole and the mallet hold still. */
  hitStop: 0,
  /** In the last seconds of the round: mounds rumble. */
  rush: false,
  /** Counts for tests (Playwright reads them through whackState). */
  shown: { tugs: 0 },
}

export function pushFeel(e: FeelEvent) {
  feel.queue.push(e)
  if (feel.queue.length > 40) feel.queue.shift()
}

/**
 * The mallet's swing, as the arm angle about the hand (radians; 0 = handle
 * straight up, + = tipping forward over the target), `t` seconds into a
 * swing of `time` seconds that lands at `hitAt`. A quick lift behind the
 * shoulder, a whip down that speeds up into the mole and lands exactly at
 * hitAt with the flat face down, a little bounce off it, then an easy
 * return to the carry pose. Every piece joins the next with no jump.
 */
export const MALLET = { rest: 0.35, back: -1.2, impact: 1.95, recoil: 0.4, minImpact: 1.6, maxImpact: 2.7 }
/** `impact`: the angle that puts the head on the mole from where the hand is (see malletImpact). */
export function malletAngle(t: number, time: number, hitAt: number, impact: number = MALLET.impact) {
  const recoil = impact - MALLET.recoil
  const lift = hitAt * 0.5
  const bounce = hitAt + 0.07
  const lerp = (a: number, b: number, k: number) => a + (b - a) * Math.min(1, Math.max(0, k))
  if (t <= 0) return MALLET.rest
  if (t < lift) { const k = t / lift; return lerp(MALLET.rest, MALLET.back, 1 - (1 - k) * (1 - k)) } // ease out
  if (t < hitAt) { const k = (t - lift) / (hitAt - lift); return lerp(MALLET.back, impact, k * k) } // ease in: fastest at the bonk
  if (t < bounce) { const k = (t - hitAt) / (bounce - hitAt); return lerp(impact, recoil, 1 - (1 - k) * (1 - k)) }
  if (t < time) { const k = (t - bounce) / (time - bounce); return lerp(recoil, MALLET.rest, k * k * (3 - 2 * k)) } // smoothstep home
  return MALLET.rest
}

/**
 * The arm angle that points the mallet from the hand at a spot `ahead` metres
 * in front and `drop` metres below the hand (the top of a mole), so the face
 * lands on it however high the swing clip holds the hand.
 */
export function malletImpact(ahead: number, drop: number) {
  return Math.min(MALLET.maxImpact, Math.max(MALLET.minImpact, Math.atan2(ahead, drop)))
}
