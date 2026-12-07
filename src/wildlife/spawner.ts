/**
 * Who is out on the farm, and where.
 *
 * Residents (deer, elk, coyote, bear, vultures, heron, hawk, eagle) are seeded once
 * from a fixed seed, so a herd lives in the same corner every visit. Each gets a
 * home range: a bed in the woods and feeding spots, and walks between them by the clock.
 *
 * Ambient critters (rabbits, squirrels, songbirds, frogs, bats, raccoons...) appear
 * in 32 m tiles in a ring 40 to 140 m round the player, out of view, and are dropped
 * past 170 m. Each tile hashes to the same critters, so the squirrel tree has its
 * squirrel when you come back.
 *
 * Rare species (elk, bear, bald eagle) are rolled per day: at load and whenever the
 * clock passes dawn. `forced` (from #wildlife=elk) puts them out regardless.
 */
import type { Season } from '../world/time'
import { mulberry32 } from '../world/geometry'
import { CELL, cellAt, cellCentre, type Habitat } from './habitat'
import { activity, pickModel, SPECIES, type Species } from './species'
import { canStand, FLYOVER, spreadAlarm, step, type Agent, type Env, type Threat, type TreeIndex } from './brain'

export const TILE = 32
export const RING_MIN = 40
export const RING_MAX = 140
export const DESPAWN = 170
export const AMBIENT_CAP = 40
/** The clock passing this hour starts a new day for the rare-animal roll. */
const DAWN = 7

export interface PopulationOptions {
  seed: number
  /** Model ids that were built (manifest.json). */
  available: Set<string>
  trees: TreeIndex
  /** Rare species forced out (#wildlife=elk). */
  forced?: string[]
  /** Calendar day for the rare roll (default today). */
  date?: Date
  wet?: (x: number, z: number) => boolean
  /** Habitat scores are only sampled near the farm: a species with no cell gets no animals. */
  species?: Species[]
}

/** Small integer hash -> 0..1. */
export function hash3(a: number, b: number, c: number) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const hashStr = (s: string) => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

interface AmbientTile {
  key: string
  tx: number
  tz: number
  /** Species already rolled in for this visit (index), so one that ran off doesn't reappear. */
  spawned: Set<number>
  /** Activity bucket the tile was last synced at. */
  bucket: number
}

export class Population {
  readonly agents: Agent[] = []
  readonly residents: Agent[] = []
  readonly species: Species[]
  readonly env: Env
  readonly models = new Map<Species, string>()
  /** Rare species out today. */
  readonly rare: Record<string, boolean> = {}
  dayKey = ''
  private dawns = 0
  private lastHour = NaN
  private season: Season | null = null
  private tiles = new Map<string, AmbientTile>()
  private nextId = 1
  private maxScore = new Map<Species, number>()
  private tileScores = new Map<string, Float32Array>()
  private forced: Set<string>
  private date: Date

  readonly h: Habitat
  private readonly opts: PopulationOptions

  constructor(h: Habitat, opts: PopulationOptions) {
    this.h = h
    this.opts = opts
    this.forced = new Set(opts.forced ?? [])
    this.date = opts.date ?? new Date()
    this.species = (opts.species ?? SPECIES).filter((sp) => {
      const m = pickModel(sp, opts.available)
      if (m) this.models.set(sp, m)
      return m !== null
    })
    this.env = { h, trees: opts.trees, hour: 12, season: 'summer', wet: opts.wet, rand: mulberry32(opts.seed ^ 0x5eed) }
    for (const sp of this.species) this.maxScore.set(sp, this.scanMax(sp))
    this.seedResidents()
    // #wildlife=goose: a flock of them over you in a few seconds.
    if (this.species.some((sp) => sp.flyover && this.forced.has(sp.id))) this.flyoverIn = 3
  }

  get ambientCount() {
    return this.agents.length - this.residents.length - this.flyoverCount
  }

  private scanMax(sp: Species) {
    let m = 0
    const { h } = this
    for (let i = 0; i < h.n * h.n; i++) if (h.zone[i]) m = Math.max(m, sp.score(h, i))
    return m
  }

  private makeAgent(sp: Species, x: number, z: number, rand: () => number, resident: boolean): Agent {
    const tints = sp.tints?.length ?? 0
    return {
      id: this.nextId++, sp, model: this.models.get(sp)!, tint: tints ? Math.floor(rand() * tints) : -1, scale: 0.88 + rand() * 0.24,
      x, z, lift: 0, heading: rand() * Math.PI * 2, speed: 0, state: 'forage', timer: rand() * 10, meter: 0,
      tx: x, tz: z, tLift: 0, resident, present: true, hidden: false, home: null, leader: null, ax: x, az: z,
      event: null, verb: rand() < 0.6 ? 'eat' : 'idle', thx: x, thz: z, seed: rand(), owed: 0,
    }
  }

  /** A spot near (cx, cz) the species likes and can stand on, or null. */
  private spotNear(sp: Species, cx: number, cz: number, spread: number, rand: () => number, tries = 30): [number, number] | null {
    for (let t = 0; t < tries; t++) {
      const g = () => (rand() + rand() + rand() - 1.5) * 0.8
      const x = cx + g() * spread + (rand() - 0.5) * 8, z = cz + g() * spread + (rand() - 0.5) * 8
      const i = cellAt(this.h, x, z)
      if (i >= 0 && this.h.zone[i] && sp.score(this.h, i) > 0 && this.standable(sp, x, z)) return [x, z]
    }
    return null
  }

  private standable(sp: Species, x: number, z: number) {
    if (sp.body === 'soar' || sp.body === 'bat') return true
    return canStand(this.env, x, z)
  }

  /** Nearest cell within `max` metres that passes `ok`, searching outwards. */
  private nearestCell(x: number, z: number, max: number, ok: (i: number) => boolean): number {
    const { h } = this
    const c0 = Math.floor((x + h.half) / CELL), r0 = Math.floor((z + h.half) / CELL)
    for (let ring = 0; ring * CELL <= max; ring++) {
      for (let dc = -ring; dc <= ring; dc++) {
        for (let dr = -ring; dr <= ring; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue
          const c = c0 + dc, r = r0 + dr
          if (c < 0 || r < 0 || c >= h.n || r >= h.n) continue
          const i = r * h.n + c
          if (ok(i)) return i
        }
      }
    }
    return -1
  }

  private seedResidents() {
    const { h } = this
    const N = h.n * h.n
    this.species.forEach((sp, si) => {
      if (!sp.resident) return
      const rand = mulberry32(this.opts.seed * 31 + si * 7919)
      // Weighted draw of group centres: score, near the farm, inside it counts triple.
      const cum = new Float64Array(N)
      let total = 0
      for (let i = 0; i < N; i++) {
        if (h.zone[i]) total += sp.score(h, i) * (1 + 2 * h.inside[i])
        cum[i] = total
      }
      if (total <= 0) return
      const draw = () => {
        const v = rand() * total
        let lo = 0, hi = N - 1
        while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < v) lo = mid + 1; else hi = mid }
        return cellCentre(h, lo)
      }
      const centres: [number, number][] = []
      for (let g = 0; g < sp.groups; g++) {
        let c = draw()
        for (let t = 0; t < 60 && centres.some((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 140); t++) c = draw()
        centres.push(c)
        const size = sp.groupSize[0] + Math.floor(rand() * (sp.groupSize[1] - sp.groupSize[0] + 1))
        const home = this.makeHome(sp, c, rand)
        let leader: Agent | null = null
        for (let m = 0; m < size; m++) {
          const p = (sp.spread > 0 && this.spotNear(sp, c[0], c[1], sp.spread, rand)) || c
          const a = this.makeAgent(sp, p[0], p[1], rand, true)
          a.home = home
          a.ax = c[0]; a.az = c[1]
          if (leader) a.leader = leader
          else {
            leader = a
            if (sp.leaderModel && this.opts.available.has(sp.leaderModel) && rand() < 0.6) a.model = sp.leaderModel
          }
          if (sp.body === 'soar') {
            a.tLift = sp.perch![0] + rand() * (sp.perch![1] - sp.perch![0])
            a.lift = a.tLift
            a.x = c[0] + home.range
            a.z = c[1]
            a.verb = 'glide'
          }
          this.residents.push(a)
          this.agents.push(a)
        }
      }
    })
  }

  private makeHome(sp: Species, c: [number, number], rand: () => number) {
    const { h } = this
    if (sp.body === 'soar') return { bed: c, feeds: [c], cx: c[0], cz: c[1], range: 50 + rand() * 40 }
    const bedCell = this.nearestCell(c[0], c[1], 200, (i) => h.cover[i] > 0.45 && h.zone[i] === 1 && canStand(this.env, ...cellCentre(h, i)))
    const bed = bedCell >= 0 ? cellCentre(h, bedCell) : c
    const feeds: [number, number][] = []
    for (let k = 0; k < 3; k++) {
      const p = this.spotNear(sp, c[0], c[1], 60, rand)
      if (p) feeds.push(p)
    }
    if (!feeds.length) feeds.push(c)
    return { bed, feeds, cx: c[0], cz: c[1], range: 80 }
  }

  /** Roll today's rare animals: the same day and dawn count always gives the same answer. */
  private rollDay() {
    const d = this.date
    this.dayKey = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}+${this.dawns}`
    const rand = mulberry32(this.opts.seed + hashStr(this.dayKey))
    for (const sp of SPECIES) {
      if (!sp.rare) continue
      const roll = rand()
      this.rare[sp.id] = this.forced.has(sp.id) || roll < sp.rare[this.season ?? 'summer']
    }
  }

  private isOut(sp: Species, season: Season) {
    if (!sp.seasons.includes(season) && !this.forced.has(sp.id)) return false
    return !sp.rare || this.rare[sp.id]
  }

  /**
   * Once a frame (or a few times a second): day roll, residents in or out, ambient ring.
   * `inView` says whether the camera sees a point (new critters appear out of sight).
   */
  update(px: number, pz: number, hour: number, season: Season, inView: (x: number, z: number) => boolean) {
    this.env.hour = hour
    this.env.season = season
    const first = this.season === null
    let reroll = season !== this.season
    if (!Number.isNaN(this.lastHour) && this.lastHour < DAWN && hour >= DAWN && hour - this.lastHour < 12) {
      this.dawns++
      reroll = true
    }
    this.lastHour = hour
    if (reroll) {
      this.season = season
      this.rollDay()
      for (const a of this.residents) {
        const out = this.isOut(a.sp, season)
        if (out && !a.present) {
          // Back from wherever it was: start at home.
          a.x = a.home?.bed[0] ?? a.x; a.z = a.home?.bed[1] ?? a.z
          a.state = 'rest'; a.meter = 0; a.hidden = false; a.lift = a.sp.body === 'soar' ? a.tLift : 0
        }
        a.present = out
        a.hidden = !out
        // First look at the farm: whoever is asleep is already in bed.
        if (first && out && a.home && a.sp.body !== 'soar' && activity(a.sp, hour, season) < 0.3) {
          a.x = a.home.bed[0] + (a.seed - 0.5) * 10; a.z = a.home.bed[1] + (((a.seed * 7) % 1) - 0.5) * 10
          if (!canStand(this.env, a.x, a.z)) { a.x = a.home.bed[0]; a.z = a.home.bed[1] }
          a.state = 'rest'; a.verb = 'idle'; a.timer = 20 + a.seed * 30
        }
      }
    }
    this.updateAmbient(px, pz, hour, season, inView)
  }

  /** Mean liking of a tile's cells per species, 0..1 (cached per tile). */
  private scoresFor(tx: number, tz: number, key: string) {
    let s = this.tileScores.get(key)
    if (s) return s
    s = new Float32Array(this.species.length)
    const { h } = this
    this.species.forEach((sp, si) => {
      if (sp.resident) return
      const max = this.maxScore.get(sp)!
      if (max <= 0) return
      let sum = 0
      for (let dz = 0; dz < TILE / CELL; dz++) {
        for (let dx = 0; dx < TILE / CELL; dx++) {
          const i = cellAt(h, tx * TILE + (dx + 0.5) * CELL, tz * TILE + (dz + 0.5) * CELL)
          if (i >= 0 && h.zone[i]) sum += Math.min(1, sp.score(h, i) / max)
        }
      }
      s![si] = sum / (TILE / CELL) ** 2
    })
    if (this.tileScores.size > 4000) this.tileScores.clear()
    this.tileScores.set(key, s)
    return s
  }

  private updateAmbient(px: number, pz: number, hour: number, season: Season, inView: (x: number, z: number) => boolean) {
    // Drop critters and tiles that are far behind.
    for (let k = this.agents.length - 1; k >= 0; k--) {
      const a = this.agents[k]
      if (!a.resident && a.tile !== FLYOVER && Math.hypot(a.x - px, a.z - pz) > DESPAWN) this.agents.splice(k, 1)
    }
    for (const [key, t] of this.tiles) {
      if (Math.hypot((t.tx + 0.5) * TILE - px, (t.tz + 0.5) * TILE - pz) > DESPAWN) this.tiles.delete(key)
    }
    const bucket = Math.floor(hour * 2) + (season === 'summer' ? 0 : season === 'fall' ? 100 : season === 'winter' ? 200 : 300)
    const t0 = Math.floor((px - RING_MAX) / TILE), t1 = Math.floor((px + RING_MAX) / TILE)
    const u0 = Math.floor((pz - RING_MAX) / TILE), u1 = Math.floor((pz + RING_MAX) / TILE)
    // Nearest tiles first, so a full cap leaves the far edge empty rather than one side.
    const todo: { tx: number; tz: number; d: number }[] = []
    for (let tx = t0; tx <= t1; tx++) {
      for (let tz = u0; tz <= u1; tz++) {
        const d = Math.hypot((tx + 0.5) * TILE - px, (tz + 0.5) * TILE - pz)
        if (d >= RING_MIN && d <= RING_MAX) todo.push({ tx, tz, d })
      }
    }
    todo.sort((p, q) => p.d - q.d)
    for (const { tx, tz, d } of todo) {
      const key = `${tx},${tz}`
      let tile = this.tiles.get(key)
      if (tile && tile.bucket === bucket) continue
      if (inView((tx + 0.5) * TILE, (tz + 0.5) * TILE) && d < 100) continue // appear out of sight (or far enough not to pop)
      if (!tile) this.tiles.set(key, (tile = { key, tx, tz, spawned: new Set(), bucket }))
      // A tile that ran into the cap is tried again on the next update.
      tile.bucket = this.syncTile(tile, season, hour) ? bucket : -1
    }
  }

  /** Spawn the critters a tile should hold now; let go of those whose time is over. False when the cap cut it short. */
  private syncTile(tile: AmbientTile, season: Season, hour: number): boolean {
    let complete = true
    const scores = this.scoresFor(tile.tx, tile.tz, tile.key)
    this.species.forEach((sp, si) => {
      if (sp.resident || scores[si] <= 0) return
      const want = hash3(tile.tx, tile.tz, si * 131 + 17) < sp.groups * Math.min(1, scores[si] * 2) * activity(sp, hour, season)
      if (!want) {
        // Gone home for the night (or day): drop it once it's calm.
        for (let k = this.agents.length - 1; k >= 0; k--) {
          const a = this.agents[k]
          if (a.tile === tile.key && a.sp === sp && a.meter < 0.5) this.agents.splice(k, 1)
        }
        tile.spawned.delete(si)
        return
      }
      if (tile.spawned.has(si)) return
      if (this.ambientCount >= AMBIENT_CAP) { complete = false; return }
      tile.spawned.add(si)
      const rand = mulberry32(Math.floor(hash3(tile.tx, tile.tz, si * 977 + 3) * 2 ** 31))
      // Group centre: a cell of the tile the species likes.
      let centre: [number, number] | null = null
      for (let t = 0; t < 20 && !centre; t++) {
        const x = tile.tx * TILE + rand() * TILE, z = tile.tz * TILE + rand() * TILE
        const i = cellAt(this.h, x, z)
        if (i >= 0 && this.h.zone[i] && sp.score(this.h, i) > 0 && this.standable(sp, x, z)) centre = [x, z]
      }
      if (!centre) return
      const size = sp.groupSize[0] + Math.floor(rand() * (sp.groupSize[1] - sp.groupSize[0] + 1))
      let leader: Agent | null = null
      for (let m = 0; m < size && this.ambientCount < AMBIENT_CAP; m++) {
        const p = m === 0 || sp.spread === 0 ? centre : this.spotNear(sp, centre[0], centre[1], sp.spread, rand) ?? centre
        const a = this.makeAgent(sp, p[0], p[1], rand, false)
        a.tile = tile.key
        a.ax = centre[0]; a.az = centre[1]
        if (leader) a.leader = leader
        else leader = a
        if (sp.body === 'bat') { a.tLift = sp.perch![0] + rand() * (sp.perch![1] - sp.perch![0]); a.lift = a.tLift }
        if (sp.body === 'bird' && sp.perch && rand() < 0.5) {
          // Some start up in a tree.
          const t = this.env.trees.nearest(p[0], p[1], 20)
          if (t) { a.x = t.x; a.z = t.z; a.lift = Math.min(t.top, sp.perch[0] + rand() * (sp.perch[1] - sp.perch[0])); a.state = 'rest'; a.verb = 'idle' }
        }
        this.agents.push(a)
      }
    })
    return complete
  }

  /** Think: near animals every frame, far ones (past `farDist`) about twice a second. */
  tick(dt: number, px: number, pz: number, threats: readonly Threat[], farDist = 150) {
    this.flyovers(dt, px, pz)
    for (const a of this.agents) {
      if (!a.present) continue
      a.owed += dt
      const dx = a.x - px, dz = a.z - pz
      const far = dx * dx + dz * dz > farDist * farDist
      if (far && a.owed < 0.5 && a.state !== 'flee') continue
      const dtStep = Math.min(a.owed, 1)
      a.owed = 0
      step(a, dtStep, this.env, threats)
      if (a.event === 'flee') spreadAlarm(a, this.agents, this.env)
    }
  }

  /** Seconds until the next flock passes over. */
  flyoverIn = 40
  private flyoverCount = 0

  /** Now and then a flock crosses high over you (crows; geese in a V in fall and winter), then is let go. */
  private flyovers(dt: number, px: number, pz: number) {
    let n = 0
    for (let k = this.agents.length - 1; k >= 0; k--) {
      const a = this.agents[k]
      if (a.tile !== FLYOVER) continue
      if (a.state === 'travel') n++
      else this.agents.splice(k, 1)
    }
    this.flyoverCount = n
    if (n > 0) return // the clock to the next one starts once this one is across
    this.flyoverIn -= dt
    if (this.flyoverIn > 0) return
    const { rand, hour, season } = this.env
    this.flyoverIn = 50 + rand() * 80
    const forced = this.species.filter((sp) => sp.flyover && this.forced.has(sp.id))
    const options = forced.length ? forced : this.species.filter((sp) => sp.flyover?.seasons.includes(season) && activity(sp, hour, season) > 0.5)
    if (options.length === 0) return
    const sp = options[Math.floor(rand() * options.length)]
    const f = sp.flyover!
    // From 260 m out on one side, across (up to 60 m to the side of you), to as far out the other side.
    // A forced one (#wildlife=goose) comes from the north straight over you, so it is easy to watch.
    const heading = forced.length ? 0 : rand() * Math.PI * 2
    const dx = Math.sin(heading), dz = Math.cos(heading)
    const side = forced.length ? 0 : (rand() - 0.5) * 120
    const sx = px - dx * 260 + dz * side, sz = pz - dz * 260 - dx * side
    const size = f.size[0] + Math.floor(rand() * (f.size[1] - f.size[0] + 1))
    const height = f.height[0] + rand() * (f.height[1] - f.height[0])
    let leader: Agent | null = null
    for (let m = 0; m < size; m++) {
      // A V: the leader at the tip, the rest alternating sides, each a step further back. Loose flocks straggle.
      const row = Math.ceil(m / 2)
      const back = f.v ? row * 2.6 : rand() * 12
      const across = f.v ? (m % 2 ? 1 : -1) * row * 2.2 : (rand() - 0.5) * 14
      const a = this.makeAgent(sp, sx - dx * back + dz * across, sz - dz * back - dx * across, rand, false)
      a.tile = FLYOVER
      a.heading = heading
      a.state = 'travel'
      a.verb = 'fly'
      a.lift = a.tLift = height + (f.v ? 0 : rand() * 5)
      a.tx = a.x + dx * 520; a.tz = a.z + dz * 520
      a.timer = 520 / (sp.run * 0.6) + 10
      if (leader) a.leader = leader
      else leader = a
      this.agents.push(a)
    }
    this.flyoverCount = size
  }
}
