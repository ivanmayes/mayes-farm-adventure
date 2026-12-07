/**
 * Dogfood the animal games headless: Claude plays Mouse hunt, Barrel race,
 * Eight-second rodeo, Ridge rings and Honey hunt as a bot, an adult and a kid
 * (tests/dogfood/kit.ts PLAYERS) on the real farm: the real motor and animal
 * bodies, the real colliders (trees, rocks, bluffs) and the games' own scoring.
 *
 * What each player gets is what a person sees: rustling grass (puffs) and pops,
 * the HUD line (status, the rodeo's balance bar), rings and barrels they can see,
 * hives once close. They see it `lagMs` late, take `reactMs` to act on something
 * new, steer a little off (more for a kid), and press with shaky timing
 * (`jitterMs`), sometimes not at all (`missRate`).
 *
 * Steering is a stick pointed where they want to go (world space), as a pad
 * player does with the camera behind them.
 *
 *   npm run dogfood:animals
 *   npm run dogfood:animals -- --game rodeo --as kid --seeds 10
 */
import { RODEO_LEVEL } from '../src/games/animals/rodeo'
import { MOUSE_LEVEL } from '../src/games/animals/mouseHunt'
import { BARREL_LEVEL } from '../src/games/animals/barrelRace'
import { RIDGE_LEVEL, RING_WIDTH } from '../src/games/animals/ridgeRings'
import { HONEY_LEVEL } from '../src/games/animals/honeyHunt'
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLAYERS, type Skill } from '../tests/dogfood/kit.ts'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { location: unknown }).location ??= { hash: '', search: '' }

const { decodeHeights, sampleHeight } = await import('../src/terrain/heightmap.ts')
const { prepareWater } = await import('../src/world/water.ts')
const { stretchBluffs } = await import('../src/world/bluffStretch.ts')
const { levelBuildingPads } = await import('../src/world/pads.ts')
const { buildStaticColliders } = await import('../src/physics/colliders.ts')
const { treeSpots } = await import('../src/scene/Trees.tsx')
const { bluffRocks } = await import('../src/scene/Bluffs.tsx')
const { PlayerMotor, player } = await import('../src/player/motor.ts')
const { animalState, becomeHuman } = await import('../src/animals/state.ts')
const { registerCatalog } = await import('../src/games/catalog.ts')
const { startActivity, tickActivities, activityState, quitActivity, useActivityHud } = await import('../src/games/activities.ts')
const { emitGameEvent, onGameEvent } = await import('../src/games/events.ts')
const { allProps } = await import('../src/games/props.ts')
const { fx } = await import('../src/games/fx.ts')
const { frameInput } = await import('../src/controls/frameInput.ts')
const { BARREL_RACE } = await import('../src/games/animals/barrelRace.ts')
const { MOUSE_HUNT } = await import('../src/games/animals/mouseHunt.ts')
const { ridgeCourse } = await import('../src/games/animals/ridgeRings.ts')
const { placeById } = await import('../src/world/places.ts')
type MotorInput = import('../src/player/motor.ts').MotorInput

const arg = (name: string, def = '') => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? def : process.argv[i + 1]
}
const SEEDS = Number(arg('seeds', '3'))
const WHO = arg('as', 'bot,adult,kid').split(',')
const GAMES = arg('game', 'mouse-hunt,barrel-race,rodeo,ridge-rings,honey-hunt').split(',')
/** Every game's level: easy (default) or pro. */
const LEVEL = arg('level', 'easy') === 'pro' ? 'pro' : 'easy'
for (const l of [RODEO_LEVEL, MOUSE_LEVEL, BARREL_LEVEL, RIDGE_LEVEL, HONEY_LEVEL]) l.set(LEVEL)

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const hb = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(hb.buffer, hb.byteOffset, hb.length / 2)) } as import('../src/terrain/heightmap.ts').Heightmap
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
world.step()
registerCatalog(hm)

const DT = 1 / 60
const at = (x: number, z: number) => new THREE.Vector3(x, sampleHeight(hm, x, z) + 0.2, z)
const m = new PlayerMotor(R, world, hm, at(52, -478))
player.motor = m

function rng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const gauss = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
  return { next, gauss }
}

// What a person can see on screen, recorded as it happens.
type Sight = { kind: 'puff' | 'pop'; x: number; z: number; t: number }
let sights: Sight[] = []
let clock = 0
const realPuff = fx.puff, realPop = fx.pop
fx.puff = (x, y, z, size) => { sights.push({ kind: 'puff', x, z, t: clock }); realPuff(x, y, z, size) }
fx.pop = (x, y, z, c, s) => { sights.push({ kind: 'pop', x, z, t: clock }); realPop(x, y, z, c, s) }
let gates = 0
onGameEvent('course:gate', () => { gates++ })

/** One run's player: skill, randomness, a delayed view of yourself, and presses that land late or not at all. */
class Person {
  r: ReturnType<typeof rng>
  trail: { t: number; x: number; z: number; y: number }[] = []
  /** Slowly wandering aim error, radians. */
  wobble = 0
  presses: { at: number; what: string }[] = []
  log: string[] = []
  constructor(public s: Skill, seed: number) { this.r = rng(seed * 7919 + s.name.length) }
  get lag() { return this.s.lagMs / 1000 }
  get react() { return this.s.reactMs / 1000 }
  /** Where you were `lag` ago (what's on screen now). */
  seen() {
    const t = clock - this.lag
    for (let i = this.trail.length - 1; i >= 0; i--) if (this.trail[i].t <= t) return this.trail[i]
    return this.trail[0] ?? { t: clock, x: m.pos.x, z: m.pos.z, y: m.pos.y }
  }
  record() {
    this.trail.push({ t: clock, x: m.pos.x, z: m.pos.z, y: m.pos.y })
    if (this.trail.length > 120) this.trail.shift()
    const k = this.s.name === 'kid' ? 0.16 : this.s.name === 'adult' ? 0.07 : 0
    this.wobble += (this.r.gauss() * k - this.wobble) * DT * 1.5
  }
  /** Plan a press `delay` seconds from now, with shaky timing; a fumble drops it. */
  press(what: string, delay = 0) {
    if (this.r.next() < this.s.missRate) { this.log.push(`${clock.toFixed(2)} fumbled ${what}`); return }
    this.presses.push({ at: clock + Math.max(0, delay + (this.r.gauss() * this.s.jitterMs) / 1000), what })
  }
  /** Presses due this frame. */
  due() {
    const now = this.presses.filter((p) => p.at <= clock)
    this.presses = this.presses.filter((p) => p.at > clock)
    return new Set(now.map((p) => p.what))
  }
  /** A stick pointed from where you think you are towards (x, z). */
  stick(x: number, z: number) {
    const me = this.seen()
    const a = Math.atan2(x - me.x, z - me.z) + this.wobble
    return { wishX: Math.sin(a), wishZ: Math.cos(a), dist: Math.hypot(x - me.x, z - me.z) }
  }
}

const none: MotorInput = { wishX: 0, wishZ: 0, up: false, down: false, sprint: false, jump: false, toggleFly: false, analog: true }
let air = false
/** One game frame: the motor, the physics, the game, and the jump / land events Player.tsx sends. */
function frame(inp: Partial<MotorInput>) {
  clock += DT
  m.step(DT, { ...none, ...inp })
  world.step()
  const id = animalState.id
  if (id) {
    animalState.senseT = Math.max(0, animalState.senseT - DT)
    if (m.jumpedAt === m.time) { air = true; emitGameEvent('animal:jump', { id, x: m.pos.x, z: m.pos.z }) }
    else if (air && (m.grounded || m.swimming)) { air = false; emitGameEvent('animal:land', { id, x: m.pos.x, z: m.pos.z }) }
    if (animalState.buckRequest > 0) { if (m.grounded) m.vel.y = 2 + animalState.buckRequest * 2.5; animalState.buckRequest = 0 }
  }
  tickActivities(DT, { x: m.pos.x, z: m.pos.z })
}
const status = () => useActivityHud.getState().status
const running = () => activityState().running

interface Outcome { score: number; completed: boolean; secs: number; notes: string }

function start(id: string, x: number, z: number) {
  becomeHuman()
  m.teleport(at(x, z))
  for (let i = 0; i < 20; i++) frame({})
  sights = []
  gates = 0
  startActivity(id)
  for (let i = 0; i < 3.1 / DT; i++) frame({})
}

function finish(p: Person, cap: number, step: () => Partial<MotorInput>): Outcome {
  const t0 = clock
  let nextLog = 0
  while (running() && clock - t0 < cap) {
    p.record()
    frame(step())
    if (process.env.DOG_DEBUG && clock - t0 > nextLog) {
      nextLog += 1
      console.log(`  t=${(clock - t0).toFixed(0)} pos=${m.pos.x.toFixed(1)},${m.pos.z.toFixed(1)} v=${Math.hypot(m.vel.x, m.vel.z).toFixed(1)} ${status()}`)
    }
  }
  const timedOut = !!running()
  if (timedOut) quitActivity()
  const res = activityState().lastResult
  return { score: res?.value ?? 0, completed: !timedOut && !!res?.completed, secs: clock - t0, notes: timedOut ? `gave up after ${cap} s` : '' }
}

// ---- Mouse hunt: watch for rustling grass, run there, pounce on it. ----
function mouseHunt(p: Person): Outcome {
  const den = placeById('fox-den')!.at
  start('mouse-hunt', den[0] + 4, den[1] + 4)
  const known: { x: number; z: number; from: number }[] = []
  let used = 0, lastPounce = -9, lastSniff = -9, pounces = 0
  const out = finish(p, MOUSE_HUNT.duration + 2, () => {
    // New things on screen, seen `lag` late and acted on `react` later.
    for (; used < sights.length && sights[used].t <= clock - p.lag; used++) {
      const s = sights[used]
      if (s.kind === 'pop') {
        for (let i = known.length - 1; i >= 0; i--) if (Math.hypot(known[i].x - s.x, known[i].z - s.z) < 2) known.splice(i, 1)
      } else if (!known.some((k) => Math.hypot(k.x - s.x, k.z - s.z) < 1)) known.push({ x: s.x, z: s.z, from: clock + p.react })
    }
    const keys = p.due()
    if (keys.has('sniff')) animalState.senseT = 4
    const me = p.seen()
    const ready = known.filter((k) => k.from <= clock).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))
    const target = ready[0]
    if (!target) {
      if (clock - lastSniff > 5) { lastSniff = clock; p.press('sniff', p.react) }
      return { jump: keys.has('jump') }
    }
    const s = p.stick(target.x, target.z)
    // Pro: creep up low the last few metres (a kid forgets about a third of the time).
    m.crouching = LEVEL === 'pro' && s.dist < 5.5 && s.dist > 1.2 && (p.s.name !== 'kid' || (Math.floor(target.x * 7) & 3) !== 0)
    // Pounce from about a pounce away (the fox carries ~2.5 m when running).
    if (s.dist < 3 && s.dist > 1.2 && m.grounded && clock - lastPounce > 0.8) { lastPounce = clock; pounces++; p.press('jump') }
    // Landed on it and nothing happened: the mouse isn't there any more.
    if (s.dist < 0.8 && m.grounded && clock - lastPounce > 0.8) known.splice(known.indexOf(target), 1)
    return { wishX: s.wishX, wishZ: s.wishZ, sprint: s.dist > 8, jump: keys.has('jump') }
  })
  m.crouching = false
  out.notes = `${pounces} pounces ${out.notes}`
  return out
}

// ---- Barrel race: ride round each barrel in order, gallop home. ----
function barrelRace(p: Person): Outcome {
  const hh = placeById('horse-herd')!.at
  const sx = hh[0] - 8, sz = hh[1] - 8
  start('barrel-race', sx, sz)
  const barrels = BARREL_RACE.barrels.map(([dx, dz]) => ({ x: sx + dx, z: sz + dz }))
  let i = 0, swept = 0, lastA: number | null = null
  // A kid swings wider round the barrel.
  const radius = p.s.name === 'kid' ? 5.5 : p.s.name === 'adult' ? 4.5 : 3.6
  let bumps = 0, lastCallout = ''
  const out = finish(p, BARREL_RACE.cutoff + 2, () => {
    const co = useActivityHud.getState().callout
    if (co !== lastCallout && co.startsWith('Bumped')) bumps++
    lastCallout = co
    if (i >= barrels.length) {
      // Home: back west over the start line.
      const s = p.stick(sx - 6, sz)
      return { wishX: s.wishX, wishZ: s.wishZ, sprint: true }
    }
    const b = barrels[i]
    const me = p.seen()
    const d = Math.hypot(me.x - b.x, me.z - b.z)
    if (d > radius + 3) {
      // Ride to a point beside the barrel, then round it (clockwise: aim ahead on the circle).
      const a0 = Math.atan2(me.x - b.x, me.z - b.z)
      const tx = b.x + Math.sin(a0 - 0.9) * radius, tz = b.z + Math.cos(a0 - 0.9) * radius
      const s = p.stick(tx, tz)
      lastA = null
      return { wishX: s.wishX, wishZ: s.wishZ, sprint: d > 14 }
    }
    const a = Math.atan2(me.x - b.x, me.z - b.z)
    if (lastA !== null) swept += Math.abs(Math.atan2(Math.sin(a - lastA), Math.cos(a - lastA)))
    lastA = a
    // Once round (the HUD says which barrel is next), head for the next one.
    const st = status()
    const n = /Barrel (\d)/.exec(st)
    const now = st.startsWith('Back') ? barrels.length : n ? Number(n[1]) - 1 : i
    if (now !== i) { i = now; swept = 0; lastA = null }
    const s = p.stick(b.x + Math.sin(a - 0.7) * radius, b.z + Math.cos(a - 0.7) * radius)
    return { wishX: s.wishX, wishZ: s.wishZ, sprint: false }
  })
  out.notes = `${bumps} bumps ${out.notes}`.trim()
  return out
}

// ---- Rodeo: watch the balance bar and lean against it. ----
function rodeo(p: Person): Outcome {
  const ring = placeById('bull-ring')!.at
  start('rodeo', ring[0], ring[1] + 3)
  const bars: { t: number; s: string }[] = []
  let lean = 0
  const out = finish(p, 12, () => {
    bars.push({ t: clock, s: status() })
    const seen = [...bars].reverse().find((b) => b.t <= clock - p.lag)?.s ?? ''
    const dot = seen.indexOf('●'), mid = seen.indexOf('┃') >= 0 ? seen.indexOf('┃') : seen.length / 2
    const want = dot < 0 ? 0 : dot < mid ? -1 : dot > mid ? 1 : 0
    // Change the lean when they notice, with shaky timing; a fumble keeps the old one a while longer.
    if (want !== lean && !p.presses.length) p.press(`lean${want}`)
    for (const k of p.due()) lean = Number(k.slice(4))
    frameInput.moveX = lean
    return {}
  })
  frameInput.moveX = 0
  return out
}

// ---- Ridge rings: fly the eagle through each ring in turn. ----
function ridgeRings(p: Person): Outcome {
  const nest = placeById('eagle-nest')!.at
  start('ridge-rings', nest[0] + 4, nest[1] - 4)
  const course = ridgeCourse(hm, RING_WIDTH[LEVEL])
  const centres = course.gates.map((g) => ({ x: g.x, z: g.z, y: sampleHeight(hm, g.x, g.z) + (g.above ?? 0) }))
  let flapAt = -9
  const out = finish(p, 240 + 2, () => {
    const keys = p.due()
    const c = centres[Math.min(gates, centres.length - 1)]
    const me = p.seen()
    const s = p.stick(c.x, c.z)
    const dy = c.y - me.y
    if (!m.flying) { if (clock - flapAt > 0.5) { flapAt = clock; p.press('jump', p.react) } return { jump: keys.has('jump') } }
    // Climb when below, dive when far and well above, slow glide when close and off line.
    const off = Math.abs(Math.atan2(Math.sin(Math.atan2(s.wishX, s.wishZ) - Math.atan2(m.vel.x, m.vel.z)), Math.cos(Math.atan2(s.wishX, s.wishZ) - Math.atan2(m.vel.x, m.vel.z))))
    return { wishX: s.wishX, wishZ: s.wishZ, up: dy > 1, sprint: dy < -12 && s.dist > 40, down: s.dist < 25 && off > 0.6, jump: keys.has('jump') }
  })
  out.notes = `${gates} of ${centres.length} rings ${out.notes}`.trim()
  return out
}

// ---- Honey hunt: sniff for a direction, walk it, take the honey. ----
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
function honeyHunt(p: Person): Outcome {
  const den = placeById('bear-den')!.at
  start('honey-hunt', den[0] + 6, den[1] - 8)
  let heading: number | null = null, sniffAt = -9, stuckFrom = clock, stuckPos = m.pos.clone(), dodge = 0, dodgeA = 0
  const out = finish(p, 300, () => {
    const keys = p.due()
    if (keys.has('sniff')) animalState.senseT = 4
    const me = p.seen()
    // A hive you can see (within 12 m, not behind you in the trees) you just walk up to.
    const hive = allProps().filter((h) => h.kind === 'hive' && !h.hidden).find((h) => Math.hypot(h.x - me.x, h.z - me.z) < 12)
    const st = status()
    const dir = COMPASS.indexOf(/to the ([a-z-]+)/.exec(st)?.[1] ?? '')
    if (dir >= 0) heading = (dir * Math.PI) / 4
    if (clock - sniffAt > 4.5) { sniffAt = clock; p.press('sniff', p.react) }
    // Stuck on a trunk or a rock face: step sideways for a moment.
    if (clock - stuckFrom > 2.5) {
      if (m.pos.distanceTo(stuckPos) < 1.5) { dodge = 1.2; dodgeA = (p.r.next() < 0.5 ? 1 : -1) * Math.PI / 2 }
      stuckFrom = clock; stuckPos = m.pos.clone()
    }
    if (dodge > 0) {
      dodge -= DT
      const a = (heading ?? 0) + dodgeA
      return { wishX: Math.sin(a), wishZ: -Math.cos(a) }
    }
    if (hive) { const s = p.stick(hive.x, hive.z); return { wishX: s.wishX, wishZ: s.wishZ } }
    if (heading === null) return {}
    // Compass bearing: 0 = north (-z), clockwise.
    const a = heading + p.wobble
    return { wishX: Math.sin(a), wishZ: -Math.cos(a), sprint: true }
  })
  return out
}

const PLAY: Record<string, (p: Person) => Outcome> = {
  'mouse-hunt': mouseHunt, 'barrel-race': barrelRace, rodeo, 'ridge-rings': ridgeRings, 'honey-hunt': honeyHunt,
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const dir = join('dogfood-runs', `animals-${stamp}`)
mkdirSync(dir, { recursive: true })
const rows: string[] = ['| Game | Player | Runs | Finished | Score (median, min-max) | Time per run | Notes |', '| --- | --- | --- | --- | --- | --- | --- |']
for (const game of GAMES) {
  for (const who of WHO) {
    const outs: Outcome[] = []
    for (let seed = 1; seed <= SEEDS; seed++) {
      const p = new Person(PLAYERS[who], seed)
      const o = PLAY[game](p)
      outs.push(o)
      writeFileSync(join(dir, `${game}-${who}-${seed}.log`), [`${game} ${who} seed ${seed}: ${JSON.stringify(o)}`, ...p.log].join('\n'))
      console.log(`${game.padEnd(12)} ${who.padEnd(6)} seed ${seed}: score ${o.score.toFixed(1)}${o.completed ? ' finished' : ''} in ${o.secs.toFixed(0)} s ${o.notes}`)
    }
    const sc = outs.map((o) => o.score).sort((a, b) => a - b)
    rows.push(`| ${game} | ${who} | ${outs.length} | ${outs.filter((o) => o.completed).length} | ${sc[Math.floor(sc.length / 2)].toFixed(1)} (${sc[0].toFixed(1)}-${sc[sc.length - 1].toFixed(1)}) | ${(outs.reduce((s, o) => s + o.secs, 0) / outs.length).toFixed(0)} s | ${outs.map((o) => o.notes).filter(Boolean).join('; ')} |`)
  }
}
writeFileSync(join(dir, 'summary.md'), `# Animal games dogfood (${LEVEL}), ${stamp}\n\n${rows.join('\n')}\n`)
console.log(`\n${rows.join('\n')}\n\nwritten to ${dir}`)
