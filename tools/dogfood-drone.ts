/**
 * Dogfood Haw's drone headless: Claude flies every course as a bot, an adult and
 * a kid (tests/dogfood/kit.ts PLAYERS) in the real drone sim on the real farm, with
 * the controls a person has: W to go (on or off, no half stick on a keyboard),
 * Space / C to climb and drop, the mouse to turn at the speed a hand sweeps.
 * People see the game late (lagMs), take a moment when the next ring lights up
 * (reactMs), press with shaky timing (jitterMs) and sometimes fumble (missRate).
 *
 * The browser kit (npm run dogfood -- --game drone-hay) plays the same way with
 * real keys and a clip, but in the cloud's software renderer one game second
 * takes minutes. This runs the same pilot in a second, so every player and seed
 * can fly every course.
 *
 *   npm run dogfood:drone                     # Easy, 3 seeds per player
 *   npm run dogfood:drone -- --assist pro --seeds 5
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeHeights, type Heightmap } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { PLAYERS, type Skill } from '../tests/dogfood/kit.ts'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { performance: unknown }).performance ??= { now: () => Date.now() }

const { DroneSim, NO_CONTROLS } = await import('../src/games/drone/sim.ts')
const { DRONE_COURSES, PAD } = await import('../src/games/drone/courses.ts')
const { pilot } = await import('../src/games/drone/pilot.ts')
const { registerDroneGames, droneRun, guideTarget } = await import('../src/games/drone/droneGames.ts')
const { setDroneAssist } = await import('../src/games/drone/assist.ts')
const { startActivity, tickActivities, activityState, quitActivity } = await import('../src/games/activities.ts')

const arg = (name: string, def = '') => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? def : process.argv[i + 1]
}
const ASSIST = arg('assist', 'easy') as 'easy' | 'pro'
const SEEDS = Number(arg('seeds', '3'))
const WHO = arg('as', 'bot,adult,kid').split(',')
const COURSES = arg('course', DRONE_COURSES.map((c) => c.id).join(',')).split(',')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm: Heightmap = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
if (existsSync('public/terrain/trees.bin')) hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
if (existsSync('public/terrain/cedar.bin')) hm.cedar = new Uint8Array(readFileSync('public/terrain/cedar.bin'))
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
const sim = new DroneSim(R, world, hm, PAD)
world.step()
pilot.sim = sim
registerDroneGames(hm)
setDroneAssist(ASSIST)

const DT = 1 / 60
type Ctl = typeof NO_CONTROLS

function rng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, gauss: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) }
}

interface Seen { t: number; x: number; y: number; z: number; vx: number; vz: number; yaw: number; target: THREE.Vector3 | null; ring: number; landing: boolean }
interface RunResult { course: string; who: string; seed: number; time: number | null; rings: number; of: number; bumps: number; leafHits: number; stuckS: number; worstRing: number; turnsAround: number }

/** One person flying one course. */
function fly(courseId: string, skill: Skill, seed: number): RunResult {
  const id = `drone-${courseId}` // one id per game; the level comes from setDroneAssist
  const r = rng(seed * 7919 + courseId.length)
  const maxTurn = skill.name === 'bot' ? 0.08 : skill.name === 'adult' ? 0.05 : 0.035 // rad per frame a hand sweeps the mouse
  const history: Seen[] = []
  // Keys as held, and what the player has decided (applied after their timing error).
  const held = { w: false, s: false, a: false, d: false, up: false, down: false }
  const pending: { at: number; key: keyof typeof held; on: boolean }[] = []
  let turnNoise = 0, maxPassed = 0
  let t = 0, retargetAt = 0, lastRing = -1, lastRingAt = 0, stuckS = 0, worstRing = 0, turnsAround = 0, prevErrSign = 0
  const b0 = sim.bumps, l0 = sim.leafHits

  const want = (key: keyof typeof held, on: boolean) => {
    const last = pending.filter((p) => p.key === key).at(-1)
    if ((last ? last.on : held[key]) === on) return
    if (on && r.next() < skill.missRate) return // fumbled: tries again next frame it's still wanted
    pending.push({ at: t + Math.abs(skill.jitterMs * r.gauss()) / 1000, key, on })
  }

  startActivity(id)
  const of = droneRun.course?.course.gates.length ?? 0
  let res: RunResult | null = null
  for (let i = 0; i < 320 / DT; i++) {
    const st = activityState()
    if (!st.running) break
    const running = st.running.phase === 'running'
    const target = guideTarget(hm)
    history.push({ t, x: sim.pos.x, y: sim.pos.y, z: sim.pos.z, vx: sim.vel.x, vz: sim.vel.z, yaw: sim.yaw, target: target?.clone() ?? null, ring: droneRun.course?.next ?? -1, landing: droneRun.landing })
    while (history.length > 2 && history[1].t <= t - skill.lagMs / 1000) history.shift()
    const seen = history[0]
    let ctl: Ctl = NO_CONTROLS
    if (running) {
      if (seen.ring !== lastRing) {
        if (lastRing >= 0) worstRing = Math.max(worstRing, t - lastRingAt)
        lastRing = seen.ring; lastRingAt = t; retargetAt = t + skill.reactMs / 1000
      }
      stuckS = Math.max(stuckS, t - lastRingAt)
      const aim = t >= retargetAt ? seen.target : null
      let turn = 0
      if (aim) {
        const dx = aim.x - seen.x, dz = aim.z - seen.z, dy = aim.y - seen.y
        const flat = Math.hypot(dx, dz)
        const err = Math.atan2(Math.sin(Math.atan2(-dx, -dz) - seen.yaw), Math.cos(Math.atan2(-dx, -dz) - seen.yaw))
        const close = flat < 5
        if (skill.jitterMs) turnNoise = turnNoise * 0.92 + r.gauss() * skill.jitterMs * 0.00006
        turn = close ? 0 : THREE.MathUtils.clamp(err, -maxTurn, maxTurn) + turnNoise
        const sign = Math.sign(err)
        if (Math.abs(err) > 2.5 && sign !== prevErrSign && prevErrSign !== 0) turnsAround++
        prevErrSign = sign
        if (close) {
          // Near the ring or over the pad, a player stops turning and nudges with W A S D instead.
          const fx = -Math.sin(seen.yaw), fz = -Math.cos(seen.yaw)
          const along = dx * fx + dz * fz, side = dx * -fz + dz * fx
          const dead = seen.landing ? 1.2 : 0.8
          // Still well below or above the ring: hold position and climb first.
          const level = Math.abs(dy) < 1.5
          want('w', along > dead || (!seen.landing && level && Math.abs(err) < 1.2))
          want('s', along < -dead && seen.landing)
          want('d', side > dead)
          want('a', side < -dead)
        } else if (ASSIST === 'pro') {
          // Pro keeps sliding: a pilot brakes (S) in time to stop at the ring and leans against drift (A/D).
          const fx = -Math.sin(seen.yaw), fz = -Math.cos(seen.yaw)
          const vAlong = seen.vx * fx + seen.vz * fz, vSide = seen.vx * -fz + seen.vz * fx
          const stopDist = (Math.max(0, vAlong) ** 2) / (2 * 6.9)
          const brake = stopDist > flat - (seen.landing ? 1 : 4)
          const climbS = Math.abs(dy) / 4, flyS = flat / Math.max(4, vAlong)
          want('w', !brake && Math.abs(err) < 0.45 && flyS > climbS * 0.8 - 0.3)
          want('s', brake && vAlong > 1)
          want('d', vSide < -1.5); want('a', vSide > 1.5)
        } else {
          // Ease off when the ring is far above or below: it'd fly under or over it.
          const climbS = Math.abs(dy) / 4, flyS = flat / 10
          want('w', Math.abs(err) < 0.45 && flyS > climbS * 0.8 - 0.3); want('s', false); want('a', false); want('d', false)
        }
        const vert = seen.landing ? (flat < 2 ? -1 : 0) : dy > 0.6 ? 1 : dy < -0.6 ? -1 : 0
        want('up', vert > 0)
        want('down', vert < 0)
      } else {
        want('w', false); want('s', false); want('a', false); want('d', false); want('up', false); want('down', false)
      }
      for (let k = pending.length - 1; k >= 0; k--) if (pending[k].at <= t) { held[pending[k].key] = pending[k].on; pending.splice(k, 1) }
      ctl = { moveX: (held.d ? 1 : 0) - (held.a ? 1 : 0), moveY: (held.w ? 1 : 0) - (held.s ? 1 : 0), turn, vertical: (held.up ? 1 : 0) - (held.down ? 1 : 0), boost: false }
    }
    sim.step(DT, ctl, ASSIST)
    tickActivities(DT)
    maxPassed = Math.max(maxPassed, droneRun.course?.passed ?? 0)
    t += DT
  }
  if (activityState().running) quitActivity()
  const last = activityState().lastResult
  const passed = maxPassed
  res = {
    course: courseId, who: skill.name, seed,
    time: last && last.completed ? Math.round(last.value * 10) / 10 : null,
    rings: last?.completed ? of : passed, of,
    bumps: sim.bumps - b0, leafHits: sim.leafHits - l0,
    stuckS: Math.round(stuckS * 10) / 10, worstRing: Math.round(Math.max(worstRing, stuckS) * 10) / 10, turnsAround,
  }
  return res
}

const rows: RunResult[] = []
for (const c of COURSES) {
  for (const who of WHO) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const row = fly(c, PLAYERS[who], seed)
      rows.push(row)
      console.log(`${c.padEnd(6)} ${who.padEnd(6)} s${seed}  ${row.time !== null ? `${row.time} s` : `not finished (${row.rings}/${row.of})`}  bumps ${row.bumps}  leaves ${row.leafHits}  slowest ring ${row.worstRing} s  turn-arounds ${row.turnsAround}`)
    }
  }
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const dir = join('dogfood-runs', `drone-${ASSIST}-${stamp}`)
mkdirSync(dir, { recursive: true })
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, x) => a + x, 0) / xs.length) * 10) / 10 : NaN)
const md = [
  `# Drone dogfood (${ASSIST}), ${stamp}`,
  '',
  'Headless: the real drone sim on the real farm, flown with keyboard-and-mouse limits (tools/dogfood-drone.ts).',
  '',
  '| Course | Player | Finished | Mean time | Best | Mean bumps | Mean leaf hits | Slowest ring |',
  '|---|---|---|---|---|---|---|---|',
  ...COURSES.flatMap((c) => WHO.map((w) => {
    const rs = rows.filter((x) => x.course === c && x.who === w)
    const done = rs.filter((x) => x.time !== null)
    return `| ${c} | ${w} | ${done.length}/${rs.length} | ${done.length ? `${avg(done.map((x) => x.time!))} s` : '-'} | ${done.length ? `${Math.min(...done.map((x) => x.time!))} s` : '-'} | ${avg(rs.map((x) => x.bumps))} | ${avg(rs.map((x) => x.leafHits))} | ${Math.max(...rs.map((x) => x.worstRing))} s |`
  })),
  '',
  ...WHO.map((w) => `- **${w}**: ${PLAYERS[w].about}. Sees ${PLAYERS[w].lagMs} ms late, reacts in ${PLAYERS[w].reactMs} ms, timing ±${PLAYERS[w].jitterMs} ms, misses ${Math.round(PLAYERS[w].missRate * 100)}% of presses.`),
  '',
]
writeFileSync(join(dir, 'summary.md'), md.join('\n'))
writeFileSync(join(dir, 'runs.json'), JSON.stringify(rows, null, 2))
console.log(`\nWrote ${join(dir, 'summary.md')}`)
process.exit(0)
