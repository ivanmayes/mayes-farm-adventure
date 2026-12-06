/**
 * Worms under the field. Kept topped up around a centre (the mole in free play,
 * the den during the Worm Hunt); only soft ground gets worms. Pure data.
 */
import type { DigMap } from './digMap'

export interface Worm { id: number; x: number; z: number; gold: boolean; alive: boolean }

export const WORMS = {
  /** A burrowing mole eats a worm this close, metres (storybook mole, generous). */
  eatRadius: 0.9,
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
      if (!w.alive || Math.hypot(w.x - x, w.z - z) > WORMS.eatRadius) continue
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

  tick(dt: number) {
    this.sense = Math.max(0, this.sense - dt)
  }
}
