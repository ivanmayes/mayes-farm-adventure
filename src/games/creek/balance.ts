/**
 * Cross the Creek: the balance model, with no 3D in it. Standing on a stone you're a little
 * upside-down pendulum: the lean (`th`, -1 full left .. +1 full right) grows if you leave it,
 * each kind of stone shoves it about, and LB / RB push your weight back. Past 1 you windmill
 * your arms for a moment: hold the other side and you save it, or you topple in.
 *
 * Levels (the activity's difficulty, see docs/mini-games.md):
 * - little: the lean pulls itself half way back, stones shove half as hard, a long save window.
 * - walker: a light pull back; wet, mossy and tippy stones.
 * - master: no help, stones shove harder, the current gusts, and sinking stones.
 */

export type CreekLevel = 'little' | 'walker' | 'master'
export type StoneKind = 'rock' | 'dry' | 'wet' | 'moss' | 'tippy' | 'sink'

export interface StoneInfo {
  /** What the HUD calls it under the meter. */
  name: string
  /** How hard it shoves your lean about, 0..1. */
  slip: number
}
export const STONES: Record<StoneKind, StoneInfo> = {
  rock: { name: 'big rock · safe', slip: 0.08 },
  dry: { name: 'dry stone', slip: 0.3 },
  wet: { name: 'wet stone · slippery', slip: 0.52 },
  moss: { name: 'mossy stone · very slippery', slip: 0.78 },
  tippy: { name: 'tippy stone · it rocks', slip: 0.42 },
  sink: { name: 'sinking stone · keep moving', slip: 0.4 },
}

export interface LevelTuning {
  /** Pulls the lean back toward the middle (per second squared, per unit of lean). */
  assist: number
  /** Scales every stone's shove. */
  slip: number
  /** Seconds of windmilling before you fall. */
  saveWindow: number
  /** The current gusts across the creek. */
  current: boolean
  /** A fall puts you straight back on the checkpoint (no swim). */
  pop: boolean
  /** Longest ordinary hop and long jump, metres. */
  hop: number
  longJump: number
  /** Crawdads take a second off the clock. */
  crawdadBonus: number
}
export const LEVELS: Record<CreekLevel, LevelTuning> = {
  little: { assist: 3.6, slip: 0.5, saveWindow: 0.9, current: false, pop: true, hop: 1.75, longJump: 2.6, crawdadBonus: 0 },
  walker: { assist: 0.5, slip: 1.15, saveWindow: 0.55, current: false, pop: false, hop: 1.9, longJump: 2.9, crawdadBonus: 1 },
  master: { assist: 0, slip: 1.6, saveWindow: 0.36, current: true, pop: false, hop: 1.9, longJump: 3.0, crawdadBonus: 1 },
}

/** The pendulum: how fast a lean grows on its own, damping, and how hard a bumper pushes. */
export const TIP = 3
export const DAMP = 1.6
export const PUSH = 6.5
/** Too wobbly to take off cleanly: a hop from past this is a belly flop. */
export const FLOP_AT = 0.78
/** Hold the other bumper this long while windmilling and you save it. */
export const SAVE_HOLD = 0.16
/** Where the needle is green / yellow (the HUD's bands). */
export const GREEN = 0.4
export const YELLOW = 0.75

export interface Balance {
  th: number
  w: number
  /** The stone's slow random shove (a smoothed random walk). */
  noise: number
  /** Seconds windmilling, or -1 when steady. */
  wind: number
  /** Seconds the saving bumper has been held this windmill. */
  saveHeld: number
}
export const newBalance = (): Balance => ({ th: 0, w: 0, noise: 0, wind: -1, saveHeld: 0 })

export interface BalanceInput {
  /** -1 (LB / Q held) .. +1 (RB / E held); both cancel. */
  lean: number
  /** Crouching low (C, pad X): stones shove you about half as hard. */
  crouch: boolean
}

export interface BalanceWorld {
  kind: StoneKind
  level: CreekLevel
  /** Clock for the tippy stone's rocking, seconds. */
  t: number
  /** A gust of current pushing sideways this frame: -1..1 (master), 0 otherwise. */
  gust: number
  rand: () => number
}

export type BalanceResult = 'ok' | 'windmill' | 'saved' | 'fall'

/** How a tippy stone rocks under you: its tilt (radians) at time t. */
export const tippyTilt = (t: number) => Math.sin(t * 4.2) * 0.1

/** One step of standing on a stone. */
export function stepBalance(b: Balance, dt: number, inp: BalanceInput, w: BalanceWorld): BalanceResult {
  const L = LEVELS[w.level]
  const slip = STONES[w.kind].slip * L.slip * (inp.crouch ? 0.55 : 1)
  if (b.wind >= 0) {
    // Windmilling: hold the other side to get it back.
    b.wind += dt
    if (inp.lean !== 0 && Math.sign(inp.lean) === -Math.sign(b.th)) b.saveHeld += dt
    if (b.saveHeld >= SAVE_HOLD) {
      const side = Math.sign(b.th)
      b.th = side * 0.8
      b.w = -side * 1.0
      b.wind = -1
      b.saveHeld = 0
      return 'saved'
    }
    if (b.wind > L.saveWindow) return 'fall'
    return 'windmill'
  }
  // A smoothed random shove (about 1.5 at its typical size, changing over ~0.7 s), the same at any frame rate.
  b.noise += (w.rand() - 0.5) * 9 * Math.sqrt(dt) - b.noise * 1.5 * dt
  let acc = TIP * b.th + b.noise * slip * 2 - L.assist * b.th - DAMP * b.w + inp.lean * PUSH
  if (w.kind === 'tippy') acc += Math.sin(w.t * 4.2) * 1.5 * L.slip
  acc += w.gust * 2.2
  b.w += acc * dt
  b.th += b.w * dt
  if (Math.abs(b.th) >= 1) {
    b.th = Math.sign(b.th)
    b.w = 0
    b.wind = 0
    b.saveHeld = 0
    return 'windmill'
  }
  return 'ok'
}

/**
 * Landing on a stone: off centre by `err` metres on a stone of radius `r` gives a wobble,
 * harder on slippery stones. Returns how clean it was, 0 (dead centre) .. 1 (the edge).
 */
export function landOn(b: Balance, err: number, side: number, r: number, kind: StoneKind, level: CreekLevel) {
  const off = Math.min(1, Math.abs(err) / Math.max(0.2, r))
  const slip = Math.max(0.25, STONES[kind].slip) * LEVELS[level].slip
  b.w += side * off * 4.2 * slip + b.th * 0.6
  b.wind = -1
  b.saveHeld = 0
  return off
}

/** The quarter of a second after a fall or at the start: no lean at all. */
export function steady(b: Balance) {
  b.th = b.w = b.noise = 0
  b.wind = -1
  b.saveHeld = 0
}

/**
 * A good player's thumbs, for the headless check and the dogfood bot: lean against the tip
 * and how fast it's going, as button presses (so -1, 0 or 1), with a reaction delay handled
 * by the caller. `skill` 1 is quick and tidy; lower presses later and wider.
 */
export function botLean(b: Balance, skill = 1): number {
  if (b.wind >= 0) return -Math.sign(b.th)
  const want = -(b.th * 1.8 + b.w * 0.55)
  const dead = 0.12 + (1 - skill) * 0.45
  return Math.abs(want) < dead ? 0 : Math.sign(want)
}
