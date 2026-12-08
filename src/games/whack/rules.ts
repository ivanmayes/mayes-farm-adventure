/**
 * Garden Guard (whack-a-mole): the rules, as pure TypeScript so Node checks can
 * play whole rounds. Moles pop out of nine mounds in a garden bed in the west
 * field; bonk them with the mallet before they grab a carrot and dive.
 *
 *   const s = new WhackSession('guard', seed)
 *   s.swing(player)          // E / click: starts a swing (or a slam in the air)
 *   s.tick(dt, elapsed, p)   // every frame; read s.events for sounds and effects
 *
 * The plan and the numbers are in the pitch (thread "Build and merge the
 * whack-a-mole game"); tune them with the kids.
 */
import { mulberry32 } from '../../world/geometry'

export const WHACK_ID = 'garden-guard'

/**
 * The bed: 9 x 9 m in the west field, ~35 m south-west of the county road and ~25 m
 * east of the west-ford track (Ivan moved it off the crowded north hay field, 2026-12-07).
 * Flat: 2 deg, 0.6 m drop over 20 m.
 */
export const BED = { x: -310, z: -445, half: 4.5 }
/** Mounds in a 3 x 3 grid, this far apart. */
export const SPACING = 2.4
export const HOLES: { dx: number; dz: number }[] = []
for (const dz of [-1, 0, 1]) for (const dx of [-1, 0, 1]) HOLES.push({ dx: dx * SPACING, dz: dz * SPACING })
/** The carrot row along the bed's south edge (the far side from the start). */
export const CARROT_COUNT = 6
export const CARROTS = Array.from({ length: CARROT_COUNT }, (_, i) => ({ dx: (i - (CARROT_COUNT - 1) / 2) * 1.2, dz: 3.9 }))
/** The start ring, north of the bed on the road side: you walk in facing south. */
export const START = { dx: 0, dz: -6.6, radius: 1.6 }
export const LEAVE_RADIUS = 13
export const ROUND = 45
/** The last seconds: one more mole up at once. */
export const RUSH = 8

export type MoleKind = 'mole' | 'hat' | 'gold' | 'cat'
export type LevelId = 'little' | 'guard' | 'storm'

export interface Level {
  name: string
  /** Seconds a mole stays up, at the start and at the end of the round. */
  up: [number, number]
  /** Moles up at once, start and end. */
  max: [number, number]
  /** Seconds between pops, start and end. */
  gap: [number, number]
  /** Missed moles take a carrot. */
  steal: boolean
  /** Share of pops that are the barn cat, a hard hat, a gold mole. */
  cat: number
  hat: number
  gold: number
  /** Share of moles that peek and duck once before really coming up. */
  peek: number
  /** A swing turns you toward the nearest mole that's up within this many metres (0: off). */
  assist: number
  /** Mallet reach from your feet, metres. Little farmer's reaches the next mound from the one you're on. */
  reach: number
  /** Score for one, two, three stars. */
  stars: [number, number, number]
}

export const LEVEL_ORDER: LevelId[] = ['little', 'guard', 'storm']
export const LEVELS: Record<LevelId, Level> = {
  little: { name: 'Little farmer', up: [3.2, 2.0], max: [1, 2], gap: [1.2, 0.7], steal: false, cat: 0, hat: 0, gold: 0.08, peek: 0, assist: 2.7, reach: 2.6, stars: [150, 300, 500] },
  guard: { name: 'Garden guard', up: [2.6, 1.3], max: [1, 3], gap: [1.0, 0.45], steal: true, cat: 0.08, hat: 0.12, gold: 0.06, peek: 0, assist: 2.2, reach: 1.6, stars: [150, 350, 550] },
  storm: { name: 'Mole storm', up: [1.6, 0.65], max: [2, 4], gap: [0.6, 0.2], steal: true, cat: 0.14, hat: 0.18, gold: 0.05, peek: 0.25, assist: 0, reach: 1.5, stars: [200, 450, 650] },
}

export const POINTS = { mole: 10, hat: 20, gold: 50, cat: -20, carrot: 15 }
/** Gold moles are quick whatever the level. */
export const GOLD_UP = 0.9
export const SWING = { time: 0.4, hitAt: 0.16, cone: 1.15 }
/** On a mound, a slam reaches the four mounds next to it (2.4 m away). */
export const SLAM = { radius: 2.6, cooldown: 3 }
export const BIG = { streak: 5, seconds: 5, reach: 1.35, cone: 1.4 }
/** Mole timings, seconds: dust before it shows, rising, diving, bonked, peeking. */
export const T = { pre: 0.3, rise: 0.16, dive: 0.22, bonk: 0.55, peek: 0.45, wait: 0.3 }
export const CAT_DIZZY = 0.9
/** A bonk this close to a mole leaving (seconds) saved a carrot: "Saved it!". The scene shows it glancing at the carrots. */
export const LATE = 0.45

export type MolePhase = 'empty' | 'peek' | 'wait' | 'pre' | 'rise' | 'up' | 'dive' | 'bonk'
export interface HoleState {
  phase: MolePhase
  kind: MoleKind
  /** Seconds in this phase. */
  t: number
  /** How far out of the mound, 0..1 (drawn). */
  h: number
  /** Bonks left (2 for a hard hat). */
  hp: number
  /** Seconds this one stays up. */
  up: number
  /** Diving with a carrot. */
  thief: boolean
}

export interface WhackPlayer { x: number; z: number; /** heading, radians, 0 = +z */ facing: number; air: boolean }
export type WhackEvent =
  | { kind: 'dust' | 'pop' | 'peek' | 'escape' | 'clank' | 'cat' | 'gone'; hole: number }
  | { kind: 'bonk'; hole: number; points: number; moleKind: MoleKind; /** It was about to leave with a carrot. */ late: boolean }
  | { kind: 'steal'; hole: number; carrot: number }
  | { kind: 'big' | 'bigOver' | 'whiff' | 'slam' | 'swing' }

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t))

export function holeAt(i: number) {
  return { x: BED.x + HOLES[i].dx, z: BED.z + HOLES[i].dz }
}

/** Is a mole there to hit: out of the ground and not already bonked. */
export const hittable = (h: HoleState) => h.phase === 'up' || (h.phase === 'rise' && h.t > T.rise * 0.4)

export class WhackSession {
  readonly levelId: LevelId
  readonly level: Level
  readonly holes: HoleState[] = HOLES.map(() => ({ phase: 'empty', kind: 'mole', t: 0, h: 0, hp: 1, up: 0, thief: false }))
  /** Which carrots are still in the ground. */
  readonly carrots: boolean[] = CARROTS.map(() => true)
  score = 0
  combo = 0
  bestCombo = 0
  /** Big mallet seconds left. */
  big = 0
  bonks = 0
  escapes = 0
  catBonks = 0
  swings = 0
  /** Seconds of the current swing left (0: not swinging). */
  swingLeft = 0
  slamming = false
  slamReady = 0
  /** Seconds you're dizzy after bonking the cat (can't swing). */
  dizzy = 0
  /** The heading the swing goes along (the game turns the character to it). */
  swingHeading = 0
  private hitDone = true
  private gapLeft = 0.6
  private rand: () => number
  /** Things that happened since the game last read them (sounds, effects, callouts). */
  events: WhackEvent[] = []

  constructor(level: LevelId, seed = 1) {
    this.levelId = level
    this.level = LEVELS[level]
    this.rand = mulberry32(seed)
  }

  get carrotsLeft() { return this.carrots.filter(Boolean).length }
  /** The round is over early: every carrot's gone. */
  get lost() { return this.level.steal && this.carrotsLeft === 0 }
  get swinging() { return this.swingLeft > 0 }

  /** E / click. In the air (and the slam's ready) it's a ground slam. Returns false if it didn't start. */
  swing(p: WhackPlayer): boolean {
    if (this.swingLeft > 0 || this.dizzy > 0) return false
    this.swings++
    this.slamming = p.air && this.slamReady <= 0
    this.swingHeading = p.facing
    if (!this.slamming && this.level.assist > 0) {
      let best = this.level.assist
      this.holes.forEach((h, i) => {
        if (!hittable(h)) return
        const c = holeAt(i), d = Math.hypot(c.x - p.x, c.z - p.z)
        if (d < best && d > 0.05) { best = d; this.swingHeading = Math.atan2(c.x - p.x, c.z - p.z) }
      })
    }
    if (this.slamming) this.slamReady = SLAM.cooldown
    this.swingLeft = SWING.time
    this.hitDone = false
    this.events.push({ kind: this.slamming ? 'slam' : 'swing' })
    return true
  }

  /** Points for a bonk, doubled in a Frenzy (the big mallet). */
  private bonk(i: number) {
    const h = this.holes[i]
    if (h.kind === 'cat') {
      this.score += POINTS.cat
      this.combo = 0
      this.catBonks++
      this.dizzy = CAT_DIZZY
      h.phase = 'dive'; h.t = 0
      this.events.push({ kind: 'cat', hole: i })
      return
    }
    if (h.kind === 'hat' && h.hp > 1) {
      h.hp--
      h.up += 0.5 // the hat flies off; a moment more to finish the job
      this.events.push({ kind: 'clank', hole: i })
      return
    }
    const late = this.level.steal && h.phase === 'up' && h.up - h.t < LATE && this.carrots.includes(true)
    const pts = POINTS[h.kind] * (this.big > 0 ? 2 : 1)
    this.score += pts
    this.bonks++
    this.combo++
    this.bestCombo = Math.max(this.bestCombo, this.combo)
    h.phase = 'bonk'; h.t = 0
    this.events.push({ kind: 'bonk', hole: i, points: pts, moleKind: h.kind, late })
    if (this.combo % BIG.streak === 0) {
      this.big = BIG.seconds
      this.events.push({ kind: 'big' })
    }
  }

  private resolve(p: WhackPlayer) {
    const hits: { d: number; i: number }[] = []
    const big = this.big > 0
    const reach = this.slamming ? SLAM.radius : this.level.reach * (big ? BIG.reach : 1)
    const cone = big ? BIG.cone : SWING.cone
    this.holes.forEach((h, i) => {
      if (!hittable(h)) return
      const c = holeAt(i)
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz)
      if (d > reach) return
      let a = Math.abs(Math.atan2(dx, dz) - this.swingHeading)
      if (a > Math.PI) a = 2 * Math.PI - a
      // Standing on the mound always hits it; a slam hits all round you.
      if (this.slamming || a < cone || d < 0.5) hits.push({ d, i })
    })
    hits.sort((a, b) => a.d - b.d)
    const take = this.slamming || big ? hits : hits.slice(0, 1)
    for (const { i } of take) this.bonk(i)
    if (!take.length) this.events.push({ kind: 'whiff' })
  }

  private liveCount() {
    return this.holes.filter((h) => h.phase !== 'empty').length
  }

  private spawn(elapsed: number) {
    const L = this.level, p = elapsed / ROUND
    const max = Math.round(lerp(L.max[0], L.max[1], p)) + (elapsed > ROUND - RUSH ? 1 : 0)
    if (this.liveCount() >= max) return
    const free = this.holes.map((h, i) => (h.phase === 'empty' ? i : -1)).filter((i) => i >= 0)
    if (!free.length) return
    const i = free[Math.floor(this.rand() * free.length)]
    const r = this.rand()
    const kind: MoleKind = r < L.cat ? 'cat' : r < L.cat + L.hat ? 'hat' : r < L.cat + L.hat + L.gold ? 'gold' : 'mole'
    const h = this.holes[i]
    h.kind = kind
    h.hp = kind === 'hat' ? 2 : 1
    h.up = kind === 'gold' ? GOLD_UP : lerp(L.up[0], L.up[1], p)
    h.thief = false
    h.t = 0
    h.h = 0
    h.phase = kind !== 'cat' && this.rand() < L.peek ? 'peek' : 'pre'
    this.events.push({ kind: 'dust', hole: i })
  }

  tick(dt: number, elapsed: number, p: WhackPlayer) {
    const L = this.level
    if (this.big > 0 && (this.big -= dt) <= 0) { this.big = 0; this.events.push({ kind: 'bigOver' }) }
    if (this.dizzy > 0) this.dizzy = Math.max(0, this.dizzy - dt)
    if (this.slamReady > 0) this.slamReady = Math.max(0, this.slamReady - dt)
    if (this.swingLeft > 0) {
      this.swingLeft = Math.max(0, this.swingLeft - dt)
      if (!this.hitDone && SWING.time - this.swingLeft >= SWING.hitAt) {
        this.hitDone = true
        this.resolve(p)
      }
      if (this.swingLeft === 0) this.slamming = false
    }
    this.gapLeft -= dt
    if (this.gapLeft <= 0) {
      this.spawn(elapsed)
      this.gapLeft = lerp(L.gap[0], L.gap[1], elapsed / ROUND) * (0.7 + this.rand() * 0.6)
    }
    this.holes.forEach((h, i) => {
      if (h.phase === 'empty') return
      h.t += dt
      switch (h.phase) {
        case 'peek':
          h.h = Math.min(0.3, h.t * 2)
          if (h.t === dt) this.events.push({ kind: 'peek', hole: i })
          if (h.t >= T.peek) { h.phase = 'wait'; h.t = 0 }
          break
        case 'wait':
          h.h = Math.max(0, 0.3 - h.t * 2)
          if (h.t >= T.wait) { h.phase = 'pre'; h.t = 0 }
          break
        case 'pre':
          h.h = 0
          if (h.t >= T.pre) { h.phase = 'rise'; h.t = 0; this.events.push({ kind: 'pop', hole: i }) }
          break
        case 'rise':
          h.h = Math.min(1, h.t / T.rise)
          if (h.t >= T.rise) { h.phase = 'up'; h.t = 0 }
          break
        case 'up':
          h.h = 1
          if (h.t >= h.up) {
            h.phase = 'dive'; h.t = 0
            if (h.kind === 'cat') break
            this.escapes++
            this.combo = 0
            const carrot = this.carrots.indexOf(true)
            if (L.steal && carrot >= 0) {
              this.carrots[carrot] = false
              h.thief = true
              this.events.push({ kind: 'steal', hole: i, carrot })
            } else this.events.push({ kind: 'escape', hole: i })
          }
          break
        case 'dive':
          h.h = Math.max(0, 1 - h.t / T.dive)
          if (h.t >= T.dive) { h.phase = 'empty'; h.t = 0; h.h = 0; this.events.push({ kind: 'gone', hole: i }) }
          break
        case 'bonk':
          h.h = Math.max(0, 1 - Math.max(0, h.t - 0.3) / (T.bonk - 0.3))
          if (h.t >= T.bonk) { h.phase = 'empty'; h.t = 0; h.h = 0 }
          break
      }
    })
  }

  /** The final score: bonks plus 15 for each carrot still in the ground. */
  finalScore() {
    return this.score + this.carrotsLeft * POINTS.carrot
  }
}

/** Stars for a final score on a level: 0 to 3. */
export const starsFor = (level: LevelId, score: number) => LEVELS[level].stars.filter((s) => score >= s).length
