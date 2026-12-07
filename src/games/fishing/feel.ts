/**
 * Fishing's game feel, on the shared juice kit (src/games/fx.ts): what you see
 * and hear at each beat of a catch, so every moment lands.
 *
 *   cast lands   splash ring sized by the distance, water drops, "Nice cast! 14 m"
 *   bite         a sting, a camera punch-in, a ring round the bobber
 *   reeling      spray off the line, and a tremble from the bent rod as the line tightens
 *   catch        flash, sparkles round the fish, "2.4 lb bass!" (or "3 in a row!", or gold ring + "New biggest!")
 *   streak       catches in a row climb a pitch ladder; losing one starts it again
 *
 * fishing.ts calls these from its session events; nothing here changes the rules.
 */
import { juice, pitchLadder } from '../fx'
import { sfx } from '../../audio/sfx'
import type { Species } from './species'
import type { Outcome } from './session'

type P = { x: number; y: number; z: number }

const WATER = '#e6f6ff'
const GOLD = '#ffd23f'

/** Catches in a row (this outing). Losing a fish, a snap or a spooked bite ends it. */
export const streak = { n: 0, ladder: pitchLadder(8) }

/** Short spoken name: "bass", "catfish", "bluegill"; Old Whiskers keeps his. */
export function shortName(s: Species) {
  if (s.id === 'whiskers') return 'Old Whiskers'
  const last = s.name.split(' ').pop()!.toLowerCase()
  return last
}

/** The bobber hits the water `dist` metres out. */
export function feelCast(b: P, dist: number) {
  juice.ring(b.x, b.y + 0.02, b.z, 0.5 + dist * 0.05, WATER)
  juice.sparkles(b.x, b.y + 0.05, b.z, Math.round(4 + dist / 3), WATER, 1.2 + dist * 0.03)
  // Said big, mid-screen: the bobber is too far out for a callout over it to read.
  if (dist >= 10) juice.praise(`${dist >= 18 ? 'Long cast!' : 'Nice cast!'} ${Math.round(dist)} m`, Math.min(0.6, 0.2 + (dist - 10) * 0.03), WATER)
}

/** A fish takes it: the "!" pops (FishingView), with a sting and a punch-in. */
export function feelBite(b: P) {
  sfx.sting(0.8)
  juice.punchFov(4)
  juice.shake(0.02)
  juice.ring(b.x, b.y + 0.02, b.z, 0.9, '#fff3c4')
}

let spray = 0
/** Every frame of the fight: spray while you reel, and a tremble once the line is tight. */
export function feelReel(dt: number, b: P, reeling: boolean, tension: number, running: boolean) {
  if (!reeling && !running) return
  spray -= dt
  if (spray <= 0) {
    spray = running ? 0.07 : 0.14
    juice.sparkles(b.x, b.y + 0.05, b.z, running ? 3 : 2, WATER, running ? 1.6 : 1)
  }
  if (reeling && tension > 0.7) juice.shake(0.004 + (tension - 0.7) * 0.03)
}

/** The fish is in your hands (after the leap): the payoff. Returns the jingle's pitch. */
export function feelCatch(hold: P, feet: P, species: Species, weight: number, newBest: boolean): number {
  if (!species.scores) {
    // A boot or a turtle: a laugh, not a party (and it doesn't break the streak).
    juice.praise(`${species.name}!`, 0.3, '#fff6d8')
    return 1
  }
  streak.n++
  const pitch = streak.ladder.next()
  juice.flash(newBest ? 0.45 : 0.25, '#fff6d8')
  juice.sparkles(hold.x, hold.y, hold.z, newBest ? 18 : 10, GOLD, 1.6)
  // Said once, big: the best news wins (the card beside you has the details).
  if (newBest) {
    juice.ring(feet.x, feet.y + 0.05, feet.z, 2.2, GOLD)
    juice.praise('New biggest!', 0.8, GOLD)
  } else if (streak.n >= 3) juice.praise(`${streak.n} in a row!`, 0.4 + Math.min(0.4, streak.n * 0.05))
  else juice.praise(`${weight} lb ${shortName(species)}!`, 0.45)
  return pitch
}

/** The line ended: a lost or snapped fish breaks the streak. */
export function feelEnd(outcome: Outcome) {
  if (outcome === 'lost' || outcome === 'snapped' || outcome === 'spooked' || outcome === 'stolen') {
    if (streak.n >= 2) juice.praise('Streak over', 0.3, '#f0b8a8')
    streak.n = 0
    streak.ladder.miss()
  }
}
