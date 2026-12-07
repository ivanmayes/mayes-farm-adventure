/**
 * Climbing's feel (Ivan's Horsey Hustle recipe): every move answers with a sound, a burst and a
 * camera nudge together, scaled by how big the moment is. Built on the shared juice kit
 * (src/games/fx.ts); the climbing camera in Player.tsx applies its shake, JuiceView its FOV punch.
 */
import * as THREE from 'three'
import { fx, juice, pitchLadder } from '../fx'
import { sfx } from '../../audio/sfx'

const CHALK = '#f3efe6'
const GOLD = '#ffd23f'

/** Clean moves in a row climb a chime ladder; a fall drops it. */
export const moveLadder = pitchLadder(12)

/** A hand lands on a hold: a chalk puff and a tiny nudge, bigger for a ledge or a fossil. */
export function grabFx(p: THREE.Vector3, big = false) {
  sfx.hold(moveLadder.next())
  juice.clods(p.x, p.y, p.z, big ? 7 : 4, CHALK, big ? 1.1 : 0.7)
  if (big) fx.puff(p.x, p.y, p.z, 0.25)
  juice.shake(big ? 0.035 : 0.012)
}

/** A jump starts: the view widens. */
export function jumpFx() {
  juice.punchFov(4)
  sfx.whoosh(0.45)
}

export function catchFx(p: THREE.Vector3) {
  juice.sparkles(p.x, p.y, p.z, 12, GOLD, 2.2)
  juice.clods(p.x, p.y, p.z, 8, CHALK, 1.2)
  juice.shake(0.06)
  juice.praise('Caught it!', 0.6)
  sfx.thunk(0.6)
}

/** A loose block breaks: rubble down the face, a rumble and a shake. */
export function rockfallFx(p: THREE.Vector3, out: THREE.Vector3) {
  juice.clods(p.x + out.x * 0.3, p.y, p.z + out.z * 0.3, 16, '#8c7a62', 2.4)
  for (let i = 0; i < 3; i++) fx.puff(p.x + out.x * 0.4, p.y - i * 1.5, p.z + out.z * 0.4, 0.35 + i * 0.12)
  juice.shake(0.12)
  juice.flash(0.2, '#c8b8a0')
  sfx.snap()
  sfx.thunk(0.9)
}

export function fallFx() {
  juice.shake(0.08)
  juice.punchFov(3)
  moveLadder.miss()
  sfx.whoosh(0.8)
}

/** Height milestones: a chime that climbs with the height, and the number on the rock. */
export function heightFx(p: THREE.Vector3, metres: number) {
  juice.popup(p.x, p.y + 0.4, p.z, `${metres} m!`, '', '#fff3c4')
  juice.sparkles(p.x, p.y, p.z, 6, '#fff3c4', 1.4)
  sfx.chime(2 ** (Math.min(24, metres) / 12 * 0.5))
}

/** A streak milestone: praise and a chime on the ladder. */
export function streakFx(text: string) {
  juice.praise(text, 0.55)
  sfx.chime(Math.min(2, 0.9 + moveLadder.step / 30))
}

/** Over the top: gold burst, a flash, the fanfare. */
export function topFx(p: THREE.Vector3) {
  juice.sparkles(p.x, p.y + 0.5, p.z, 24, GOLD, 3)
  juice.ring(p.x, p.y + 0.05, p.z, 2.4, GOLD)
  juice.flash(0.5, '#fff3c4')
  juice.punchFov(6)
  juice.shake(0.05)
  juice.praise('Top out!', 1, GOLD)
  sfx.fanfare()
}
