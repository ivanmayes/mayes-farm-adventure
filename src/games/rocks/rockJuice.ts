/**
 * Rock game feel (the Gallop pass): every throw, skip, ring, can and splash
 * answers with a stack of sound, particles, camera and words, scaled by how
 * well it went. Fires in free play too, so the pond feels alive without a game.
 * Pure TypeScript on the shared kit in ../fx (juice, pitchLadder) and sfx.
 */
import * as THREE from 'three'
import { juice, pitchLadder } from '../fx'
import { sfx } from '../../audio/sfx'

const WATER = '#d8eef5'
const GOLD = '#ffd23f'

/** Rings in a row this throw, cans in a row: each one a note higher. */
const ringLadder = pitchLadder(8)
const canLadder = pitchLadder(10)

/** What the skip count says at a milestone (said once per throw, the biggest reached). */
export const SKIP_PRAISE: [number, string][] = [[20, 'Legend!'], [15, 'Pitter-patter!'], [10, 'Skipper!'], [5, 'Nice skips!']]
export const skipPraise = (skips: number) => SKIP_PRAISE.find(([n]) => skips >= n)?.[1] ?? null

/** Let go: a whoosh by power; a perfect flick sparkles at the hand and kicks the view a touch. */
export function releaseFeel(at: THREE.Vector3, power: number, perfect: boolean) {
  if (perfect && power >= 0.999) {
    juice.sparkles(at.x, at.y, at.z, 8, GOLD, 1.4)
    juice.punchFov(2)
  }
  ringLadder.miss()
}

/** A stone touches the water and hops: droplets, a ripple ring sized by speed. n = this skip's number. */
export function skipFeel(at: THREE.Vector3, n: number, speed: number) {
  const k = Math.min(1, speed / 15)
  juice.ring(at.x, at.y + 0.02, at.z, 0.4 + k * 0.8, '#ffffff')
  juice.sparkles(at.x, at.y + 0.05, at.z, 3 + Math.round(k * 4), WATER, 1 + k)
  if (n === 10 || n === 15 || n === 20) juice.shake(0.02)
}

/** Through a floating ring: gold burst, a chime that climbs if it's the second ring this throw. */
export function ringFeel(at: { x: number; y: number; z: number }) {
  juice.ring(at.x, at.y + 0.05, at.z, 1.8, GOLD)
  juice.sparkles(at.x, at.y + 0.2, at.z, 12, GOLD, 2)
  juice.popup(at.x, at.y + 0.6, at.z, '+3', 'ring', GOLD)
  sfx.chime(ringLadder.next(), true)
}

/** All the way across the pond. */
export function farFeel(at: { x: number; y: number; z: number }) {
  juice.ring(at.x, at.y + 0.05, at.z, 2.4, GOLD)
  juice.sparkles(at.x, at.y + 0.3, at.z, 18, GOLD, 2.5)
  juice.flash(0.35, '#fff3c4')
  juice.praise('All the way across!', 0.8, '#ffe27a')
  sfx.fanfare()
}

/** The stone has stopped: the count where it sank, and praise at a milestone. */
export function stoneDoneFeel(at: { x: number; y: number; z: number } | null, skips: number, far: boolean) {
  if (at && skips > 0) juice.popup(at.x, at.y + 0.5, at.z, `${skips}`, skips === 1 ? 'skip' : 'skips', '#ffffff')
  const p = skipPraise(skips)
  if (p && !far) juice.praise(p, Math.min(1, skips / 20))
}

/** Why a stone sank on the first touch, as a hint (Gallop: a miss gets a tip, not just "plunk"). */
export function plunkHint(cause: { steep: boolean; tiltOff: number; spin: number; power: number }): string {
  if (cause.power < 0.6) return 'Hold the throw until it\'s full'
  if (cause.steep) return 'Throw it flatter: aim lower'
  if (cause.tiltOff > 14) return 'Tilt it nearer 20°'
  if (cause.spin < 4) return 'Let go right when it\'s full'
  return 'Plunk! Try again'
}

/** A can goes down: clank climbing with the streak, bits, a kick; a skip shot gets the gold treatment. */
export function canFeel(at: THREE.Vector3, points: number, skipShot: boolean, hot: boolean) {
  const pitch = canLadder.next()
  sfx.clank(Math.min(1, 0.6 + pitch * 0.15))
  juice.sparkles(at.x, at.y + 0.15, at.z, 10, hot ? GOLD : '#e8e8e8', 2.2)
  juice.clods(at.x, at.y + 0.1, at.z, 5, '#c8372d', 1.6)
  juice.shake(0.04)
  juice.popup(at.x, at.y + 0.6, at.z, `+${points}`, skipShot ? 'skip shot!' : hot ? 'hot hand' : '', skipShot || hot ? GOLD : '#ffffff')
  if (skipShot) {
    juice.ring(at.x, at.y, at.z, 1.4, GOLD)
    juice.punchFov(3)
    juice.praise('Skip shot!', 0.7, '#ffe27a')
  }
}
export const canMiss = () => canLadder.miss()

/** Points for one splash: up to 10 for size, up to 20 for landing by the buoy (nothing past 3.3 m). */
export const splashPoints = (size: number, buoyDist: number) => Math.round(size * 10 + Math.max(0, 20 - buoyDist * 6))

/** A big rock lands: a fountain of water sized by the splash, a thump in the camera, the score where it fell. */
export function splashFeel(at: THREE.Vector3, size: number, buoyDist: number, points: number) {
  juice.clods(at.x, at.y + 0.1, at.z, 10 + Math.round(size * 14), WATER, 2.2 + size * 2)
  juice.ring(at.x, at.y + 0.03, at.z, 1.2 + size * 2, '#ffffff')
  juice.shake(0.03 + size * 0.06)
  juice.popup(at.x, at.y + 1, at.z, `+${points}`, buoyDist < 1 ? 'bullseye!' : `${buoyDist.toFixed(1)} m from the buoy`, buoyDist < 1 ? GOLD : '#ffffff')
  if (buoyDist < 1) {
    juice.ring(at.x, at.y + 0.05, at.z, 2.6, GOLD)
    juice.praise('Bullseye!', 0.8, '#ffe27a')
    sfx.chime(1.5, true)
  } else if (points >= 25) {
    juice.flash(0.25, '#e8f6ff')
    juice.praise('Kersploosh!', 0.6)
  }
}
