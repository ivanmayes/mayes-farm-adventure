/**
 * Worms under the field. Kept topped up around a centre (the mole in free play,
 * the den during the Worm Hunt); only soft ground gets worms. Pure data.
 */
import type { DigMap } from './digMap'

export interface Worm {
  id: number; x: number; z: number; gold: boolean; alive: boolean
  /** Pro: has it already dived away from the mole once? */
  fled?: boolean
  /** Seconds since it last dived away (the view shows a puff of soil). */
  fledAt?: number
}

export const WORMS = {
  /** A burrowing mole eats a worm this close, metres (storybook mole, generous). */
  eatRadius: 1.0,
  /** Worms closer than this wiggle faintly on the soil. */
  nearRadius: 4,
  /** Worm sense shows every worm within this for `senseTime` seconds. */
  senseRadius: 25,
  senseTime: 4,
}

export class WormField {
  list: Worm[] = []
  /** Seconds of worm sense left. */
  sense = 0
  private nextId = 1
  private seed = 1

  private readonly dig: DigMap

  constructor(dig: DigMap) {
    this.dig = dig
  }

  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647
    return this.seed / 2147483647
  }

  clear(seed = 1) {
    this.list = []
    this.seed = seed
  }

  /** How close a burrowing mole must be to eat a worm (the level sets it). */
  eatRadius = WORMS.eatRadius

  /** Keep `count` worms alive within `r` m of (cx, cz) (and outside `minR` of the mole), `gold` of them golden. */
  maintain(cx: number, cz: number, r: number, count: number, gold: number, away?: { x: number; z: number; minR: number }) {
    this.list = this.list.filter((w) => w.alive && Math.hypot(w.x - cx, w.z - cz) <= r * 1.4)
    let golds = this.list.filter((w) => w.gold).length
    for (let tries = 0; this.list.length < count && tries < count * 40; tries++) {
      const a = this.rnd() * Math.PI * 2, d = Math.sqrt(this.rnd()) * r
      const x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d
      if (away && Math.hypot(x - away.x, z - away.z) < away.minR) continue
      if (this.dig.at(x, z).level !== 0) continue
      const isGold = golds < gold
      if (isGold) golds++
      this.list.push({ id: this.nextId++, x, z, gold: isGold, alive: true })
    }
  }

  /** The worm a burrowing mole at (x, z) eats, if any. */
  eatAt(x: number, z: number): Worm | null {
    for (const w of this.list) {
      if (!w.alive || Math.hypot(w.x - x, w.z - z) > this.eatRadius) continue
      w.alive = false
      return w
    }
    return null
  }

  /** Is this worm shown right now (close by, or found by worm sense)? */
  shown(w: Worm, x: number, z: number) {
    if (!w.alive) return false
    const d = Math.hypot(w.x - x, w.z - z)
    return d < WORMS.nearRadius || (this.sense > 0 && d < WORMS.senseRadius)
  }

  /**
   * Pro: a worm that feels a mole within `shy` metres dives away once, 3 m
   * further on (onto soft ground only), so you have to come at it again.
   * Returns the worms that fled this call.
   */
  flee(x: number, z: number, shy: number): Worm[] {
    const out: Worm[] = []
    if (shy <= 0) return out
    for (const w of this.list) {
      if (!w.alive || w.fled) continue
      const dx = w.x - x, dz = w.z - z, d = Math.hypot(dx, dz)
      if (d > shy || d < 0.01) continue
      w.fled = true
      for (const turn of [0, 0.6, -0.6, 1.2, -1.2]) {
        const a = Math.atan2(dx, dz) + turn
        const nx = w.x + Math.sin(a) * 3, nz = w.z + Math.cos(a) * 3
        if (this.dig.at(nx, nz).level !== 0) continue
        w.x = nx; w.z = nz; w.fledAt = 0
        out.push(w)
        break
      }
    }
    return out
  }

  tick(dt: number) {
    this.sense = Math.max(0, this.sense - dt)
    for (const w of this.list) if (w.fledAt !== undefined) w.fledAt += dt
  }
}
