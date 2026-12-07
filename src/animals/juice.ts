/**
 * The animals' movement juice, on the shared kit (games/fx.ts juice.*):
 * dust on every footfall and turf clods at a gallop, a burst on each jump and a
 * landing thud scaled by the fall, plus one signature burst per animal:
 *   fox     pounce lands in a ring of flung grass
 *   eagle   dive leaves a streak of feathers; each flap a puff of air
 *   horse   clods fly at a gallop
 *   bull    every buck kicks the camera and sprays dirt
 *   bear    a heavy landing shakes the ground
 * Numbers follow the Horsey Hustle recipe: 2-3 dust a stride, 8 dust + 6 clods on
 * a jump, 12-18 dust + 6-12 clods on a landing.
 */
import { juice } from '../games/fx'
import { onGameEvent } from '../games/events'
import { eagleFlight } from './eagle'
import type { AvatarFrame } from './AnimalAvatar'

const DUST = '#cdb894'
const TURF = '#5a4326'
const GRASS = '#6d8f3a'

/** Fall speed just before the last landing, m/s (set every frame). */
let fallSpeed = 0, wasAir = false, trail = 0
let last: AvatarFrame | null = null

let started = false
export function startAnimalJuice(): () => void {
  if (started) return () => {}
  started = true
  const offs = [
    onGameEvent('animal:jump', ({ id, x, z }) => {
      const y = last?.pos.y ?? 0
      if (id === 'eagle' || id === 'snake') return
      juice.clods(x, y + 0.05, z, 8, DUST, 1.2)
      juice.clods(x, y + 0.05, z, id === 'fox' ? 3 : 6, TURF, 2)
      if (id === 'bull') {
        juice.shake(0.06)
        juice.clods(x, y + 0.1, z, 10, TURF, 2.6)
      }
    }),
    onGameEvent('animal:land', ({ id, x, z }) => {
      const y = last?.pos.y ?? 0
      if (id === 'eagle' || id === 'snake') return
      const k = Math.min(1, fallSpeed / 9)
      juice.clods(x, y + 0.05, z, Math.round(12 + 6 * k), DUST, 1.1 + k)
      juice.clods(x, y + 0.05, z, Math.round(6 + 6 * k), TURF, 1.6 + k)
      if (id === 'fox') {
        // The pounce: grass flung out in a ring.
        juice.ring(x, y + 0.05, z, 1.2, '#e8f0c0')
        juice.clods(x, y + 0.1, z, 10, GRASS, 2.2)
      } else juice.ring(x, y + 0.05, z, 0.8 + k, '#f2e6c8')
      juice.shake((id === 'bear' || id === 'bull' || id === 'horse' ? 0.05 : 0.02) * (0.4 + k))
    }),
  ]
  return () => {
    offs.forEach((off) => off())
    started = false
  }
}

/** A footfall (sounds.ts keeps the stride): dust, and turf at a gallop. */
export function footfallJuice(f: AvatarFrame) {
  const y = f.pos.y + 0.05
  juice.clods(f.pos.x, y, f.pos.z, f.speed > 6 ? 3 : 2, DUST, 0.6 + f.speed * 0.05)
  if (f.speed > 8) juice.clods(f.pos.x, y, f.pos.z, 1 + Math.round(Math.random()), TURF, 1.4 + f.speed * 0.06)
}

/**
 * How the body moves this frame, for the lean into turns (AnimalAvatar) and the
 * camera's roll and speed FOV (Player). yawRate is rad/s, left turns positive.
 */
export const animalMotion = { yawRate: 0, lean: 0, roll: 0, fov: 0, fovAdded: 0 }
let lastFacing: number | null = null

/** Most body lean into a turn, radians (about 10 degrees), and camera roll (2.5 degrees). */
const MAX_LEAN = 0.18, MAX_ROLL = 0.045
/** Extra FOV at full gallop, degrees. */
const SPEED_FOV = 6
/** Sharp eyes: FOV change, degrees (narrower = zoomed in). */
const EAGLE_ZOOM = -22

/** Every frame while you're an animal. */
export function animalJuice(dt: number, f: AvatarFrame | null) {
  const m = animalMotion
  if (!f) {
    lastFacing = null
    m.yawRate = 0
    m.lean *= Math.exp(-8 * dt)
    m.roll *= Math.exp(-8 * dt)
    m.fov *= Math.exp(-4 * dt)
    return
  }
  if (lastFacing !== null && dt > 0) {
    const d = Math.atan2(Math.sin(f.facing - lastFacing), Math.cos(f.facing - lastFacing))
    m.yawRate += (d / dt - m.yawRate) * (1 - Math.exp(-12 * dt))
  }
  lastFacing = f.facing
  const ground = f.grounded && !f.swimming && f.id !== 'snake' && f.id !== 'eagle'
  // Lean into the turn: more the faster you go (a horse hauling round a barrel).
  const lean = ground ? clamp(-m.yawRate * f.speed * 0.025, MAX_LEAN) : 0
  m.lean += (lean - m.lean) * (1 - Math.exp(-8 * dt))
  const roll = ground && f.speed > 3 ? clamp(m.yawRate * f.speed * 0.006, MAX_ROLL) : 0
  m.roll += (roll - m.roll) * (1 - Math.exp(-5 * dt))
  // Wider view at speed: a gallop or a dive.
  const fast = f.id === 'eagle' ? (f.speed - 12) / 14 : (f.speed - 5) / 5
  // Sharp eyes: the eagle's view zooms in while the sense lasts.
  const fov = f.id === 'eagle' && f.sensing ? EAGLE_ZOOM : SPEED_FOV * Math.min(1, Math.max(0, fast))
  m.fov += (fov - m.fov) * (1 - Math.exp(-3 * dt))
  last = f
  const air = !f.grounded && !f.swimming
  if (air) fallSpeed = Math.max(0, -f.vy)
  else if (!wasAir) fallSpeed = 0
  wasAir = air
  if (f.id === 'eagle' && f.wings === 'dive' && f.speed > 14) {
    // Speed streaks: white feathers peeling off behind the dive.
    trail -= dt
    if (trail <= 0) {
      trail = 0.04
      juice.sparkles(f.pos.x - Math.sin(f.facing) * 0.6, f.pos.y + 0.3, f.pos.z - Math.cos(f.facing) * 0.6, 2, '#f4f1e8', 0.6)
    }
  } else if (f.id === 'eagle' && eagleFlight.flapT > 0.33) {
    juice.sparkles(f.pos.x, f.pos.y + 0.2, f.pos.z, 1, '#ffffff', 1.2)
  }
}

const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v))
