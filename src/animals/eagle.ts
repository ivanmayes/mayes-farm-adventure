/**
 * Eagle flight. Not creative flight: you glide forward all the time, flap (Space / A)
 * to climb, hold fast (Shift / LT) to dive, low (C / X) to glide slowly. Steer
 * with the stick. Come down near the ground and you land; flap on the ground to take off.
 * No stalls and no crashes: fly into a hill and you just land on it.
 */
import { sampleHeight } from '../terrain/heightmap'
import type { MotorInput, PlayerMotor } from '../player/motor'

export const EAGLE = {
  glide: 12,
  slow: 6.5,
  dive: 26,
  /** Sink rate while gliding, m/s. */
  sink: 1.6,
  diveSink: 14,
  /** One flap's lift, and the most a held flap climbs. */
  flap: 4.2,
  climb: 3.5,
  maxUp: 8,
  takeOff: 7,
  turn: 2.6,
  /** Highest above the ground you can go. */
  ceiling: 160,
}

/** What the wings are doing, for the model (src/animals/AnimalAvatar.tsx) and tests. */
export const eagleFlight = {
  /** Seconds left of the current flap stroke. */
  flapT: 0,
  diving: false,
  /** Heading of travel, radians (atan2(x, z), like the model's facing). */
  heading: 0,
  flaps: 0,
}

const k = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

export function eagleVelocity(m: PlayerMotor, dt: number, inp: MotorInput): boolean {
  const st = eagleFlight
  st.flapT = Math.max(0, st.flapT - dt)
  const ground = sampleHeight(m.hm, m.pos.x, m.pos.z)
  if (!m.flying) {
    st.diving = false
    // Flap on the ground (or in the water) to take off.
    if (inp.jump) {
      m.flying = true
      m.swimming = false
      m.vel.y = EAGLE.takeOff
      st.flapT = 0.35
      st.flaps++
      const h = Math.hypot(m.vel.x, m.vel.z)
      if (h > 0.3) st.heading = Math.atan2(m.vel.x, m.vel.z)
      return true
    }
    return false
  }

  // Steer: the stick turns you towards where it points; with no input you keep going straight.
  const mag = Math.min(1, Math.hypot(inp.wishX, inp.wishZ))
  if (mag > 0.15) {
    const want = Math.atan2(inp.wishX, inp.wishZ)
    let d = want - st.heading
    d = Math.atan2(Math.sin(d), Math.cos(d))
    st.heading += Math.sign(d) * Math.min(Math.abs(d), EAGLE.turn * dt * (0.4 + mag))
  }
  st.diving = inp.sprint
  const speed = inp.sprint ? EAGLE.dive : inp.down ? EAGLE.slow : EAGLE.glide
  const kk = k(inp.sprint ? 1.5 : 2.5, dt)
  m.vel.x += (Math.sin(st.heading) * speed - m.vel.x) * kk
  m.vel.z += (Math.cos(st.heading) * speed - m.vel.z) * kk

  if (inp.jump) {
    m.vel.y = Math.min(EAGLE.maxUp, Math.max(m.vel.y, 0) + EAGLE.flap)
    st.flapT = 0.35
    st.flaps++
  } else if (inp.up && !inp.sprint) {
    // Holding flap keeps the wings going: a steady climb.
    m.vel.y += (EAGLE.climb - m.vel.y) * k(3, dt)
    if (st.flapT === 0) { st.flapT = 0.35; st.flaps++ }
  } else {
    const sinkTo = inp.sprint ? -EAGLE.diveSink : -EAGLE.sink
    m.vel.y += (sinkTo - m.vel.y) * k(inp.sprint ? 2 : 1.2, dt)
  }
  if (m.pos.y > ground + EAGLE.ceiling) m.vel.y = Math.min(m.vel.y, 0)

  // Touch down: close to the ground and coming down lands you (gently, whatever the speed).
  const onWater = m.waterLevel > ground && m.pos.y - m.waterLevel < 0.15
  if ((m.pos.y - ground < 0.25 || onWater) && m.vel.y <= 0 && !inp.jump && !inp.up) {
    m.flying = false
    m.vel.x *= 0.3
    m.vel.z *= 0.3
    m.vel.y = 0
  }
  return true
}
