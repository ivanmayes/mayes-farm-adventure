/**
 * Dogfood the Hay Bale Range headless: Claude plays full two-minute games as a bot,
 * an adult and a kid (tests/dogfood/kit.ts PLAYERS) on every helper level, with the
 * slingshot or the foam blaster, through the real aim code (src/games/aim.ts), the
 * real projectiles and the real range on the real farm.
 *
 * A player picks a target, takes a moment to react and sweep the mouse onto it, then
 * shoots. Hands aren't exact: the aim lands a little off (more for kids), the slingshot
 * pull is held a shaky length, and without the whole aim line the drop is a guess. The
 * wind isn't drawn on the aim line, so nobody allows for it. People see the game late
 * (lagMs), so the moving tin is led from where it was.
 *
 *   npm run dogfood:range                         # every player, level and tool, 2 seeds
 *   npm run dogfood:range -- --as kid --level little --tool blaster --seeds 5
 *
 * Writes dogfood-runs/range-<time>/summary.md and runs.json.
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

const { startActivity, tickActivities, activityState, useActivityHud } = await import('../src/games/activities.ts')
const { initProjectiles, tickProjectiles } = await import('../src/games/projectiles.ts')
const { tickTargets, listTargets } = await import('../src/games/targets.ts')
const { aimState, updateAim } = await import('../src/games/aim.ts')
const { registerHayBaleRange, RANGE_ID, rangeState, switchRangeTool } = await import('../src/games/range/range.ts')
const { setHelperLevel } = await import('../src/games/range/helper.ts')
const { rangeSpots } = await import('../src/games/range/spots.ts')
const { RANGE, HELPERS, RIBBONS } = await import('../src/games/range/rules.ts')
type HelperLevel = import('../src/games/range/rules.ts').HelperLevel

const arg = (name: string, def = '') => {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? def : process.argv[i + 1]
}
const WHO = arg('as', 'bot,adult,kid').split(',')
const LEVELS = arg('level', 'little,big,grown').split(',') as HelperLevel[]
const TOOLS = arg('tool', 'slingshot,blaster').split(',') as ('slingshot' | 'blaster')[]
const SEEDS = Number(arg('seeds', '2'))

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const hb = readFileSync('public/terrain/heights.bin')
const hm: Heightmap = { meta, heights: decodeHeights(meta, new Uint16Array(hb.buffer, hb.byteOffset, hb.length / 2)) }
if (existsSync('public/terrain/trees.bin')) hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
if (existsSync('public/terrain/cedar.bin')) hm.cedar = new Uint8Array(readFileSync('public/terrain/cedar.bin'))
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
world.step()
initProjectiles(R, world, hm)
registerHayBaleRange(hm)
const spots = rangeSpots(hm)
// Where the player's hand is on the firing line (Player.tsx: 1.55 m up, 0.25 m to the right).
const hand = new THREE.Vector3(RANGE.x + 0.25, spots.start.y + 1.55, RANGE.z)

const DT = 1 / 60
const DEG = Math.PI / 180

/** How well each player aims, on top of the kit's timing skills. */
const AIM: Record<string, { deg: number; guessDeg: number; sweepDegPerS: number; minSweepMs: number; lead: number }> = {
  bot: { deg: 0, guessDeg: 0, sweepDegPerS: 1e9, minSweepMs: 0, lead: 1 },
  adult: { deg: 0.35, guessDeg: 0.8, sweepDegPerS: 220, minSweepMs: 220, lead: 0.9 },
  kid: { deg: 0.9, guessDeg: 1.8, sweepDegPerS: 120, minSweepMs: 420, lead: 0.5 },
}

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

/** The low launch direction that lands on (x, y, z) at this speed and gravity, or null when out of reach. */
function solve(to: THREE.Vector3, speed: number, g: number): THREE.Vector3 | null {
  const dx = to.x - hand.x, dz = to.z - hand.z, h = to.y - hand.y
  const d = Math.hypot(dx, dz)
  const disc = speed ** 4 - g * (g * d * d + 2 * h * speed * speed)
  if (disc < 0) return null
  const th = Math.atan((speed * speed - Math.sqrt(disc)) / (g * d))
  return new THREE.Vector3((dx / d) * Math.cos(th), Math.sin(th), (dz / d) * Math.cos(th))
}

const rotate = (v: THREE.Vector3, yaw: number, pitch: number) => {
  const p = Math.asin(THREE.MathUtils.clamp(v.y, -1, 1)) + pitch
  const y = Math.atan2(v.x, v.z) + yaw
  return new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p))
}

interface Snap { t: number; resting: string[]; targets: { id: string; x: number; y: number; z: number; r: number; up: boolean; points: number }[] }

interface RunResult {
  who: string; level: HelperLevel; tool: string; seed: number
  score: number; ribbon: string; shots: number; hits: number; accuracy: number; bestStreak: number; pyramids: number
  byKind: Record<string, { shots: number; hits: number }>
}

const SCOPE_GUESS: Record<HelperLevel, number> = { little: 0.15, big: 0.3, grown: 0.6 }

function kindOf(id: string) { return id.split(':')[1] }

function play(skill: Skill, level: HelperLevel, tool: 'slingshot' | 'blaster', seed: number): RunResult {
  const r = rng(seed * 7919 + level.length * 31 + (tool === 'blaster' ? 3 : 0))
  const aimSkill = AIM[skill.name]
  // How much of the drop the player still has to guess with the scope: Little lights the right
  // distance line, Big kid reads the distance and picks the line, Grown-up judges the distance.
  const guess = SCOPE_GUESS[level]
  const swayLeft = HELPERS[level].sway * (skill.name === 'kid' ? 0.7 : skill.name === 'adult' ? 0.2 : 0)
  setHelperLevel(level)
  startActivity(RANGE_ID)
  const history: Snap[] = []
  let t = 0
  // Countdown.
  while (activityState().running?.phase === 'countdown') { tickActivities(DT, RANGE); t += DT }
  tickActivities(DT, RANGE); t += DT // first running tick hands out the tool
  if (tool === 'blaster') switchRangeTool()

  let state: 'choose' | 'sweep' | 'pull' | 'wait' = 'choose'
  let until = 0
  let target: string | null = null
  let holdS = 0
  let look = new THREE.Vector3(0, 0, -1)
  let fireHeld = false, firePressed = false
  let bestStreak = 0, pyramids = 0, lastCans = 6
  const byKind: RunResult['byKind'] = {}
  let shotKind = ''
  let hitsBefore = 0
  let lastRs: ReturnType<typeof rangeState> = null

  const seen = (): Snap => {
    const want = t - skill.lagMs / 1000
    for (let i = history.length - 1; i >= 0; i--) if (history[i].t <= want) return history[i]
    return history[0]
  }
  const pick = (s: Snap) => {
    const up = s.targets.filter((x) => x.up && !s.resting.includes(x.id))
    if (!up.length) return null
    const score = (x: Snap['targets'][number]) => {
      const d = Math.hypot(x.x - hand.x, x.z - hand.z)
      const value = x.id.includes(':board:') ? 30 : x.points || 10
      return (value * (x.r + HELPERS[level].pad) ** 2) / d
    }
    if (skill.name === 'kid') {
      // Kids go for what catches the eye: bigger and nearer, with a dash of chance.
      const w = up.map(score), sum = w.reduce((a, b) => a + b, 0)
      let k = r.next() * sum
      for (let i = 0; i < up.length; i++) if ((k -= w[i]) <= 0) return up[i].id
      return up[up.length - 1].id
    }
    return up.reduce((a, b) => (score(b) > score(a) ? b : a)).id
  }
  /** Where the player wants the shot to land on the target: its middle, led if it moves. */
  const aimPoint = (id: string, s: Snap) => {
    const now = s.targets.find((x) => x.id === id)
    if (!now) return null
    const p = new THREE.Vector3(now.x, now.y + (kindOf(id) === 'can' ? 0.12 : 0), now.z)
    const before = history.find((h) => h.t >= s.t - 0.25)?.targets.find((x) => x.id === id)
    if (before && s.t > 0.25) {
      const vx = (now.x - before.x) / 0.25
      const flight = Math.hypot(p.x - hand.x, p.z - hand.z) / (aimState.tool?.speed ?? 30)
      p.x += vx * (flight + skill.lagMs / 1000) * aimSkill.lead
    }
    return p
  }

  while (activityState().running) {
    const snap: Snap = { t, resting: rangeState()?.resting ?? [], targets: listTargets().filter((x) => x.id.startsWith('range:')).map((x) => ({ id: x.id, x: x.x, y: x.y, z: x.z, r: x.radius, up: x.up, points: x.points })) }
    history.push(snap)
    while (history.length > 2 && history[1].t < t - 2) history.shift()
    const s = seen()
    firePressed = false
    const tl = aimState.tool!

    if (state === 'choose') {
      target = pick(s)
      if (target) {
        const p = aimPoint(target, s)
        const sweepDeg = p ? Math.acos(THREE.MathUtils.clamp(look.dot(p.clone().sub(hand).normalize()), -1, 1)) / DEG : 0
        until = t + (skill.reactMs + Math.max(aimSkill.minSweepMs, (sweepDeg / aimSkill.sweepDegPerS) * 1000) + Math.abs(r.gauss()) * skill.jitterMs) / 1000
        state = 'sweep'
      }
    } else if (state === 'sweep' && t >= until) {
      if (!s.targets.find((x) => x.id === target)?.up || s.resting.includes(target!)) state = 'choose'
      else if (tl.ammo === 0 || aimState.time - aimState.lastFired < (tl.cooldown ?? 0.35)) until = t + 0.1 // reloading: wait for it
      else if (r.next() < skill.missRate) { until = t + 0.3; state = 'wait' } // fumbled the click
      else if ((tl.chargeTime ?? 0) > 0) {
        firePressed = true; fireHeld = true
        holdS = Math.max(0.15, tl.chargeTime! + 0.15 + (skill.jitterMs * 2 * r.gauss()) / 1000)
        until = t + holdS
        state = 'pull'
      } else {
        firePressed = true
        state = 'wait'; until = t + 0.32
      }
    } else if (state === 'pull' && t >= until) {
      fireHeld = false
      state = 'wait'; until = t + 0.5
    } else if (state === 'wait' && t >= until) {
      state = 'choose'
    }

    // Where the player points: the right launch for the target, then their hand error.
    const releasing = (state === 'wait' && !fireHeld && aimState.charging) || (firePressed && !(tl.chargeTime ?? 0))
    if (target && (state === 'sweep' || state === 'pull' || releasing)) {
      const p = aimPoint(target, s)
      if (p) {
        const charge = aimState.charging ? aimState.charge : 1
        const speedNow = (tl.minSpeed ?? tl.speed) + (tl.speed - (tl.minSpeed ?? tl.speed)) * charge
        // The scope's lines are drawn for the pull you have, so you aim for it.
        const dir = solve(p, speedNow, tl.gravity ?? 9.81)
        if (dir) {
          const loft = (tl.loft ?? 0) * DEG
          look = rotate(dir, 0, -loft)
          if (releasing) {
            // Scope sway: kids shoot through it, adults hold their breath first.
            const sw = swayLeft * r.gauss()
            look = rotate(look, aimSkill.deg * DEG * r.gauss() + sw, (aimSkill.deg + aimSkill.guessDeg * guess) * DEG * r.gauss() + 0.75 * sw)
            shotKind = kindOf(target)
            byKind[shotKind] ??= { shots: 0, hits: 0 }
            byKind[shotKind].shots++
            hitsBefore = rangeState()?.hits ?? 0
          }
        }
      }
    }

    updateAim(DT, { aim: true, fireHeld, firePressed }, hand, look)
    tickProjectiles(DT)
    tickTargets(DT)
    tickActivities(DT, RANGE)
    t += DT
    const rs = rangeState()
    if (rs) {
      lastRs = rs
      bestStreak = Math.max(bestStreak, rs.streak)
      if (rs.cansUp === 0 && lastCans > 0) pyramids++
      lastCans = rs.cansUp
      if (shotKind && rs.hits > hitsBefore) { byKind[shotKind].hits++; shotKind = '' ; hitsBefore = rs.hits }
    }
  }
  const res = useActivityHud.getState().result
  const last = activityState().lastResult
  // Every shot ends as a hit or a miss in the range's own count (a shot into a resting board is neither).
  const hits = lastRs?.hits ?? 0
  const shots = hits + (lastRs?.misses ?? 0)
  return {
    who: skill.name, level, tool, seed, score: last?.value ?? 0, ribbon: res?.note ?? '',
    shots, hits, accuracy: shots ? Math.round((hits / shots) * 100) : 0, bestStreak, pyramids, byKind,
  }
}

const rows: RunResult[] = []
for (const level of LEVELS) for (const tool of TOOLS) for (const who of WHO) for (let seed = 1; seed <= SEEDS; seed++) {
  const row = play(PLAYERS[who], level, tool, seed)
  rows.push(row)
  console.log(`${level.padEnd(6)} ${tool.padEnd(9)} ${who.padEnd(6)} s${seed}  ${String(row.score).padStart(4)} pts  ${row.ribbon.padEnd(26)} ${row.hits}/${row.shots} hits (${row.accuracy}%)  streak ${row.bestStreak}  pyramids ${row.pyramids}`)
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const dir = join('dogfood-runs', `range-${stamp}`)
mkdirSync(dir, { recursive: true })
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, x) => a + x, 0) / xs.length) : NaN)
const kinds = ['can', 'board', 'balloon', 'tin']
const md = [
  `# Hay Bale Range dogfood, ${stamp}`,
  '',
  'Headless: full two-minute games through the real aim code, projectiles and range on the real farm (tools/dogfood-range.ts).',
  `Ribbons: ${RIBBONS.map((r) => `${r.name} ${r.at}`).join(', ')}. Hit % per target kind is approximate: a quick second shot can take the first one's hit.`,
  '',
  '| Level | Tool | Player | Mean score | Range | Ribbons | Mean accuracy | Best streak | Pyramids | ' + kinds.map((k) => `${k} hit % (shots)`).join(' | ') + ' |',
  '|---|---|---|---|---|---|---|---|---|' + kinds.map(() => '---|').join(''),
  ...LEVELS.flatMap((l) => TOOLS.flatMap((tool) => WHO.map((w) => {
    const rs = rows.filter((x) => x.level === l && x.tool === tool && x.who === w)
    const kindPct = kinds.map((k) => {
      const s = rs.reduce((a, x) => a + (x.byKind[k]?.shots ?? 0), 0), h = rs.reduce((a, x) => a + (x.byKind[k]?.hits ?? 0), 0)
      return s ? `${Math.round((h / s) * 100)}% (${s})` : '-'
    })
    return `| ${l} | ${tool} | ${w} | ${avg(rs.map((x) => x.score))} | ${Math.min(...rs.map((x) => x.score))}-${Math.max(...rs.map((x) => x.score))} | ${rs.map((x) => x.ribbon.replace(/ ribbon!|!/, '').replace(/^\d+ more for a .*/, 'none')).join(', ')} | ${avg(rs.map((x) => x.accuracy))}% | ${Math.max(...rs.map((x) => x.bestStreak))} | ${avg(rs.map((x) => x.pyramids))} | ${kindPct.join(' | ')} |`
  }))),
  '',
  ...WHO.map((w) => `- **${w}**: ${PLAYERS[w].about}. Sees ${PLAYERS[w].lagMs} ms late, reacts in ${PLAYERS[w].reactMs} ms, aim off by ~${AIM[w].deg}° (+${AIM[w].guessDeg}° of drop guessing without the aim line), misses ${Math.round(PLAYERS[w].missRate * 100)}% of clicks.`),
  '',
]
writeFileSync(join(dir, 'summary.md'), md.join('\n'))
writeFileSync(join(dir, 'runs.json'), JSON.stringify(rows, null, 2))
console.log(`\nWrote ${join(dir, 'summary.md')}`)
process.exit(0)
