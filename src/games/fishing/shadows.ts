/**
 * Fish you can see: dark shapes cruising just under a pond's surface. While
 * the bobber floats, one of them is the fish that will bite: in the last
 * seconds before the bite it swims up to the bobber, noses it on a nibble,
 * and is right under it when the bobber dunks. Pure logic (FishingView draws
 * them; check:fishing tests them).
 *
 *   const sh = newShadows(pond, 4, rng)
 *   stepShadows(sh, dt, { pond, bobber, untilBite, rng })   // sh.fish[i].x/z/heading
 */
import type { Rng } from './species'

export interface PondShape { center: [number, number]; radius: [number, number]; rotation?: number }
export interface Shadow { x: number; z: number; heading: number; speed: number; size: number; tx: number; tz: number; retarget: number }
export interface Shadows { pond: PondShape; fish: Shadow[]; /** Index of the fish heading for the bobber, or -1. */ taker: number }

/** Seconds before the bite when the taker starts swimming to the bobber. */
export const APPROACH_TIME = 2.2

const inside = (p: PondShape, x: number, z: number, margin = 0.75) => {
  const rot = p.rotation ?? 0
  const ox = x - p.center[0], oz = z - p.center[1]
  const lx = ox * Math.cos(rot) - oz * Math.sin(rot)
  const lz = ox * Math.sin(rot) + oz * Math.cos(rot)
  return Math.hypot(lx / p.radius[0], lz / p.radius[1]) < margin
}

function randomSpot(p: PondShape, rng: Rng): [number, number] {
  for (let i = 0; i < 20; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 0.7
    const x = p.center[0] + Math.cos(a) * p.radius[0] * r, z = p.center[1] + Math.sin(a) * p.radius[1] * r
    if (inside(p, x, z)) return [x, z]
  }
  return [p.center[0], p.center[1]]
}

export function newShadows(pond: PondShape, count: number, rng: Rng): Shadows {
  const fish: Shadow[] = []
  for (let i = 0; i < count; i++) {
    const [x, z] = randomSpot(pond, rng)
    const [tx, tz] = randomSpot(pond, rng)
    fish.push({ x, z, heading: rng() * Math.PI * 2, speed: 0.4, size: 0.25 + rng() * 0.25, tx, tz, retarget: 2 + rng() * 4 })
  }
  return { pond, fish, taker: -1 }
}

export interface ShadowStep {
  /** Where the bobber floats, or null (no line in this pond). */
  bobber: { x: number; z: number } | null
  /** Seconds until the bite (Infinity when nothing is coming). */
  untilBite: number
  /** A fish on the line: the taker stays hidden (the hooked fish is drawn instead). */
  hooked: boolean
  rng: Rng
}

export function stepShadows(sh: Shadows, dt: number, st: ShadowStep) {
  const { bobber, rng } = st
  // Pick the taker as the bite comes, the nearest shadow to the bobber.
  if (bobber && st.untilBite <= APPROACH_TIME && sh.taker < 0 && sh.fish.length) {
    let best = 0, bd = Infinity
    sh.fish.forEach((f, i) => { const d = Math.hypot(f.x - bobber.x, f.z - bobber.z); if (d < bd) { bd = d; best = i } })
    sh.taker = best
  }
  if (!bobber || (st.untilBite > APPROACH_TIME && !st.hooked)) sh.taker = -1
  sh.fish.forEach((f, i) => {
    let tx = f.tx, tz = f.tz, want = 0.45
    if (i === sh.taker && bobber) {
      // Straight for the bobber, arriving just as it bites; a short nose-in under it after.
      tx = bobber.x; tz = bobber.z
      const d = Math.hypot(tx - f.x, tz - f.z)
      want = Math.min(3, d / Math.max(0.3, st.untilBite))
    } else {
      f.retarget -= dt
      if (f.retarget <= 0 || Math.hypot(tx - f.x, tz - f.z) < 0.5) {
        ;[f.tx, f.tz] = randomSpot(sh.pond, rng)
        f.retarget = 3 + rng() * 5
        tx = f.tx; tz = f.tz
      }
    }
    const goal = Math.atan2(tx - f.x, tz - f.z)
    let dh = goal - f.heading
    dh = Math.atan2(Math.sin(dh), Math.cos(dh))
    f.heading += Math.max(-dt * 2.5, Math.min(dt * 2.5, dh))
    f.speed += (want - f.speed) * Math.min(1, dt * 2)
    const nx = f.x + Math.sin(f.heading) * f.speed * dt, nz = f.z + Math.cos(f.heading) * f.speed * dt
    if (inside(sh.pond, nx, nz, i === sh.taker ? 1 : 0.75)) { f.x = nx; f.z = nz } else { f.retarget = 0 }
  })
}
