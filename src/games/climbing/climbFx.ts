/**
 * Climbing's feel (Ivan's Horsey Hustle recipe): every move answers with a sound, a burst and a
 * camera nudge, scaled by how big the moment is. Camera kicks and FOV punches are applied by the
 * climbing camera in Player.tsx from `climbCam`; bursts use the shared fx pool (src/games/fx.ts).
 */
import * as THREE from 'three'
import { fx } from '../fx'
import { sfx } from '../../audio/sfx'

/** Camera impulses, decayed by Player.tsx's climbing camera each frame. */
export const climbCam = { kick: 0, fov: 0, seed: 0 }

export const kick = (k: number) => { climbCam.kick = Math.min(1, climbCam.kick + k); climbCam.seed = Math.random() * 100 }
export const punchFov = (deg: number) => { climbCam.fov = Math.max(climbCam.fov, deg) }

const CHALK = '#f3efe6'

/** A hand lands on a hold: a chalk puff and a tiny nudge, bigger for a big move. */
export function grabFx(p: THREE.Vector3, big = false) {
  fx.pop(p.x, p.y, p.z, CHALK, big ? 0.45 : 0.22)
  kick(big ? 0.14 : 0.035)
}

/** Feet scuff the rock. */
export const scuffFx = (p: THREE.Vector3) => fx.puff(p.x, p.y, p.z, 0.18)

/** A jump starts: the view widens. */
export function jumpFx() {
  punchFov(4)
  sfx.whoosh(0.45)
}

export function catchFx(p: THREE.Vector3) {
  fx.pop(p.x, p.y, p.z, '#ffd24a', 0.7)
  fx.pop(p.x, p.y, p.z, CHALK, 0.5)
  kick(0.22)
  sfx.thunk(0.6)
}

/** A loose block breaks: rubble down the face, a rumble and a shake. */
export function rockfallFx(p: THREE.Vector3, out: THREE.Vector3) {
  for (let i = 0; i < 4; i++) fx.puff(p.x + out.x * 0.3, p.y - i * 1.2, p.z + out.z * 0.3, 0.35 + i * 0.1)
  fx.pop(p.x, p.y, p.z, '#8c7a62', 0.8)
  kick(0.45)
  sfx.snap()
  sfx.thunk(0.9)
}

export function fallFx() {
  kick(0.3)
  punchFov(3)
  sfx.whoosh(0.8)
}

/** Height milestones: a chime that climbs with the height. */
export function heightFx(metres: number) {
  sfx.ding(Math.min(1, 0.25 + metres / 40))
}

/** Over the top: gold burst, a flash of chalk, the fanfare. */
export function topFx(p: THREE.Vector3) {
  fx.pop(p.x, p.y + 0.5, p.z, '#ffd24a', 1.4)
  fx.pop(p.x, p.y + 0.8, p.z, '#ffffff', 1.0)
  fx.ripple(p.x, p.y + 0.05, p.z, 1.6)
  punchFov(6)
  kick(0.3)
  sfx.fanfare()
}

/** Each frame: impulses die away. */
export function decayClimbCam(dt: number) {
  climbCam.kick *= Math.exp(-dt * 7)
  climbCam.fov *= Math.exp(-dt * 5)
  if (climbCam.kick < 0.002) climbCam.kick = 0
  if (climbCam.fov < 0.02) climbCam.fov = 0
}
