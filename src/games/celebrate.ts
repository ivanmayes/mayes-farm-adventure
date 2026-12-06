/**
 * Score-board celebrations: one call stacks every response a big moment gets,
 * scaled by how big it is (the Horsey Hustle recipe): a chime, a gold ring and
 * confetti at the player, a flash and a camera punch, praise text, and paper
 * confetti over the results card.
 *
 *   celebrate('best')     a new personal best
 *   celebrate('podium')   a new place in the family top 3
 *   celebrate('record')   a family record (first on the board)
 *   celebrate('pass')     passing the record holder mid-run ("New record!")
 *
 * World and screen effects go through the shared juice kit in fx.ts when it's
 * there (its owner is the whack-a-mole thread); the paper confetti and sound are ours.
 */
import { create } from 'zustand'
import * as fxKit from './fx'
import { sfx } from '../audio/sfx'
import { gameNow } from '../debug/clock'

export type Celebration = 'best' | 'podium' | 'record' | 'pass'

/** What the UI draws: paper confetti over the card while `at` is recent. */
export const useCelebration = create<{ kind: Celebration | null; at: number; n: number }>(() => ({ kind: null, at: 0, n: 0 }))

/** Where the player is, for world effects (Games.tsx sets it). */
let anchor: () => { x: number; y: number; z: number } | null = () => null
export function setCelebrationAnchor(fn: () => { x: number; y: number; z: number } | null) {
  anchor = fn
}

interface Juice {
  sparkles?: (x: number, y: number, z: number, n?: number, colour?: string, speed?: number) => void
  ring?: (x: number, y: number, z: number, radius: number, colour?: string) => void
  flash?: (strength: number, colour?: string) => void
  praise?: (text: string, intensity?: number, colour?: string) => void
  punchFov?: (deg: number) => void
  shake?: (metres: number) => void
}
const juice = () => (fxKit as unknown as { juice?: Juice }).juice

const SIZE: Record<Celebration, { ring: number; sparkles: number; flash: number; fov: number; cheer: 0 | 1 | 2; confetti: number; praise: string; colour: string }> = {
  best: { ring: 2, sparkles: 8, flash: 0.25, fov: 2, cheer: 0, confetti: 24, praise: 'New best!', colour: '#ffd27a' },
  podium: { ring: 2.6, sparkles: 12, flash: 0.35, fov: 3, cheer: 1, confetti: 40, praise: 'On the podium!', colour: '#ffd27a' },
  record: { ring: 3.4, sparkles: 18, flash: 0.55, fov: 5, cheer: 2, confetti: 80, praise: 'Farm record!', colour: '#ffcf3f' },
  pass: { ring: 3, sparkles: 14, flash: 0.45, fov: 4, cheer: 1, confetti: 0, praise: 'New record!', colour: '#ffcf3f' },
}
const CONFETTI_COLOURS = ['#ffcf3f', '#ff7a59', '#58c4a7', '#6aa8ff', '#f6f1e4', '#e05aa8']

export function celebrate(kind: Celebration, opts: { praise?: string; sound?: boolean } = {}) {
  const k = SIZE[kind]
  if (opts.sound !== false) sfx.cheer(k.cheer)
  const j = juice()
  const p = anchor()
  if (j && p) {
    j.ring?.(p.x, p.y + 0.1, p.z, k.ring, k.colour)
    for (const c of CONFETTI_COLOURS.slice(0, 3 + k.cheer)) j.sparkles?.(p.x, p.y + 1.2, p.z, Math.ceil(k.sparkles / 3), c, 2.5 + k.cheer)
  }
  j?.flash?.(k.flash, k.colour)
  j?.punchFov?.(k.fov)
  if (kind === 'pass') j?.praise?.(opts.praise ?? k.praise, 0.8, k.colour)
  if (k.confetti) useCelebration.setState((s) => ({ kind, at: gameNow(), n: s.n + 1 }))
}

/** Pieces of paper confetti for a celebration (the UI animates them). */
export function confettiPieces(kind: Celebration, seed: number) {
  const n = SIZE[kind].confetti
  let r = (seed * 9301 + 49297) % 233280
  const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280
  return Array.from({ length: n }, (_, i) => ({
    i,
    x: rnd() * 100,
    delay: rnd() * 0.5,
    dur: 1.6 + rnd() * 1.2,
    drift: (rnd() - 0.5) * 30,
    spin: (rnd() - 0.5) * 900,
    w: 6 + rnd() * 6,
    colour: CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
  }))
}
