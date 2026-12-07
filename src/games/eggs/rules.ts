/**
 * Egg Raid ("Chicken Snake"): the rules, as pure TypeScript so Node checks can
 * play whole rounds. You're the black rat snake from the rock pile by the little
 * red barn. The hens lay in the nest boxes on the barn's west wall and around the
 * yard; slither in, swallow eggs whole, and get back to the rocks to bank them
 * before a hen pecks you. Every egg you carry is a lump that slows you down.
 *
 *   const s = new EggSession('rat', seed, spots)   // spots: eggSpots(hm) (spots.ts)
 *   s.tick(dt, elapsed, snake)                     // every frame; read s.events
 *
 * The plan and the numbers are in the pitch (thread "Plan the snake eats eggs
 * game", https://claude.ai/artifact/VuYKgaWhe32H5q2Gk39yBx); tune them with the kids.
 */
import { mulberry32 } from '../../world/geometry'
import { layout } from '../../world/layout'

export const EGG_ID = 'egg-raid'
export const ROUND = 150
/** Most eggs you can carry at once. */
export const BELLY_MAX = 5
/** Each egg you carry takes this much off your speed. */
export const BELLY_SLOW = 0.07

// ---- The hen house: the little red barn west of the house ----

const shed = layout.buildings.find((b) => b.id === 'shed')!
/** The barn in its own frame: local x across (+x is the west wall, facing the snake rocks), local z along. */
export const COOP = {
  x: shed.position[0], z: shed.position[1], rot: shed.rotation,
  halfX: (shed.size?.[0] ?? 6) / 2, halfZ: (shed.size?.[1] ?? 7.7) / 2,
}
const cr = Math.cos(COOP.rot), sr = Math.sin(COOP.rot)
/** Barn-local (x, z) to world (x, z), the same turn three.js gives the building's group. */
export function coopToWorld(lx: number, lz: number): [number, number] {
  return [COOP.x + lx * cr + lz * sr, COOP.z - lx * sr + lz * cr]
}
export function worldToCoop(x: number, z: number): [number, number] {
  const dx = x - COOP.x, dz = z - COOP.z
  return [dx * cr - dz * sr, dx * sr + dz * cr]
}

/**
 * The nest boxes: a plank shelf along the barn's west wall under a little lean-to
 * roof, six boxes, open to the front. A ramp board runs down off its north end.
 * Heights are above the barn's floor (its lowest ground, like the building).
 */
export const SHELF = {
  /** Local x of the shelf's back (the wall) and its depth out from it. */
  back: COOP.halfX, depth: 0.72,
  /** Local z the shelf runs over, and its top above the floor. */
  z0: -2.6, z1: 2.6, top: 0.52, thick: 0.07,
  boxes: 6,
  /** The ramp: off the +z end, down to the ground this far past the shelf. */
  rampLen: 1.7, rampWidth: 0.5,
}
export const boxZ = (i: number) => SHELF.z0 + ((i + 0.5) * (SHELF.z1 - SHELF.z0)) / SHELF.boxes
/** Middle of the shelf's depth, local x. */
export const SHELF_MID = SHELF.back + SHELF.depth / 2

/** The snake's rocks (place 'snake-den'): bring eggs back inside this to bank them. */
export const DEN = { x: -204.6, z: -578.6, r: 2.3 }
/** The start ring: on the grass between the rocks and the barn. */
export const START = { x: -204.4, z: -573.0, radius: 1.4 }
/** Go further than this from the ring and the raid is off. */
export const LEAVE_RADIUS = 76

/**
 * Nests on the ground around the yard: hens that won't use the boxes lay where
 * they like. Checked clear of buildings, props and water by tools/check-eggs.ts.
 */
export const GROUND_NESTS: { id: string; name: string; x: number; z: number }[] = [
  { id: 'hay', name: 'the hay ring by the big barn', x: -162.4, z: -578.2 },
  { id: 'tank', name: 'the stock tank', x: -136.6, z: -579.4 },
  { id: 'pole-shed', name: 'the pole shed', x: -144.6, z: -549.4 },
  { id: 'bales', name: 'the wrapped bales', x: -202.3, z: -532.2 },
  { id: 'grass', name: 'the long grass by the woods', x: -213.2, z: -557.6 },
  { id: 'barn-back', name: 'behind the hen house', x: 0, z: 0 },
]
{
  // Behind the hen house: the east wall, under the eaves.
  const [x, z] = coopToWorld(-COOP.halfX - 0.7, -1.2)
  const n = GROUND_NESTS.find((g) => g.id === 'barn-back')!
  n.x = x
  n.z = z
}

/** Long grass where a still snake is hard to see (drawn as tall tufts). */
export const GRASS: { x: number; z: number; r: number }[] = [
  { x: -213.6, z: -556.4, r: 6.5 },
  { x: -207.8, z: -567.5, r: 4 },
  { x: -199.5, z: -582.5, r: 3.6 },
]

// ---- The mission chip: one small goal per round, with a bonus ----
export const MISSION = {
  hatchling: { text: 'Bring 3 eggs home in one trip', need: 3, bonus: 2 },
  rat: { text: 'Bank 3 eggs without a peck', need: 3, bonus: 2 },
  king: { text: 'Bank 3 eggs without a peck', need: 3, bonus: 2 },
} as const
/** "Sneaky!": this close to a hen that can chase, unseen. */
export const SNEAKY = { r: 2.2, every: 8 }
/** What a chicken can see: a wide cone ahead (half-angle, radians), nothing behind; head down pecking she sees only this close. */
export const EYES = { half: 1.9, feel: 0.9, headDown: 0.3 }

// ---- Levels ----

export type LevelId = 'hatchling' | 'rat' | 'king'
export const LEVEL_ORDER: LevelId[] = ['hatchling', 'rat', 'king']
export interface Level {
  name: string
  hens: number
  rooster: boolean
  /** Hens chase you at all. */
  chase: boolean
  /** How far a hen sees you, metres. */
  sight: number
  /** Hen running speed, m/s (the snake: 2.8, 5.5 fast, less with a full belly). */
  henRun: number
  /** What a peck costs: nothing, one egg, or (the rooster) everything and back to the rocks. */
  loss: 'none' | 'one'
  /** The way to the nearest egg always shows (no need to taste the air). */
  guide: boolean
  /** Seconds between new eggs in the boxes. */
  layEvery: number
  stars: [number, number, number]
}
export const LEVELS: Record<LevelId, Level> = {
  hatchling: { name: 'Hatchling', hens: 1, rooster: false, chase: false, sight: 0, henRun: 0, loss: 'none', guide: true, layEvery: 8, stars: [5, 10, 16] },
  rat: { name: 'Rat snake', hens: 2, rooster: false, chase: true, sight: 7, henRun: 2.7, loss: 'one', guide: false, layEvery: 11, stars: [5, 10, 15] },
  king: { name: 'King of the coop', hens: 3, rooster: true, chase: true, sight: 9, henRun: 3.2, loss: 'one', guide: false, layEvery: 13, stars: [5, 10, 15] },
}

export const ROOSTER = { sight: 11, run: 4.1, walk: 1.0 }
export const HEN = { walk: 0.7, home: 7, alert: 0.8, giveUp: 5, pecked: 0.7, rest: 3, calm: 6, calmAfterGiveUp: 3, grace: 2 }
/** Seconds the chickens run from you after a golden egg. */
export const GOLD_FLEE = 8
export const GOLD_AT = [40, 95]
/** Seconds a rotten egg makes you sluggish, and how much. */
export const ROTTEN = { t: 3, slow: 0.55 }
/** Reach for an egg from the snake's feet: sideways, and up or down. */
export const REACH = { r: 0.55, strike: 0.85, dy: 0.4 }
/** A ground nest fills again this long after you take its egg. */
export const REFILL = 28

export type EggKind = 'white' | 'brown' | 'blue' | 'gold' | 'rotten'
export const EGG_POINTS: Record<EggKind, number> = { white: 1, brown: 1, blue: 2, gold: 3, rotten: 0 }

export interface P3 { x: number; y: number; z: number }
/** Where things are on this farm (spots.ts works them out from the heightmap). */
export interface EggSpots {
  /** Nest boxes, left to right, world positions of the straw's top. */
  boxes: P3[]
  ground: P3[]
  /** Barn floor height (the shelf and ramp sit on it). */
  floorY: number
}

export interface Egg { nest: number; kind: EggKind; alive: boolean; x: number; y: number; z: number; refill: number }
export type ChickenMode = 'roam' | 'alert' | 'chase' | 'return' | 'flee' | 'rest'
export interface Chicken {
  kind: 'hen' | 'rooster'
  x: number
  z: number
  heading: number
  mode: ChickenMode
  /** Seconds in this mode. */
  t: number
  speed: number
  /** Where it wanders around. */
  homeX: number
  homeZ: number
  tx: number
  tz: number
  /** Head down pecking at the ground (drawn), 0..1. */
  peck: number
  /** Seconds left of ignoring you (after a peck or a chase that failed). */
  calm: number
}
/** What the session needs to know about the snake each frame. */
export interface SnakeIn { x: number; y: number; z: number; coiled: boolean; striking: boolean; sensing: boolean }
export type EggEvent =
  | { kind: 'gulp'; egg: EggKind; x: number; y: number; z: number; belly: number }
  | { kind: 'full' }
  | { kind: 'bank'; eggs: number; points: number }
  | { kind: 'lay'; nest: number; egg: EggKind; x: number; y: number; z: number }
  | { kind: 'refill'; nest: number }
  | { kind: 'alert' | 'giveUp'; chicken: number }
  | { kind: 'peck'; chicken: number; lost: number; fromX: number; fromZ: number }
  | { kind: 'chasedHome'; lost: number }
  | { kind: 'gold'; nest: number; name: string; x: number; y: number; z: number }
  | { kind: 'flee' | 'fleeOver' }
  /** You slid past a hen close up and she never saw you. */
  | { kind: 'sneaky'; chicken: number; x: number; z: number }
  | { kind: 'mission'; text: string; bonus: number }

const near = (a: { x: number; z: number }, b: { x: number; z: number }, r: number) => Math.hypot(a.x - b.x, a.z - b.z) < r
export const inGrass = (x: number, z: number) => GRASS.some((g) => Math.hypot(x - g.x, z - g.z) < g.r)
/** Under the nest shelf (between its legs, below the boards). */
export function underShelf(x: number, y: number, z: number, floorY: number) {
  const [lx, lz] = worldToCoop(x, z)
  return lx > SHELF.back && lx < SHELF.back + SHELF.depth && lz > SHELF.z0 && lz < SHELF.z1 && y < floorY + SHELF.top - 0.2
}
/** Ground the chickens keep off: the barn, and a margin round it. */
function insideCoop(x: number, z: number, pad: number) {
  const [lx, lz] = worldToCoop(x, z)
  return Math.abs(lx) < COOP.halfX + pad && Math.abs(lz) < COOP.halfZ + pad
}
/** Where the hens stand about: in front of the nest boxes, spaced along the shelf. */
export function henHome(i: number): [number, number] {
  return coopToWorld(SHELF.back + SHELF.depth + 2.2 + (i % 2) * 1.6, -3.4 + i * 1.9)
}
/** The rooster walks this loop between the hen house and the big barn's hay ring. */
export const ROOSTER_LOOP: [number, number][] = [[-187, -562], [-178, -575], [-165, -573], [-170, -560], [-182, -553]]

export class EggSession {
  readonly levelId: LevelId
  readonly level: Level
  readonly spots: EggSpots
  readonly eggs: Egg[] = []
  readonly chickens: Chicken[] = []
  /** Eggs in your belly, swallowed first first. */
  readonly belly: EggKind[] = []
  /** Seconds since each egg in the belly went down (the lump slides back). */
  readonly bellyAge: number[] = []
  score = 0
  banked = 0
  gulps = 0
  pecks = 0
  /** Mission progress (MISSION[level]): eggs toward it, and whether it's done. */
  mission = { have: 0, done: false }
  sneaky = 0
  private sneakyAt: number[] = []
  /** After any peck nobody pecks again for a moment (time to get away). */
  grace = 0
  lost = 0
  /** Seconds the chickens run from you (golden egg). */
  flee = 0
  /** Seconds a rotten egg keeps you slow. */
  slow = 0
  /** Which golden eggs have come out. */
  private goldOut = 0
  private layT = 0
  private loopAt = 0
  private rand: () => number
  events: EggEvent[] = []

  constructor(levelId: LevelId, seed: number, spots: EggSpots) {
    this.levelId = levelId
    this.level = LEVELS[levelId]
    this.spots = spots
    this.rand = mulberry32(seed)
    // Three boxes start with an egg, the ground nests one each (one blue, one rotten).
    const boxes = [...spots.boxes.keys()].sort(() => this.rand() - 0.5).slice(0, 3)
    for (const i of boxes) this.addEgg(i, this.rand() < 0.5 ? 'white' : 'brown')
    const special = spots.ground.map((_, i) => i).sort(() => this.rand() - 0.5)
    spots.ground.forEach((_, i) => this.addEgg(spots.boxes.length + i, i === special[0] ? 'blue' : i === special[1] ? 'rotten' : this.rand() < 0.5 ? 'white' : 'brown'))
    for (let i = 0; i < this.level.hens; i++) {
      const [hx, hz] = henHome(i)
      this.chickens.push({ kind: 'hen', x: hx, z: hz, heading: this.rand() * 6.28, mode: 'roam', t: this.rand() * 2, speed: 0, homeX: hx, homeZ: hz, tx: hx, tz: hz, peck: 0, calm: 0 })
    }
    if (this.level.rooster) {
      const [rx, rz] = ROOSTER_LOOP[0]
      this.chickens.push({ kind: 'rooster', x: rx, z: rz, heading: 0, mode: 'roam', t: 0, speed: 0, homeX: rx, homeZ: rz, tx: rx, tz: rz, peck: 0, calm: 0 })
    }
  }

  /** Nest index: boxes first, then the ground nests. */
  nestPos(nest: number): P3 {
    const b = this.spots.boxes
    return nest < b.length ? b[nest] : this.spots.ground[nest - b.length]
  }
  nestName(nest: number) {
    return nest < this.spots.boxes.length ? 'the nest boxes' : GROUND_NESTS[nest - this.spots.boxes.length].name
  }
  private addEgg(nest: number, kind: EggKind) {
    const p = this.nestPos(nest)
    let e = this.eggs.find((x) => x.nest === nest)
    if (!e) this.eggs.push((e = { nest, kind, alive: true, x: p.x, y: p.y, z: p.z, refill: 0 }))
    e.kind = kind
    e.alive = true
    e.refill = 0
    return e
  }

  /** Your speed now, as a share of the snake's own: lumps and a rotten egg slow you. */
  speedFactor() {
    return (1 - BELLY_SLOW * this.belly.length) * (this.slow > 0 ? ROTTEN.slow : 1)
  }
  /** Is the snake hidden from a chicken this far away? */
  hidden(s: SnakeIn, dist: number) {
    const cover = inGrass(s.x, s.z) || underShelf(s.x, s.y, s.z, this.spots.floorY)
    if (s.coiled) return dist > (cover ? 1.2 : 2.5)
    return cover && dist > 4
  }
  /** Is this chicken looking away (you're behind her) or head down pecking? Close up she feels you anyway. */
  blind(c: Chicken, s: SnakeIn, d: number) {
    if (d < EYES.feel || c.mode !== 'roam') return false
    if (c.peck > EYES.headDown) return true
    let a = Math.atan2(s.x - c.x, s.z - c.z) - c.heading
    a = Math.atan2(Math.sin(a), Math.cos(a))
    return Math.abs(a) > EYES.half
  }
  get bellyPoints() {
    return this.belly.reduce((n, k) => n + EGG_POINTS[k], 0)
  }

  tick(dt: number, elapsed: number, s: SnakeIn) {
    this.flee = Math.max(0, this.flee - dt)
    this.grace = Math.max(0, this.grace - dt)
    if (this.flee === 0 && this.chickens.some((c) => c.mode === 'flee')) {
      for (const c of this.chickens) if (c.mode === 'flee') this.setMode(c, 'return')
      this.events.push({ kind: 'fleeOver' })
    }
    this.slow = Math.max(0, this.slow - dt)
    for (let i = 0; i < this.bellyAge.length; i++) this.bellyAge[i] += dt

    // Eat: an egg by your nose (further while striking).
    const reach = s.striking ? REACH.strike : REACH.r
    for (const e of this.eggs) {
      if (!e.alive || !near(e, s, reach) || Math.abs(e.y - s.y) > REACH.dy) continue
      if (this.belly.length >= BELLY_MAX) {
        if (!this.events.some((x) => x.kind === 'full')) this.events.push({ kind: 'full' })
        break
      }
      e.alive = false
      e.refill = e.nest >= this.spots.boxes.length ? REFILL : 0
      this.gulps++
      if (e.kind === 'rotten') this.slow = ROTTEN.t
      else {
        this.belly.push(e.kind)
        this.bellyAge.push(0)
      }
      if (e.kind === 'gold') {
        this.flee = GOLD_FLEE
        for (const c of this.chickens) this.setMode(c, 'flee')
        this.events.push({ kind: 'flee' })
      }
      this.events.push({ kind: 'gulp', egg: e.kind, x: e.x, y: e.y, z: e.z, belly: this.belly.length })
    }

    // Bank at the rocks.
    if (this.belly.length && near(s, DEN, DEN.r)) {
      const points = this.bellyPoints
      this.events.push({ kind: 'bank', eggs: this.belly.length, points })
      this.score += points
      this.banked += this.belly.length
      const m = MISSION[this.levelId]
      if (!this.mission.done) {
        this.mission.have = this.levelId === 'hatchling' ? Math.max(this.mission.have, this.belly.length) : this.mission.have + this.belly.length
        if (this.mission.have >= m.need) {
          this.mission.done = true
          this.score += m.bonus
          this.events.push({ kind: 'mission', text: m.text, bonus: m.bonus })
        }
      }
      this.belly.length = 0
      this.bellyAge.length = 0
    }

    // New eggs: the hens lay in the boxes, and the ground nests fill again.
    this.layT += dt
    const inBoxes = this.eggs.filter((e) => e.alive && e.nest < this.spots.boxes.length).length
    if (this.layT >= this.level.layEvery && inBoxes < 4) {
      this.layT = 0
      const free = this.spots.boxes.map((_, i) => i).filter((i) => !this.eggs.some((e) => e.nest === i && e.alive))
      if (free.length) {
        const nest = free[Math.floor(this.rand() * free.length)]
        const kind: EggKind = this.rand() < 0.12 ? 'blue' : this.rand() < 0.5 ? 'white' : 'brown'
        const e = this.addEgg(nest, kind)
        this.events.push({ kind: 'lay', nest, egg: kind, x: e.x, y: e.y, z: e.z })
      }
    }
    for (const e of this.eggs) {
      if (e.alive || e.refill <= 0) continue
      e.refill -= dt
      if (e.refill <= 0) {
        this.addEgg(e.nest, this.rand() < 0.15 ? 'rotten' : this.rand() < 0.5 ? 'white' : 'brown')
        this.events.push({ kind: 'refill', nest: e.nest })
      }
    }
    // Golden eggs, out in the yard where you have to go and get them.
    if (this.goldOut < GOLD_AT.length && elapsed >= GOLD_AT[this.goldOut]) {
      this.goldOut++
      const g = this.spots.boxes.length
      const options = this.spots.ground.map((_, i) => g + i).filter((n) => !this.eggs.some((e) => e.nest === n && e.alive && e.kind === 'gold'))
      const nest = options[Math.floor(this.rand() * options.length)]
      const e = this.addEgg(nest, 'gold')
      this.events.push({ kind: 'gold', nest, name: this.nestName(nest), x: e.x, y: e.y, z: e.z })
    }

    this.chickens.forEach((c, i) => this.moveChicken(c, i, dt, s))

    // Sneaky: right past a hen (one that would chase) and she's none the wiser.
    if (this.level.chase && this.flee === 0) {
      this.chickens.forEach((c, i) => {
        if (c.mode !== 'roam' || c.calm > 0 || !near(c, s, SNEAKY.r) || (this.sneakyAt[i] ?? -99) > elapsed - SNEAKY.every) return
        const d = Math.hypot(c.x - s.x, c.z - s.z)
        if (!this.hidden(s, d) && !this.blind(c, s, d)) return
        this.sneakyAt[i] = elapsed
        this.sneaky++
        this.events.push({ kind: 'sneaky', chicken: i, x: c.x, z: c.z })
      })
    }
  }

  private setMode(c: Chicken, mode: ChickenMode) {
    c.mode = mode
    c.t = 0
  }

  private moveChicken(c: Chicken, i: number, dt: number, s: SnakeIn) {
    c.t += dt
    c.peck = Math.max(0, c.peck - dt * 2)
    c.calm = Math.max(0, c.calm - dt)
    const rooster = c.kind === 'rooster'
    const d = Math.hypot(s.x - c.x, s.z - c.z)
    const sight = rooster ? ROOSTER.sight : this.level.sight
    const sees = this.level.chase && this.flee === 0 && c.calm === 0 && d < sight && !this.hidden(s, d) && !this.blind(c, s, d)
    let want = 0
    switch (c.mode) {
      case 'roam': {
        if (sees) { this.setMode(c, 'alert'); this.events.push({ kind: 'alert', chicken: i }); break }
        if (rooster) {
          // Strut the loop.
          const [tx, tz] = ROOSTER_LOOP[this.loopAt]
          c.tx = tx
          c.tz = tz
          if (Math.hypot(tx - c.x, tz - c.z) < 0.6) this.loopAt = (this.loopAt + 1) % ROOSTER_LOOP.length
          want = ROOSTER.walk
        } else {
          // Scratch about near home: walk a bit, peck a bit.
          if (c.t > 2.5 + (i % 3)) {
            c.t = 0
            const a = this.rand() * Math.PI * 2, r = this.rand() * HEN.home
            c.tx = c.homeX + Math.cos(a) * r
            c.tz = c.homeZ + Math.sin(a) * r
          }
          const dd = Math.hypot(c.tx - c.x, c.tz - c.z)
          want = dd > 0.3 ? HEN.walk : 0
          if (want === 0 && this.rand() < dt * 0.8) c.peck = 1
          // On Hatchling a hen that comes face to face with you just flaps and clucks.
          if (!this.level.chase && d < 1.6 && c.t > 0.5) { this.events.push({ kind: 'alert', chicken: i }); c.t = -1.5 }
        }
        break
      }
      case 'alert':
        // Puffed up, looking at you: the warning before the chase.
        c.heading = Math.atan2(s.x - c.x, s.z - c.z)
        if (c.t >= HEN.alert) this.setMode(c, sees || d < sight * 1.2 ? 'chase' : 'roam')
        break
      case 'chase': {
        c.tx = s.x
        c.tz = s.z
        want = rooster ? ROOSTER.run : this.level.henRun
        const lost = (d > sight * 1.6 || this.hidden(s, d)) && c.t > 0.6
        if (lost || c.t > HEN.giveUp + (rooster ? 2 : 0)) { this.setMode(c, 'return'); c.calm = HEN.calmAfterGiveUp; this.events.push({ kind: 'giveUp', chicken: i }); break }
        if (d < HEN.pecked && this.grace === 0) this.peck(c, i, s)
        break
      }
      case 'rest':
        // Just pecked you: back off and fluff up before anything else.
        c.tx = c.homeX
        c.tz = c.homeZ
        want = HEN.walk * 1.5
        if (c.t > HEN.rest) this.setMode(c, 'roam')
        break
      case 'return':
        c.tx = c.homeX
        c.tz = c.homeZ
        want = HEN.walk * 1.6
        if (sees && c.t > 1.2) { this.setMode(c, 'alert'); this.events.push({ kind: 'alert', chicken: i }); break }
        if (Math.hypot(c.homeX - c.x, c.homeZ - c.z) < 1) this.setMode(c, 'roam')
        break
      case 'flee': {
        // Away from you, flapping.
        const a = Math.atan2(c.x - s.x, c.z - s.z)
        c.tx = c.x + Math.sin(a) * 3
        c.tz = c.z + Math.cos(a) * 3
        want = d < 9 ? 3 : 0
        break
      }
    }
    // Step towards the target, turning smoothly.
    const dx = c.tx - c.x, dz = c.tz - c.z, dd = Math.hypot(dx, dz)
    c.speed += (want - c.speed) * Math.min(1, dt * 6)
    if (dd > 0.05 && c.speed > 0.01) {
      const h = Math.atan2(dx, dz)
      let turn = h - c.heading
      turn = Math.atan2(Math.sin(turn), Math.cos(turn))
      c.heading += Math.max(-dt * 8, Math.min(dt * 8, turn))
      const step = Math.min(dd, c.speed * dt)
      c.x += Math.sin(c.heading) * step
      c.z += Math.cos(c.heading) * step
    }
    // Keep out of the barn and inside the yard.
    if (insideCoop(c.x, c.z, 0.35)) {
      const [lx, lz] = worldToCoop(c.x, c.z)
      const ex = COOP.halfX + 0.36 - Math.abs(lx), ez = COOP.halfZ + 0.36 - Math.abs(lz)
      const [nx, nz] = ex < ez ? [Math.sign(lx) * (COOP.halfX + 0.36), lz] : [lx, Math.sign(lz) * (COOP.halfZ + 0.36)]
      ;[c.x, c.z] = coopToWorld(nx, nz)
    }
  }

  private peck(c: Chicken, i: number, s: SnakeIn) {
    this.pecks++
    const rooster = c.kind === 'rooster'
    if (rooster && this.belly.length) {
      // The rooster runs you all the way home, and you cough up the lot.
      const lost = this.belly.length
      this.lost += lost
      this.belly.length = 0
      this.bellyAge.length = 0
      this.events.push({ kind: 'chasedHome', lost })
    } else {
      let lost = 0
      if (this.level.loss === 'one' && this.belly.length) {
        lost = 1
        this.lost++
        this.belly.pop()
        this.bellyAge.pop()
      }
      this.events.push({ kind: 'peck', chicken: i, lost, fromX: c.x, fromZ: c.z })
    }
    void s
    c.peck = 1
    c.calm = HEN.rest + HEN.calm
    if (this.levelId !== 'hatchling' && !this.mission.done) this.mission.have = 0
    this.grace = HEN.grace
    this.setMode(c, 'rest')
  }

  /** Stars for a score on this level (0 to 3). */
  stars(score = this.score) {
    return starsFor(this.levelId, score)
  }
}

export function starsFor(level: LevelId, score: number) {
  return LEVELS[level].stars.filter((n) => score >= n).length
}
