/**
 * Dogfood the rock games headless: Claude plays Skip it, Knock the cans and Big
 * splash as a bot, an adult and a kid (tests/dogfood/kit.ts PLAYERS) through the
 * real input path: aim.ts updateAim() charges and lets go frame by frame, the rock
 * tool throws, projectiles.ts skips the stone on the real pond, activities.ts scores.
 *
 * How a person throws here:
 *   - aims with the camera (pitch and yaw), shakier for a kid and much shakier on
 *     Pro, where there is no arc to aim by
 *   - holds the throw, then lets go a little after the charge is full: half their
 *     lag plus shaky timing (jitterMs); a fumble (missRate) lets go far too soon
 *   - on Normal and Pro sets the tilt with the wheel, near 20 degrees but not exactly
 *   - may walk to the water's edge first (they can see where the arc ends)
 * The bot aims with perfect knowledge, which shows what each game allows.
 *
 *   npm run dogfood:rocks                       # Normal, 3 seeds per player
 *   npm run dogfood:rocks -- --assist easy --seeds 5
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeHeights, sampleHeight, type Heightmap } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { PLAYERS, type Skill } from '../tests/dogfood/kit.ts'
import type { ThrowResult } from '../src/games/rocks/rocks.ts'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { performance: unknown }).performance ??= { now: () => Date.now() }

const { startActivity, tickActivities, activityState, quitActivity } = await import('../src/games/activities.ts')
const { initProjectiles, tickProjectiles } = await import('../src/games/projectiles.ts')
const { tickTargets, listTargets } = await import('../src/games/targets.ts')
const { updateAim, heldTool } = await import('../src/games/aim.ts')
const { registerRockGames } = await import('../src/games/rocks/index.ts')
const { rockHand, onRockThrow, giveRocks, dropRocks, tickRocks, rocksTool } = await import('../src/games/rocks/rocks.ts')
const { rockPondLayout } = await import('../src/games/rocks/layout.ts')
const { setRockAssist, ROCK_ASSIST } = await import('../src/games/rocks/assist.ts')
const { medalFor } = await import('../src/games/rocks/skipIt.ts')

const arg = (name: string, def = '') => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? def : process.argv[i + 1]
}
type Assist = keyof typeof ROCK_ASSIST
const ASSIST = arg('assist', 'normal') as Assist
const SEEDS = Number(arg('seeds', '3'))
const WHO = arg('as', 'bot,adult,kid').split(',')
const GAMES = arg('game', 'skip-it,knock-cans,big-splash').split(',')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm: Heightmap = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
world.step()
initProjectiles(R, world, hm)
registerRockGames(hm)
setRockAssist(ASSIST)
const L = rockPondLayout(hm)

const DT = 1 / 60
const G = 9.81
const deg = THREE.MathUtils.degToRad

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

const frame = () => { tickActivities(DT); tickProjectiles(DT); tickTargets(DT); tickRocks(DT) }
const idle = (secs: number) => { for (let i = 0; i < secs / DT; i++) { updateAim(DT, { aim: false, fireHeld: false, firePressed: false }, hand, look); frame() } }

const hand = new THREE.Vector3()
const look = new THREE.Vector3()
/** Where you stand: the hand is 1.55 m up. */
const standAt = (x: number, z: number) => hand.set(x, sampleHeight(hm, x, z) + 1.55, z)
/** Camera look from yaw (0 = east, + = toward south) and pitch, degrees. */
const lookAt = (yawDeg: number, pitchDeg: number) => look.set(Math.cos(deg(pitchDeg)) * Math.cos(deg(yawDeg)), Math.sin(deg(pitchDeg)), Math.cos(deg(pitchDeg)) * Math.sin(deg(yawDeg)))

let last: ThrowResult | null = null
let canHits = 0
onRockThrow({ onDone: (r) => { last = r }, onTarget: (id) => { if (id.startsWith('rocks:can:')) canHits++ } })

/** Aim, hold the throw for `hold` seconds, let go, and wait for the rock to stop. Null if nothing was thrown. */
function throwIt(yawDeg: number, pitchDeg: number, hold: number, waitMax = 12): ThrowResult | null {
  lookAt(yawDeg, pitchDeg)
  const shots = rockHand.thrown
  last = null
  // Raise the aim for a moment, as people do, then press and hold.
  for (let i = 0; i < 0.3 / DT; i++) { updateAim(DT, { aim: true, fireHeld: false, firePressed: false }, hand, look); frame() }
  let t = 0
  let pressed = false
  while (t < hold + DT / 2) {
    updateAim(DT, { aim: true, fireHeld: true, firePressed: !pressed }, hand, look)
    pressed = true
    frame()
    t += DT
  }
  updateAim(DT, { aim: true, fireHeld: false, firePressed: false }, hand, look)
  frame()
  if (rockHand.thrown === shots) return null
  for (let i = 0; i < waitMax / DT && !last; i++) { updateAim(DT, { aim: false, fireHeld: false, firePressed: false }, hand, look); frame() }
  return last
}

/** Camera pitch that sends the rock (launch speed v, tool loft) to a point, low arc. Null if out of reach. */
function pitchFor(from: THREE.Vector3, to: { x: number; y: number; z: number }, v: number, loftDeg: number): number | null {
  const d = Math.hypot(to.x - from.x, to.z - from.z), dy = to.y - from.y
  const disc = v ** 4 - G * (G * d * d + 2 * dy * v * v)
  if (disc < 0) return null
  return THREE.MathUtils.radToDeg(Math.atan((v * v - Math.sqrt(disc)) / (G * d))) - loftDeg
}
const yawTo = (from: THREE.Vector3, to: { x: number; z: number }) => THREE.MathUtils.radToDeg(Math.atan2(to.z - from.z, to.x - from.x))

// How each player aims and lets go.
interface Hands { pitchSd: number; yawSd: number; tiltSd: number; late: number; jitter: number; miss: number }
function handsOf(p: Skill): Hands {
  const pro = !ROCK_ASSIST[ASSIST].arc
  const shaky = p.name === 'kid' ? 1 : p.name === 'adult' ? 0.5 : 0
  return {
    pitchSd: shaky * (pro ? 6 : 3), yawSd: shaky * (pro ? 5 : 3), tiltSd: shaky * 8,
    late: p.lagMs / 2000, jitter: p.jitterMs / 1000, miss: p.missRate,
  }
}
const FLAT = rocksTool('flat'), BIG = rocksTool('big')
function holdFor(h: Hands, r: ReturnType<typeof rng>, chargeTime: number) {
  if (r.next() < h.miss) return chargeTime * (0.2 + 0.4 * r.next()) // fumbled: let go far too soon
  return chargeTime + Math.max(0, h.late + r.gauss() * h.jitter)
}
function setTilt(h: Hands, r: ReturnType<typeof rng>) {
  // The wheel moves 3 degrees a notch: people land on a notch near 20.
  rockHand.tilt = THREE.MathUtils.clamp(Math.round((20 + r.gauss() * h.tiltSd) / 3) * 3, 0, 45)
}

// The bot's best skipping pitch from the bank (found once by trying them all in free play).
function bestSkipPitch(from: { x: number; z: number }): number {
  standAt(from.x, from.z)
  let best = { pitch: 0, skips: -1 }
  for (let p = -24; p <= 8; p += 2) {
    let sum = 0
    for (let k = 0; k < 4; k++) {
      Math.random = rng(100 + k).next
      giveRocks('flat')
      rockHand.tilt = 20
      sum += throwIt(0, p, FLAT.chargeTime! + 0.05)?.skips ?? 0
    }
    if (sum > best.skips) best = { pitch: p, skips: sum }
  }
  dropRocks()
  return best.pitch
}

interface Row { game: string; who: string; seed: number; score: number; medal: string | null; detail: string }
const rows: Row[] = []

function startGame(id: string) {
  startActivity(id)
  activityState() // the card is skipped: startActivity starts it
  idle(3.2) // countdown
}

function playSkipIt(p: Skill, seed: number, pitch: number): Row {
  const r = rng(seed * 7919 + p.name.length), h = handsOf(p)
  Math.random = rng(seed).next
  const from = L.starts.skip
  standAt(from.x + 5, from.z) // walk down to the water's edge
  startGame('skip-it')
  const throws: string[] = []
  for (let i = 0; i < 5 && activityState().running; i++) {
    setTilt(h, r)
    const res = throwIt(r.gauss() * h.yawSd, pitch + r.gauss() * h.pitchSd, holdFor(h, r, FLAT.chargeTime!))
    throws.push(res ? `${res.skips}${res.rings.length ? `+r${res.rings.length}` : ''}${res.far ? '+far' : ''}` : 'x')
    idle(0.6 + p.reactMs / 1000)
  }
  idle(1)
  const score = activityState().lastResult?.value ?? 0
  if (activityState().running) quitActivity()
  return { game: 'skip-it', who: p.name, seed, score, medal: medalFor(score), detail: throws.join(' ') }
}

function playCans(p: Skill, seed: number, skipPitch: number): Row {
  const r = rng(seed * 104729 + p.name.length), h = handsOf(p)
  Math.random = rng(seed).next
  const from = L.starts.cans
  startGame('knock-cans')
  canHits = 0
  let throws = 0
  const t0 = activityState().running?.elapsed ?? 0
  while (activityState().running) {
    const up = listTargets().filter((t) => t.id.startsWith('rocks:can:') && t.up)
    if (!up.length) break
    const can = up[0]
    const onLog = false // the log floats in range now: lob at every can
    // Post cans: walk along the bank to face them and lob. Log cans: skip from the water's edge.
    if (onLog) {
      standAt(from.x + 5, from.z)
      setTilt(h, r)
      throwIt(yawTo(hand, can) + r.gauss() * h.yawSd, skipPitch + r.gauss() * h.pitchSd, holdFor(h, r, FLAT.chargeTime!))
    } else {
      standAt(from.x + 5, can.z + 8)
      const v = FLAT.speed
      const pitch = pitchFor(hand, { x: can.x, y: can.y + 0.1, z: can.z }, v, FLAT.loft ?? 0)
      if (pitch === null) { standAt(can.x - 3, can.z + 6) }
      const p2 = pitchFor(hand, { x: can.x, y: can.y + 0.1, z: can.z }, v, FLAT.loft ?? 0) ?? 10
      setTilt(h, r)
      throwIt(yawTo(hand, can) + r.gauss() * h.yawSd, p2 + r.gauss() * h.pitchSd, holdFor(h, r, FLAT.chargeTime!), 1.5) // people throw again before it lands
    }
    throws++
    idle(0.3 + p.reactMs / 1000) // the throw has a half-second cooldown
    if ((activityState().running?.elapsed ?? 99) - t0 > 61) break
  }
  idle(1)
  const res = activityState().lastResult
  if (activityState().running) quitActivity()
  const down = canHits
  return { game: 'knock-cans', who: p.name, seed, score: res?.value ?? 0, medal: null, detail: `${down}/9 cans down in ${throws} throws` }
}

function playSplash(p: Skill, seed: number): Row {
  const r = rng(seed * 15485863 + p.name.length), h = handsOf(p)
  Math.random = rng(seed).next
  const from = L.starts.splash
  standAt(from.x + 6, from.z) // the water's edge, as close to the buoy as the bank allows
  startGame('big-splash')
  const buoy = { x: L.buoy.x, y: L.level, z: L.buoy.z }
  const reach = pitchFor(hand, buoy, BIG.speed, BIG.loft ?? 0)
  const pitch = reach ?? 45 - (BIG.loft ?? 0) // out of reach: throw as far as you can
  const throws: string[] = []
  for (let i = 0; i < 5 && activityState().running; i++) {
    const res = throwIt(yawTo(hand, buoy) + r.gauss() * h.yawSd, pitch + r.gauss() * h.pitchSd, holdFor(h, r, BIG.chargeTime!))
    throws.push(res?.splash ? `${res.splash.buoyDist.toFixed(1)}m` : 'dry')
    idle(0.6 + p.reactMs / 1000)
  }
  idle(1)
  const score = activityState().lastResult?.value ?? 0
  if (activityState().running) quitActivity()
  return { game: 'big-splash', who: p.name, seed, score, medal: null, detail: `${reach === null ? 'buoy out of reach; ' : ''}from buoy: ${throws.join(' ')}` }
}

const skipPitch = bestSkipPitch({ x: L.starts.skip.x + 5, z: L.starts.skip.z })
console.log(`assist ${ASSIST}; bot's best skipping pitch from the water's edge: ${skipPitch} deg`)
for (const g of GAMES) {
  for (const who of WHO) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const p = PLAYERS[who]
      const row = g === 'skip-it' ? playSkipIt(p, seed, skipPitch) : g === 'knock-cans' ? playCans(p, seed, skipPitch) : playSplash(p, seed)
      rows.push(row)
      console.log(`${g.padEnd(11)} ${who.padEnd(6)} s${seed}  ${String(row.score).padStart(4)}${row.medal ? ` ${row.medal}` : ''}  ${row.detail}`)
      dropRocks()
    }
  }
}
void heldTool

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const dir = join('dogfood-runs', `rocks-${ASSIST}-${stamp}`)
mkdirSync(dir, { recursive: true })
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, x) => a + x, 0) / xs.length) * 10) / 10 : NaN)
const md = [
  `# Rocks dogfood (${ASSIST}), ${stamp}`,
  '',
  'Headless: the real aim, rock tool, skip model and scoring at the big pond (tools/dogfood-rocks.ts).',
  '',
  '| Game | Player | Mean score | Best | Medals |',
  '|---|---|---|---|---|',
  ...GAMES.flatMap((g) => WHO.map((w) => {
    const rs = rows.filter((x) => x.game === g && x.who === w)
    return `| ${g} | ${w} | ${avg(rs.map((x) => x.score))} | ${Math.max(...rs.map((x) => x.score))} | ${rs.map((x) => x.medal ?? '-').join(', ')} |`
  })),
  '',
  ...rows.map((x) => `- ${x.game} ${x.who} s${x.seed}: ${x.score} (${x.detail})`),
  '',
]
writeFileSync(join(dir, 'summary.md'), md.join('\n'))
console.log(`\nWrote ${join(dir, 'summary.md')}`)
process.exit(0)
