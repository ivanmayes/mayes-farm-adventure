/**
 * One small brain for every wild animal. States: rest, forage, wander, travel,
 * alert, flee, hide, plus a species' special move (climb a trunk, freeze, play
 * dead, plop into the pond, fly to a perch, soar, loop over the water).
 *
 * Senses are a "noticed" meter: it fills while a threat is inside the species'
 * notice radius (scaled by how the threat moves: sprinting, walking, crouching,
 * driving) and drains when nothing is near. Past half the animal is alert, full
 * and it runs towards cover, downhill in distance-to-woods and away from you.
 *
 * Pure logic: no React, no scene objects. Movement is kinematic on the height
 * field; avoidance uses the habitat grid (no physics bodies).
 */
import type { Season } from '../world/time'
import { cellAt, towardsWoods, walkable, type Habitat } from './habitat'
import { activity, type Species } from './species'

export type State = 'rest' | 'forage' | 'wander' | 'travel' | 'alert' | 'flee' | 'hide' | 'special'
/** Shared animation verbs; each model maps them to its own clips. */
export type Verb = 'idle' | 'eat' | 'walk' | 'run' | 'fly' | 'glide' | 'dead'

export interface Home {
  /** Where it lies up when inactive (in the woods). */
  bed: [number, number]
  feeds: [number, number][]
  /** Centre of the home range and roughly how far it wanders from it. */
  cx: number
  cz: number
  range: number
}

export interface Agent {
  id: number
  sp: Species
  model: string
  /** Index into sp.tints, or -1 for none. */
  tint: number
  /** Size variation, about 0.85..1.15. */
  scale: number
  x: number
  z: number
  /** Height above the ground: climbing, perched or flying. */
  lift: number
  heading: number
  speed: number
  state: State
  timer: number
  /** Noticed meter: 0.5 alert, 1 flee. */
  meter: number
  tx: number
  tz: number
  /** Height it is heading for (birds, climbers). */
  tLift: number
  resident: boolean
  /** Out at all (in season, rolled today for rare species, awake). */
  present: boolean
  /** Not drawn for now (a frog under water, a vulture gone to roost). */
  hidden: boolean
  home: Home | null
  leader: Agent | null
  /** Where an ambient critter was spawned; it stays near it. */
  ax: number
  az: number
  /** Set by step() when something happens this tick, for calls. */
  event: 'alert' | 'flee' | null
  verb: Verb
  /** Last threat position, to face it. */
  thx: number
  thz: number
  /** Random 0..1 per animal: animation offsets, loops. */
  seed: number
  /** Seconds of logic owed (far animals think at 2 Hz). */
  owed: number
  /** Ambient spawn tile key. */
  tile?: string
}

export interface Threat {
  x: number
  z: number
  /** Multiplies the species' notice radius: sprint 1.6, walk 1, crouch 0.45, driving 2.2. */
  factor: number
  /** A stone landing: anything within this many metres is startled at once. */
  startle?: number
}

export interface Tree {
  x: number
  z: number
  /** Top of the crown above the ground, roughly. */
  top: number
}

/** Broadleaf trees bucketed on a 16 m grid, for squirrels and perching birds. */
const NO_TREES: Tree[] = []

export class TreeIndex {
  private grid = new Map<number, Tree[]>()
  constructor(trees: Tree[]) {
    for (const t of trees) {
      const k = this.key(Math.floor(t.x / 16), Math.floor(t.z / 16))
      let list = this.grid.get(k)
      if (!list) this.grid.set(k, (list = []))
      list.push(t)
    }
  }
  private key(c: number, r: number) {
    return (c + 1000) * 4000 + (r + 1000)
  }
  nearest(x: number, z: number, max: number): Tree | null {
    let best: Tree | null = null, bd = max
    const c0 = Math.floor((x - max) / 16), c1 = Math.floor((x + max) / 16)
    const r0 = Math.floor((z - max) / 16), r1 = Math.floor((z + max) / 16)
    for (let c = c0; c <= c1; c++) {
      for (let r = r0; r <= r1; r++) {
        for (const t of this.grid.get(this.key(c, r)) ?? NO_TREES) {
          const d = Math.hypot(t.x - x, t.z - z)
          if (d < bd) { bd = d; best = t }
        }
      }
    }
    return best
  }
}

export interface Env {
  h: Habitat
  trees: TreeIndex
  hour: number
  season: Season
  /** Fine water test (creeks narrower than a habitat cell). */
  wet?: (x: number, z: number) => boolean
  rand: () => number
}

const METER_DRAIN = 0.25
const TURN_RATE = 4
const CALM: ReadonlySet<State> = new Set(['rest', 'forage', 'wander', 'travel'])
const flies = (sp: Species) => sp.body === 'bird' || sp.body === 'soar' || sp.body === 'bat'

/** Can a ground animal step here? */
export function canStand(env: Env, x: number, z: number) {
  return walkable(env.h, x, z) && !env.wet?.(x, z)
}

export function awake(a: Agent, env: Env) {
  return activity(a.sp, env.hour, env.season) >= 0.3
}

/** Advance one animal by dt seconds. */
export function step(a: Agent, dt: number, env: Env, threats: readonly Threat[]) {
  a.event = null
  if (!a.present) return
  sense(a, dt, threats)
  decide(a, env)
  move(a, dt, env)
}

/** Ambient tile key of birds passing high overhead: they ignore you and leave once across. */
export const FLYOVER = 'flyover'

function sense(a: Agent, dt: number, threats: readonly Threat[]) {
  const sp = a.sp
  if (sp.notice <= 0 || a.tile === FLYOVER) return
  let fill = 0
  for (const t of threats) {
    const d = Math.hypot(t.x - a.x, t.z - a.z)
    if (t.startle && d < t.startle) {
      fill += 20
      a.thx = t.x; a.thz = t.z
      continue
    }
    const r = sp.notice * t.factor
    if (d >= r) continue
    const close = (r - d) / r
    fill += 0.9 * (1 + 2 * close)
    a.thx = t.x; a.thz = t.z
  }
  // Up a tree or on a perch it feels safer.
  if (a.lift > 2 && !flies(sp)) fill *= 0.3
  a.meter = fill > 0 ? Math.min(1.5, a.meter + fill * dt) : Math.max(0, a.meter - METER_DRAIN * dt)
}

function decide(a: Agent, env: Env) {
  const sp = a.sp
  if (sp.body === 'soar' || sp.body === 'bat') return
  if (a.meter >= 1 && (CALM.has(a.state) || a.state === 'alert' || (a.state === 'hide' && a.lift < 1))) return startFlee(a, env)
  if (a.meter >= 0.5 && CALM.has(a.state)) {
    a.state = 'alert'
    a.event = 'alert'
    a.verb = 'idle'
    a.speed = 0
    return
  }
  if (a.state === 'alert' && a.meter < 0.25) return calm(a, env)
}

function startFlee(a: Agent, env: Env) {
  const sp = a.sp
  a.event = 'flee'
  a.meter = Math.max(a.meter, 1)
  if (sp.special === 'playDead') {
    a.state = 'special'; a.verb = 'dead'; a.speed = 0; a.timer = 10
    return
  }
  if (sp.special === 'plop') {
    a.state = 'special'; a.hidden = true; a.speed = 0; a.timer = 8 + env.rand() * 6
    return
  }
  if (sp.special === 'climb') {
    const t = env.trees.nearest(a.x, a.z, 30)
    if (t) {
      a.state = 'special'; a.tx = t.x; a.tz = t.z; a.tLift = 0; a.verb = 'run'; a.timer = 25
      return
    }
  }
  // Away from the threat; ground animals follow the flow field into cover and stop a little way in.
  let ax = a.x - a.thx, az = a.z - a.thz
  const len = Math.hypot(ax, az) || 1
  ax /= len; az /= len
  const dist = sp.flee || 20
  let px = a.x, pz = a.z
  const toCover = !flies(sp) && sp.body !== 'wader'
  for (let s = 0, inWoods = 0; s < dist; s += 8) {
    let dx = ax, dz = az
    if (toCover) {
      const [wx, wz] = towardsWoods(env.h, px, pz)
      dx += wx * 1.2; dz += wz * 1.2
    }
    const l = Math.hypot(dx, dz) || 1
    px += (dx / l) * 8; pz += (dz / l) * 8
    if (toCover) {
      const i = cellAt(env.h, px, pz)
      if (i >= 0 && env.h.cover[i] > 0.45 && ++inWoods >= 2 && s >= 16) break
    }
  }
  a.tx = px
  a.tz = pz
  a.state = 'flee'
  a.timer = dist / Math.max(1, sp.run) + 4
  if (flies(sp) || sp.body === 'wader') {
    // Fly to another perch (or a landing spot) out that way.
    const t = sp.body === 'bird' ? env.trees.nearest(a.tx, a.tz, 25) : null
    if (t) { a.tx = t.x; a.tz = t.z }
    a.tLift = t && sp.perch ? Math.min(t.top, sp.perch[0] + env.rand() * (sp.perch[1] - sp.perch[0])) : 0
    a.verb = 'fly'
  } else a.verb = 'run'
}

/**
 * One flees, its group goes too: birds flush together towards the same trees,
 * herd mates bolt on their next think. Call when `a.event === 'flee'`.
 */
export function spreadAlarm(a: Agent, agents: readonly Agent[], env: Env) {
  const root = a.leader ?? a
  const reach = Math.max(25, a.sp.spread * 2)
  for (const b of agents) {
    if (b === a || b.sp !== a.sp || (b.leader ?? b) !== root || !b.present || b.hidden) continue
    if (b.state === 'flee' || b.state === 'special' || Math.hypot(b.x - a.x, b.z - a.z) > reach) continue
    b.thx = a.thx; b.thz = a.thz
    if (flies(b.sp)) {
      startFlee(b, env)
      b.event = null // one call for the flock
      b.tx = a.tx + (env.rand() - 0.5) * 8; b.tz = a.tz + (env.rand() - 0.5) * 8
      b.tLift = a.tLift * (0.75 + env.rand() * 0.25)
    } else b.meter = Math.max(b.meter, 1.2)
  }
}

/** Back to everyday life: forage, wander or travel by the clock. */
function calm(a: Agent, env: Env) {
  const sp = a.sp
  a.speed = 0
  if (a.resident && a.home && !awake(a, env)) {
    a.state = 'travel'
    a.tx = a.home.bed[0]; a.tz = a.home.bed[1]
    a.verb = 'walk'
    a.timer = 120
    return
  }
  if (sp.body === 'bird' && a.lift > 1) {
    a.state = 'rest'; a.verb = 'idle'; a.timer = 8 + env.rand() * 20
    return
  }
  a.state = 'forage'
  a.verb = env.rand() < 0.7 ? 'eat' : 'idle'
  a.timer = 6 + env.rand() * 14
}

/** A new spot to amble to: near the leader, the current feed spot or the spawn point. */
function wanderTarget(a: Agent, env: Env): [number, number] {
  const sp = a.sp
  let cx = a.ax, cz = a.az, r = Math.max(10, sp.spread)
  if (a.leader && a.leader.present) { cx = a.leader.x; cz = a.leader.z; r = Math.max(6, sp.spread * 0.5) }
  else if (a.home) { cx = a.ax; cz = a.az; r = Math.max(15, sp.spread) }
  for (let k = 0; k < 12; k++) {
    const ang = env.rand() * Math.PI * 2, d = Math.sqrt(env.rand()) * r
    const x = cx + Math.cos(ang) * d, z = cz + Math.sin(ang) * d
    const i = cellAt(env.h, x, z)
    if (i >= 0 && sp.score(env.h, i) > 0 && canStand(env, x, z)) return [x, z]
  }
  return [a.x, a.z]
}

function arrive(a: Agent, env: Env) {
  const sp = a.sp
  switch (a.state) {
    case 'flee':
      a.state = 'hide'
      a.speed = 0
      a.verb = 'idle'
      a.timer = sp.special === 'stare' ? 10 : 4 + env.rand() * 6
      if (flies(sp) || sp.body === 'wader') a.lift = a.tLift
      // Settle wherever it ended up: that is its patch now.
      if (!a.home) { a.ax = a.x; a.az = a.z }
      return
    case 'travel':
      if (a.home && !awake(a, env)) {
        a.state = 'rest'; a.verb = 'idle'; a.timer = 30 + env.rand() * 30
        a.ax = a.x; a.az = a.z
        return
      }
      a.ax = a.x; a.az = a.z
      return calm(a, env)
    case 'wander':
      return calm(a, env)
  }
}

function move(a: Agent, dt: number, env: Env) {
  const sp = a.sp
  a.timer -= dt

  if (sp.body === 'soar') return soar(a, dt, env)
  if (sp.body === 'bat') return loop(a, dt)

  switch (a.state) {
    case 'rest':
    case 'forage':
    case 'hide':
      a.speed = 0
      if (a.state === 'hide') faceThreat(a, dt)
      if (a.timer > 0) return
      if (a.state === 'hide' && a.meter >= 0.5) { a.timer = 2; return }
      if (a.resident && a.home) {
        const up = awake(a, env)
        if (!up && a.state !== 'rest') return calm(a, env)
        if (up && a.state === 'rest' && a.lift < 1 && sp.walk > 0) {
          // Wake up: off to a feeding spot.
          const f = a.home.feeds[Math.floor(env.rand() * a.home.feeds.length)]
          a.state = 'travel'; a.tx = f[0]; a.tz = f[1]; a.verb = 'walk'; a.timer = 120
          return
        }
        if (!up) { a.timer = 30; return }
      }
      if (sp.body === 'bird') return birdHop(a, env)
      if (sp.walk <= 0) { a.timer = 5; return }
      ;[a.tx, a.tz] = wanderTarget(a, env)
      a.state = 'wander'; a.verb = 'walk'; a.timer = 30
      return
    case 'alert':
      a.speed = 0
      faceThreat(a, dt)
      return
    case 'special':
      return special(a, dt, env)
    case 'flee':
    case 'travel':
    case 'wander': {
      const flying = a.verb === 'fly'
      const speed = a.state === 'flee' ? sp.run : flying ? sp.run * 0.6 : sp.walk
      if (flying) flyTo(a, dt, speed)
      else walkTo(a, dt, speed, env)
      if (Math.hypot(a.tx - a.x, a.tz - a.z) < 1 || a.timer <= 0) arrive(a, env)
      return
    }
  }
}

function turnTowards(a: Agent, want: number, dt: number) {
  let turn = want - a.heading
  turn = Math.atan2(Math.sin(turn), Math.cos(turn))
  a.heading += turn * Math.min(1, dt * TURN_RATE)
  return turn
}

function faceThreat(a: Agent, dt: number) {
  if (a.meter > 0.3) turnTowards(a, Math.atan2(a.thx - a.x, a.thz - a.z), dt)
}

/** Headings tried around a blocked direct line, radians off it. */
const DETOURS = [0, 0.5, -0.5, 1, -1, 1.6, -1.6]

/** Walk on the ground, turning aside from water, bluffs and buildings. */
function walkTo(a: Agent, dt: number, speed: number, env: Env) {
  const dx = a.tx - a.x, dz = a.tz - a.z
  const dist = Math.hypot(dx, dz)
  const turn = turnTowards(a, Math.atan2(dx, dz), dt)
  const stepLen = Math.min(dist, speed * dt * Math.max(0.2, Math.cos(turn)))
  a.speed = stepLen / Math.max(dt, 1e-6)
  for (const off of DETOURS) {
    const h = a.heading + off
    const nx = a.x + Math.sin(h) * stepLen, nz = a.z + Math.cos(h) * stepLen
    if (canStand(env, nx, nz)) {
      a.x = nx; a.z = nz
      if (off !== 0) a.heading = h
      return
    }
  }
  // Boxed in: give up on this target.
  a.speed = 0
  a.timer = Math.min(a.timer, 0)
}

/** Fly in an arc to the target, climbing to cruise height and settling onto the perch. */
function flyTo(a: Agent, dt: number, speed: number) {
  const dx = a.tx - a.x, dz = a.tz - a.z
  const dist = Math.hypot(dx, dz)
  turnTowards(a, Math.atan2(dx, dz), dt * 1.5)
  const stepLen = Math.min(dist, speed * dt)
  a.x += Math.sin(a.heading) * stepLen
  a.z += Math.cos(a.heading) * stepLen
  a.speed = stepLen / Math.max(dt, 1e-6)
  const cruise = Math.max(a.tLift, 6) + Math.min(10, dist * 0.15)
  const want = dist < 8 ? a.tLift : cruise
  a.lift += (want - a.lift) * Math.min(1, dt * 1.5)
  if (dist < 1) a.lift = a.tLift
}

/** Calm birds: hop about on the ground, or flit to a nearby perch and back. */
function birdHop(a: Agent, env: Env) {
  const sp = a.sp
  const r = env.rand()
  if (a.lift > 1 || r < 0.35) {
    // Fly a short way: down to the ground or up to another tree.
    const t = env.trees.nearest(a.ax + (env.rand() - 0.5) * 40, a.az + (env.rand() - 0.5) * 40, 25)
    const toTree = t && sp.perch && a.lift < 1
    if (toTree) { a.tx = t.x; a.tz = t.z; a.tLift = Math.min(t.top, sp.perch![0] + env.rand() * (sp.perch![1] - sp.perch![0])) }
    else {
      const [x, z] = wanderTarget(a, env)
      a.tx = x; a.tz = z; a.tLift = 0
    }
    a.state = 'wander'; a.verb = 'fly'; a.timer = 20
    return
  }
  if (sp.walk > 0) {
    const [x, z] = wanderTarget(a, env)
    a.tx = a.x + (x - a.x) * 0.15; a.tz = a.z + (z - a.z) * 0.15
    a.state = 'wander'; a.verb = 'walk'; a.timer = 6
  } else { a.state = 'rest'; a.timer = 10 }
}

function special(a: Agent, dt: number, env: Env) {
  const sp = a.sp
  switch (sp.special) {
    case 'playDead':
      if (a.timer > 0) return
      // Gets up and shuffles off.
      a.verb = 'walk'
      a.state = 'flee'
      a.tx = a.x + (a.x - a.thx) * 2; a.tz = a.z + (a.z - a.thz) * 2
      a.timer = 20
      return
    case 'plop':
      if (a.timer > 0 || a.meter > 0.3) return
      a.hidden = false
      a.meter = 0
      return calm(a, env)
    case 'climb': {
      const d = Math.hypot(a.tx - a.x, a.tz - a.z)
      if (d > 0.6 && a.lift < 0.1) {
        // Race to the trunk (ignores the grid: trunks stand on walkable ground anyway).
        const turn = turnTowards(a, Math.atan2(a.tx - a.x, a.tz - a.z), dt * 2)
        const s = Math.min(d, sp.run * dt * Math.max(0.3, Math.cos(turn)))
        a.x += Math.sin(a.heading) * s; a.z += Math.cos(a.heading) * s
        a.speed = s / Math.max(dt, 1e-6)
        if (a.timer <= 0) { a.timer = 5; a.tx = a.x; a.tz = a.z }
        return
      }
      // Up the far side of the trunk, wait it out, then back down.
      a.verb = 'idle'
      a.speed = 0
      const up = a.meter > 0.2 || a.timer > 12
      a.tLift = up ? 5 + a.seed * 3 : 0
      a.lift += Math.sign(a.tLift - a.lift) * Math.min(Math.abs(a.tLift - a.lift), 2.5 * dt)
      if (!up && a.lift <= 0.01) { a.lift = 0; calm(a, env) }
      return
    }
    default:
      return calm(a, env)
  }
}

/** Vultures: slow circles on a thermal over the soar centre. */
function soar(a: Agent, dt: number, env: Env) {
  const home = a.home
  if (!home) return
  a.hidden = !awake(a, env)
  a.verb = 'glide'
  const r = home.range
  const ang = Math.atan2(a.z - home.cz, a.x - home.cx) + (a.sp.run / r) * dt
  a.x = home.cx + Math.cos(ang) * r
  a.z = home.cz + Math.sin(ang) * r
  a.heading = Math.atan2(-Math.sin(ang), Math.cos(ang))
  a.speed = a.sp.run
  a.lift = a.tLift + Math.sin(ang * 2 + a.seed * 6) * 4
}

/** Bats: erratic loops round the spot they came out at. */
function loop(a: Agent, dt: number) {
  a.verb = 'fly'
  a.timer += dt * 2 // counts up as the loop's clock
  const t = a.timer + a.seed * 50
  const nx = a.ax + Math.sin(t * 0.9) * 14 + Math.sin(t * 2.3) * 4
  const nz = a.az + Math.sin(t * 0.45) * 18 + Math.cos(t * 3.1) * 3
  a.heading = Math.atan2(nx - a.x, nz - a.z)
  a.speed = Math.hypot(nx - a.x, nz - a.z) / Math.max(dt, 1e-6)
  a.x = nx; a.z = nz
  a.lift = a.tLift + Math.sin(t * 1.7) * 1.5
}
