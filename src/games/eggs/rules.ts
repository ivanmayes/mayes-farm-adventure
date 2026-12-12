/**
 * Egg Raid ("Chicken Snake"): the rules, as pure TypeScript so Node checks can
 * play whole rounds. You're the black rat snake from the rock pile west of the
 * farmyard. The hens lay in the chicken coop's nest boxes and around the yard;
 * slither in, swallow eggs whole, and get back to the rocks to bank them
 * before a hen pecks you. Every egg you carry is a lump that slows you down.
 *
 *   const s = new EggSession('rat', seed, spots)   // spots: eggSpots(hm) (spots.ts)
 *   s.tick(dt, elapsed, snake)                     // every frame; read s.events
 *
 * The plan and the numbers are in the pitch (thread "Plan the snake eats eggs
 * game", https://claude.ai/artifact/VuYKgaWhe32H5q2Gk39yBx); tune them with the kids.
 */
import { mulberry32 } from '../../world/geometry'
import { COOP as HEN_HOUSE, NEST_ROW, RUN, coopToWorld, worldToCoop } from '../../world/chickens/coop'

export const EGG_ID = 'egg-raid'
export const ROUND = 150
/** Most eggs you can carry at once. */
export const BELLY_MAX = 5
/** Each egg you carry takes this much off your speed. */
export const BELLY_SLOW = 0.07

// ---- The hen house: the farm's chicken coop (src/world/chickens/coop.ts) ----

/**
 * The coop in its own frame (local x across the front, z out of the front where the pop door
 * and the hens' ramp are). The nest boxes are a row of three on its east (+x) wall; a row of small
 * square bales against their front is the way up to the eggs. It stands on posts:
 * the gap under the floor is a hiding place.
 */
export const COOP = {
  x: HEN_HOUSE.position[0], z: HEN_HOUSE.position[1], rot: HEN_HOUSE.rotation,
  halfX: HEN_HOUSE.size[0] / 2, halfZ: HEN_HOUSE.size[1] / 2, floor: HEN_HOUSE.floor,
}
export { coopToWorld, worldToCoop }

/**
 * Hay bales up to the nest boxes (Ivan 2026-12-12: the old board was a weird way up). The yard
 * rises toward the nest boxes, so one row of small square bales lying along the nest row brings
 * you right up under the nest lips: hop up and slither along the top to all three boxes.
 * Sizes in metres, local frame; `x0` is the bales' face against the nest row.
 */
export const BALES = {
  /** Across (x), tall (y), long (z, along the nest row). */
  w: 0.46, h: 0.36, l: 0.94,
  x0: NEST_ROW.x + NEST_ROW.depth + 0.03,
  z: 0,
}
/** The bales' top stays at least this far under the eggs in the nest boxes. */
export const NEST_TOP_GAP = 0.14
/** Local x of the bales' middle and of their outer face. */
export const BALE_TOP_X = BALES.x0 + BALES.w / 2
export const BALE_OUT_X = BALES.x0 + BALES.w

/** The snake's rocks (place 'snake-den'): bring eggs back inside this to bank them. */
export const DEN = { x: -169.5, z: -560.0, r: 2.3 }
/** The start ring: on the grass by the rocks. */
export const START = { x: -174.6, z: -560.6, radius: 1.4 }
/** Go further than this from the ring and the raid is off. */
export const LEAVE_RADIUS = 60

/**
 * Nests on the ground around the yard: hens that won't use the boxes lay where they like.
 * A `clutch` is a hidden nest with that many eggs: one trip can fill your belly there,
 * so raiding the yard is another way to win, away from the hens at the coop.
 * Checked clear of buildings, props and water by tools/check-eggs.ts.
 */
export const GROUND_NESTS: { id: string; name: string; x: number; z: number; clutch?: number }[] = [
  { id: 'hay', name: 'the hay ring by the big barn', x: -162.4, z: -578.2 },
  { id: 'tank', name: 'the stock tank', x: -136.6, z: -579.4 },
  { id: 'pole-shed', name: 'the gravel yard', x: -144.6, z: -549.4 },
  { id: 'bales', name: 'the wrapped bales', x: -202.3, z: -532.2 },
  { id: 'grass', name: 'the long grass by the woods', x: -213.2, z: -557.6, clutch: 3 },
  { id: 'under-coop', name: 'under the hen house', x: 0, z: 0 },
  { id: 'run', name: 'behind the chicken run', x: 0, z: 0 },
  { id: 'shed-grass', name: 'the long grass by the west shed', x: -181.6, z: -549.2, clutch: 2 },
]
{
  // Under the hen house, between the posts, and tucked behind the wire run (the hens scratch out front).
  const set = (id: string, lx: number, lz: number) => {
    const n = GROUND_NESTS.find((g) => g.id === id)!
    ;[n.x, n.z] = coopToWorld(lx, lz)
  }
  set('under-coop', -0.45, -0.35)
  set('run', -COOP.halfX - 2.4, -COOP.halfZ - 0.55)
}
/** Where each egg of a nest sits, from its middle: one in the middle, or a little ring for a clutch. */
export function clutchOffsets(n: number): [number, number][] {
  if (n <= 1) return [[0, 0]]
  return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2 + 0.4; return [Math.sin(a) * 0.075, Math.cos(a) * 0.075] as [number, number] })
}

/** Long grass where a still snake is hard to see (drawn as tall tufts). */
export const GRASS: { x: number; z: number; r: number }[] = [
  { x: -213.6, z: -556.4, r: 6.5 },
  { x: -207.8, z: -567.5, r: 4 },
  { x: -199.5, z: -582.5, r: 3.6 },
  // Round the rocks, and by the west shed on the way to the coop (off the drive).
  { x: -172.5, z: -564.5, r: 3.2 },
  { x: -181.5, z: -549.5, r: 2.8 },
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
  hatchling: { name: 'Hatchling', hens: 1, rooster: false, chase: false, sight: 0, henRun: 0, loss: 'none', guide: true, layEvery: 8, stars: [6, 12, 18] },
  rat: { name: 'Rat snake', hens: 2, rooster: false, chase: true, sight: 7, henRun: 2.7, loss: 'one', guide: false, layEvery: 11, stars: [7, 14, 21] },
  king: { name: 'King of the coop', hens: 3, rooster: true, chase: true, sight: 9, henRun: 3.2, loss: 'one', guide: false, layEvery: 13, stars: [7, 14, 21] },
}

export const ROOSTER = { sight: 11, run: 4.1, walk: 1.0 }
export const HEN = { walk: 0.7, home: 7, alert: 0.8, giveUp: 5, pecked: 0.7, rest: 3, calm: 6, calmAfterGiveUp: 3, grace: 2 }
/** Seconds the chickens run from you after a golden egg. */
export const GOLD_FLEE = 8
export const GOLD_AT = [40, 95]
/** Seconds a rotten egg makes you sluggish, and how much. */
export const ROTTEN = { t: 3, slow: 0.55 }
/** Reach for an egg from the snake's feet: sideways, and up or down. */
export const REACH = { r: 0.55, strike: 0.85, dy: 0.5 }
/** A ground nest fills again this long after you take its egg. */
export const REFILL = 28

export type EggKind = 'white' | 'brown' | 'blue' | 'gold' | 'rotten'
export const EGG_POINTS: Record<EggKind, number> = { white: 1, brown: 1, blue: 2, gold: 3, rotten: 0 }

export interface P3 { x: number; y: number; z: number }
/** Where things are on this farm (spots.ts works them out from the heightmap). */
export interface EggSpots {
  /** Nest boxes, left to right, world positions of the straw's top. */
  boxes: P3[]
  /** One spot per ground egg (a clutch has several), and which GROUND_NESTS nest each is in. */
  ground: P3[]
  groundNest: number[]
  /** The middle of each of GROUND_NESTS, on the ground. */
  nests: P3[]
  /** Ground height the coop stands on (its posts, the bales, the gap under it). */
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
/** Under the hen house, between its posts, below the floor. */
export function underCoop(x: number, y: number, z: number, floorY: number) {
  const [lx, lz] = worldToCoop(x, z)
  return Math.abs(lx) < COOP.halfX && Math.abs(lz) < COOP.halfZ && y < floorY + COOP.floor - 0.15
}
/** Half-size of the ground the chickens keep off round the hen house (the nest row and bales on +x, the wire run on -x), local frame. */
function coopKeepOut(lx: number) {
  return { hx: lx > 0 ? BALE_OUT_X + 0.3 : COOP.halfX + RUN.length + 0.3, hz: COOP.halfZ + 0.35 }
}
/** Where the hens scratch about: round the front of the coop by the feeder, and by the nest boxes. */
export function henHome(i: number): [number, number] {
  const spots: [number, number][] = [[-0.6, COOP.halfZ + 1.8], [2.6, 1.6], [0.9, COOP.halfZ + 2.8]]
  const [lx, lz] = spots[i % spots.length]
  return coopToWorld(lx, lz)
}
/** The rooster struts this loop round the hen yard. */
export const ROOSTER_LOOP: [number, number][] = [[-178, -541], [-171, -551], [-158, -546], [-160, -534], [-174, -533]]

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
    // Two boxes start with an egg (the hens lay in the third), the ground nests one each (one blue, one rotten).
    const boxes = [...spots.boxes.keys()].sort(() => this.rand() - 0.5).slice(0, 2)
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
    return nest < this.spots.boxes.length ? 'the nest boxes' : GROUND_NESTS[this.spots.groundNest[nest - this.spots.boxes.length]].name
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
    const cover = inGrass(s.x, s.z) || underCoop(s.x, s.y, s.z, this.spots.floorY)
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

    // Eat: the egg nearest your nose (further while striking), one at a time (nests and clutches sit close together).
    const reach = s.striking ? REACH.strike : REACH.r
    let nearest: Egg | null = null, nd = Infinity
    for (const e of this.eggs) {
      if (!e.alive || !near(e, s, reach) || Math.abs(e.y - s.y) > REACH.dy) continue
      const d = Math.hypot(e.x - s.x, e.z - s.z)
      if (d < nd) { nd = d; nearest = e }
    }
    for (const e of nearest ? [nearest] : []) {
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
    // Keep out of the hen house (and its nest boxes).
    {
      const [lx, lz] = worldToCoop(c.x, c.z)
      const { hx, hz } = coopKeepOut(lx)
      if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
        const ex = hx - Math.abs(lx), ez = hz - Math.abs(lz)
        const [nx, nz] = ex < ez ? [Math.sign(lx) * (hx + 0.01), lz] : [lx, Math.sign(lz) * (hz + 0.01)]
        ;[c.x, c.z] = coopToWorld(nx, nz)
      }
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
