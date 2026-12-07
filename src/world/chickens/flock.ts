/**
 * The farm's chickens: one flock of hens and a rooster that free-range round the coop all day,
 * scatter from people and vehicles, and walk up the ramp to roost at dusk.
 *
 * Pure sim (no three.js): src/scene/Chickens.tsx draws `flock.birds` every frame from the fields
 * below, so whoever moves a bird only has to write them. A mini game can take birds over with
 * `claim()`: the sim then leaves those alone (no wandering, no fleeing, no roosting) and the
 * game writes x, z, heading, speed, peck and flap itself until it calls `release()`.
 */
import type { Vec2 } from '../layout'
import { COOP, RANGE, RAMP_FOOT, RUN as COOP_RUN, coopToWorld, inRange, insideCoop, worldToCoop } from './coop'

export type ChickenKind = 'hen' | 'rooster'
export type ChickenState = 'wander' | 'walk' | 'peck' | 'scratch' | 'idle' | 'flee' | 'toCoop' | 'climb' | 'roost' | 'claimed'

export interface Chicken {
  id: number
  kind: ChickenKind
  /** Index into CHICKEN_BREEDS (feather colours). */
  breed: number
  x: number
  z: number
  /** Facing, radians: 0 = +x (east), like atan2(dz, dx). */
  heading: number
  /** Ground speed now, m/s (drives the leg cycle). */
  speed: number
  /** 0..1: head down pecking. */
  peck: number
  /** 0..1: wings out, flapping. */
  flap: number
  /** Extra height off the ground (a hop, the ramp, a flutter), metres. */
  lift: number
  /** Hidden inside the coop (roosting). */
  hidden: boolean
  state: ChickenState
  /** Set while a game owns the bird. */
  claimedBy: string | null
  // Sim internals.
  timer: number
  target: Vec2
  scareCool: number
}

/** Feather colours: the usual backyard mix. */
export const CHICKEN_BREEDS = [
  { name: 'Rhode Island Red', body: '#8e3b1f', wing: '#6e2a14', tail: '#2b1a12', neck: '#a4502a' },
  { name: 'Leghorn', body: '#f2efe6', wing: '#e4e0d4', tail: '#ece8de', neck: '#f6f3ea' },
  { name: 'Buff Orpington', body: '#d9a45c', wing: '#c98f45', tail: '#c48a42', neck: '#e3b46d' },
  { name: 'Australorp', body: '#25272b', wing: '#1c1f24', tail: '#16181c', neck: '#2c2f35' },
  { name: 'Barred Rock', body: '#8c8c88', wing: '#6f6f6b', tail: '#5a5a57', neck: '#a3a39e' },
  { name: 'Easter Egger', body: '#a86e3c', wing: '#7d4f2b', tail: '#3b2a1e', neck: '#c58a4e' },
]
/** The rooster: red-gold hackles, dark green-black tail. */
export const ROOSTER_BREED = { name: 'Rooster', body: '#9c3a17', wing: '#5a2410', tail: '#14231c', neck: '#d27a2a' }

export const FLOCK_SIZE = 15
const WALK = 0.55
const RUN = 3.2
/** Scared when someone on foot comes this close (m); vehicles and running scare from further. */
const SCARE_FOOT = 2.6
const SCARE_FAST = 7
const SPACING = 0.42

/** Roosting hours: they go in after this hour and come out after DAWN. */
export const DUSK = 19.75
export const DAWN = 6.5
const isNight = (hour: number) => hour >= DUSK || hour < DAWN

/** Something the birds keep away from: the player, a vehicle, an animal. */
export interface Threat { x: number; z: number; speed: number }

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const angleTo = (from: number, to: number) => {
  let d = to - from
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

export class Flock {
  birds: Chicken[] = []
  private rand: () => number
  /** Last frame's flee events, for sounds: one entry per bird that just got scared. */
  scared: Chicken[] = []

  constructor(seed = 7, size = FLOCK_SIZE) {
    this.rand = mulberry32(seed)
    for (let i = 0; i < size; i++) {
      const p = this.randomSpot()
      this.birds.push({
        id: i, kind: i === 0 ? 'rooster' : 'hen', breed: i === 0 ? -1 : i % CHICKEN_BREEDS.length,
        x: p[0], z: p[1], heading: this.rand() * Math.PI * 2, speed: 0, peck: 0, flap: 0, lift: 0, hidden: false,
        state: 'idle', claimedBy: null, timer: this.rand() * 2, target: p, scareCool: 0,
      })
    }
  }

  /** A random spot in the day range, clear of the coop. */
  randomSpot(near?: Vec2, reach = 6): Vec2 {
    for (let k = 0; k < 40; k++) {
      const p: Vec2 = near
        ? [near[0] + (this.rand() * 2 - 1) * reach, near[1] + (this.rand() * 2 - 1) * reach]
        : [-186 + this.rand() * 36, -555 + this.rand() * 24]
      if (inRange(p[0], p[1]) && !insideCoop(p[0], p[1], 0.4)) return p
    }
    return RAMP_FOOT()
  }

  /**
   * Hand birds to a game: `n` of them (the rooster only if `rooster`), nearest `near` first.
   * Claimed birds come out of the coop if they were roosting. Returns them; the caller drives them.
   */
  claim(owner: string, n: number, opts: { rooster?: boolean; near?: Vec2 } = {}): Chicken[] {
    const free = this.birds.filter((b) => !b.claimedBy && (opts.rooster ? b.kind === 'rooster' : b.kind === 'hen'))
    if (opts.near) free.sort((a, b) => Math.hypot(a.x - opts.near![0], a.z - opts.near![1]) - Math.hypot(b.x - opts.near![0], b.z - opts.near![1]))
    const got = free.slice(0, n)
    for (const b of got) {
      if (b.hidden) { const p = RAMP_FOOT(); b.x = p[0]; b.z = p[1] }
      b.claimedBy = owner
      b.state = 'claimed'
      b.hidden = false
      b.lift = 0
    }
    return got
  }

  /** Give birds back to the flock (all of an owner's when `birds` is left out). */
  release(owner: string, birds?: Chicken[]) {
    for (const b of birds ?? this.birds) {
      if (b.claimedBy !== owner) continue
      b.claimedBy = null
      b.state = 'idle'
      b.timer = 0.5 + this.rand()
      b.speed = 0
      b.peck = 0
      b.flap = 0
      b.lift = 0
    }
  }

  /** Scare every free bird within `radius` of a point (a gunshot, a dropped bale, a big splash). */
  scare(x: number, z: number, radius = 6) {
    for (const b of this.birds) {
      if (b.claimedBy || b.hidden) continue
      if (Math.hypot(b.x - x, b.z - z) < radius) this.startFlee(b, x, z)
    }
  }

  private startFlee(b: Chicken, fx: number, fz: number) {
    if (b.state !== 'flee') this.scared.push(b)
    const away = Math.atan2(b.z - fz, b.x - fx) + (this.rand() - 0.5) * 0.9
    const d = 3 + this.rand() * 3
    let t: Vec2 = [b.x + Math.cos(away) * d, b.z + Math.sin(away) * d]
    // Keep to the yard: if that runs out of the range, bolt sideways instead.
    if (!inRange(t[0], t[1])) {
      const side = away + (this.rand() < 0.5 ? 1.3 : -1.3)
      const t2: Vec2 = [b.x + Math.cos(side) * d, b.z + Math.sin(side) * d]
      // Cornered against the fence: dart off somewhere else in the yard.
      t = inRange(t2[0], t2[1]) ? t2 : this.randomSpot([b.x, b.z], 5)
    }
    b.state = 'flee'
    b.target = t
    b.timer = 1.2 + this.rand() * 0.8
    b.scareCool = 0.6
  }

  /** Advance the flock. `hour` is the time of day (world/time.ts), threats what scares them. */
  update(dt: number, hour: number, threats: Threat[] = []) {
    dt = Math.min(dt, 0.1)
    this.scared.length = 0
    const night = isNight(hour)
    for (const b of this.birds) {
      if (b.claimedBy) continue
      b.scareCool = Math.max(0, b.scareCool - dt)
      if (b.hidden) {
        // Come out in the morning, a few at a time.
        if (!night && this.rand() < dt * 0.25) {
          const p = RAMP_FOOT()
          b.hidden = false
          b.x = p[0] + (this.rand() - 0.5) * 0.4
          b.z = p[1] + (this.rand() - 0.5) * 0.4
          b.state = 'wander'
          b.target = this.randomSpot()
          b.timer = 0
        }
        continue
      }
      // Scared?
      if (b.state !== 'climb') {
        for (const t of threats) {
          const d = Math.hypot(b.x - t.x, b.z - t.z)
          const reach = t.speed > 3.5 ? SCARE_FAST : SCARE_FOOT + Math.min(2, t.speed * 0.4)
          if (d < reach && (b.state !== 'flee' || b.scareCool <= 0)) { this.startFlee(b, t.x, t.z); break }
        }
      }
      if (night && b.state !== 'flee' && b.state !== 'toCoop' && b.state !== 'climb') { b.state = 'toCoop'; b.target = RAMP_FOOT() }
      b.timer -= dt
      if (b.state === 'climb') { this.climbIn(b, dt); continue }
      this.think(b, night)
      this.move(b, dt)
    }
    // Keep a little apart.
    const bs = this.birds
    for (let i = 0; i < bs.length; i++) {
      const a = bs[i]
      if (a.hidden || a.state === 'climb') continue
      for (let j = i + 1; j < bs.length; j++) {
        const c = bs[j]
        if (c.hidden || c.state === 'climb') continue
        const dx = c.x - a.x, dz = c.z - a.z, d = Math.hypot(dx, dz)
        if (d > SPACING || d < 1e-4) continue
        const push = (SPACING - d) / 2 / d
        if (!a.claimedBy) { a.x -= dx * push; a.z -= dz * push }
        if (!c.claimedBy) { c.x += dx * push; c.z += dz * push }
      }
    }
  }

  private think(b: Chicken, night: boolean) {
    if (b.state === 'flee' || b.state === 'toCoop' || b.state === 'climb') {
      if (b.state === 'flee' && b.timer <= 0) { b.state = 'idle'; b.timer = 0.6 + this.rand() }
      return
    }
    if (b.timer > 0 || night) return
    // Pick the next thing to do: mostly potter about and peck, now and then a longer walk.
    const r = this.rand()
    if (b.state === 'walk' || b.state === 'wander') {
      b.state = r < 0.55 ? 'peck' : r < 0.8 ? 'scratch' : 'idle'
      b.timer = b.state === 'peck' ? 1.5 + this.rand() * 3 : b.state === 'scratch' ? 1 + this.rand() * 1.5 : 1 + this.rand() * 2.5
    } else {
      const long = r < 0.15
      b.state = long ? 'wander' : 'walk'
      b.target = long ? this.randomSpot() : this.randomSpot([b.x, b.z], 2.5)
      b.timer = 12
    }
  }

  private move(b: Chicken, dt: number) {
    const moving = b.state === 'walk' || b.state === 'wander' || b.state === 'flee' || b.state === 'toCoop'
    let want = 0
    if (moving) {
      const dx = b.target[0] - b.x, dz = b.target[1] - b.z, d = Math.hypot(dx, dz)
      // At dusk they bunch up at the ramp: close enough counts, then one at a time up and in.
      if (b.state === 'toCoop' && d < 0.9 && !this.birds.some((o) => o.state === 'climb' && o.lift < COOP.floor * 0.5)) {
        b.state = 'climb'
        return
      }
      if (d < 0.15 && b.state !== 'toCoop') {
        b.state = b.state === 'flee' ? 'idle' : 'peck'
        b.timer = 0.8 + this.rand() * 2
      } else {
        // Walk round the coop, not into it: head for a corner when it's in the way.
        const [sx, sz] = this.steer(b.x, b.z, b.target)
        const turn = angleTo(b.heading, Math.atan2(sz - b.z, sx - b.x))
        const rate = b.state === 'flee' ? 12 : 5
        b.heading += Math.max(-rate * dt, Math.min(rate * dt, turn))
        want = b.state === 'flee' ? RUN : b.state === 'toCoop' ? WALK * 1.4 : b.state === 'wander' ? WALK * 1.2 : WALK
        // Ease in when nearly there, and slow for sharp turns.
        want *= Math.min(1, d / 0.6) * Math.max(0.25, Math.cos(Math.min(Math.PI / 2, Math.abs(turn))))
      }
    } else if (b.state === 'scratch') {
      // Two scratches back, a step forward: a little shuffle on the spot.
      b.heading += Math.sin(b.timer * 9) * dt * 0.8
    }
    b.speed += (want - b.speed) * Math.min(1, dt * (b.state === 'flee' ? 10 : 6))
    const nx = b.x + Math.cos(b.heading) * b.speed * dt, nz = b.z + Math.sin(b.heading) * b.speed * dt
    // (Already pressed against the wall by the others? Let her walk out.)
    if (!insideCoop(nx, nz) || insideCoop(b.x, b.z)) { b.x = nx; b.z = nz } else {
      // Slide round the coop: turn along the wall.
      b.heading += (this.rand() < 0.5 ? 1 : -1) * 0.6
    }
    // Head and wings.
    const peckWant = b.state === 'peck' ? (Math.sin(b.timer * 7) > 0.2 ? 1 : 0.35) : b.state === 'scratch' ? 0.45 : 0
    b.peck += (peckWant - b.peck) * Math.min(1, dt * 12)
    const flapWant = b.state === 'flee' && b.speed > 1.5 ? 1 : 0
    b.flap += (flapWant - b.flap) * Math.min(1, dt * 8)
    b.lift = b.state === 'flee' ? Math.max(0, Math.sin(b.timer * 11)) * 0.12 * b.flap : Math.max(0, b.lift - dt)
  }

  /** Where to head for next on the way to `to`: `to` itself, or a coop corner when the coop is in the way. */
  private steer(x: number, z: number, to: Vec2): Vec2 {
    const blocked = (ax: number, az: number, bx: number, bz: number) => {
      for (let k = 1; k < 10; k++) { const t = k / 10; if (insideCoop(ax + (bx - ax) * t, az + (bz - az) * t, 0.15)) return true }
      return false
    }
    if (!blocked(x, z, to[0], to[1])) return to
    const hx = COOP.size[0] / 2 + 0.55, hz = COOP.size[1] / 2 + 0.55
    let best: Vec2 = to, bd = Infinity
    for (const [cx, cz] of [[-hx - COOP_RUN.length, -hz], [hx + 0.5, -hz], [-hx - COOP_RUN.length, hz], [hx + 0.5, hz]] as const) { // past the run on -x
      const c = coopToWorld(cx, cz)
      // Skip the corner she's standing at, and any she can't walk straight to.
      if (Math.hypot(c[0] - x, c[1] - z) < 0.4 || blocked(x, z, c[0], c[1])) continue
      // A corner that still has the coop between it and the goal costs an extra leg.
      const extra = blocked(c[0], c[1], to[0], to[1]) ? 3 : 0
      const d = Math.hypot(c[0] - x, c[1] - z) + Math.hypot(to[0] - c[0], to[1] - c[1]) + extra
      if (d < bd) { bd = d; best = c }
    }
    return best
  }

  /** At the ramp foot at dusk: walk up and in, then vanish into the coop. */
  private climbIn(b: Chicken, dt: number) {
    const top = coopToWorld(COOP.popDoor.x, COOP.size[1] / 2)
    const dx = top[0] - b.x, dz = top[1] - b.z, d = Math.hypot(dx, dz)
    b.heading = Math.atan2(dz, dx)
    b.speed = 0.5
    b.x += (dx / Math.max(d, 1e-3)) * 0.5 * dt
    b.z += (dz / Math.max(d, 1e-3)) * 0.5 * dt
    // Height on the ramp from how far along it she is (local z from the ramp foot to the wall).
    const [, lz] = worldToCoop(b.x, b.z)
    b.lift = COOP.floor * Math.max(0, Math.min(1, (COOP.rampFoot - lz) / (COOP.rampFoot - COOP.size[1] / 2)))
    if (d < 0.12) { b.hidden = true; b.state = 'roost'; b.speed = 0; b.lift = 0 }
  }

  /** Birds out and about (not roosting), for tests and the snapshot. */
  get visible() { return this.birds.filter((b) => !b.hidden) }
}

/** The one flock on the farm. */
export const flock = new Flock()

/** Breed colours for a bird. */
export const breedOf = (b: Chicken) => (b.kind === 'rooster' ? ROOSTER_BREED : CHICKEN_BREEDS[b.breed % CHICKEN_BREEDS.length])

export { RANGE }
