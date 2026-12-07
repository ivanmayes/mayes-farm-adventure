/**
 * Headless check of the wildlife system (src/wildlife/) on the real farm data:
 * habitat bake, resident seeding, the ambient ring, rare days, the brain and its
 * timing, and the built models.
 *   npm run check:wildlife
 */
import { existsSync, readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight } from '../src/terrain/heightmap.ts'
import { prepareWater, waterLevelAt, getWater } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { bakeHabitat, cellAt, Cls, CLASS_NAMES, towardsWoods, walkable } from '../src/wildlife/habitat.ts'
import { SPECIES, activity } from '../src/wildlife/species.ts'
import { Population, AMBIENT_CAP } from '../src/wildlife/spawner.ts'
import { FLYOVER, TreeIndex, spreadAlarm, step, type Agent, type Threat } from '../src/wildlife/brain.ts'
import { wildlifeTrees } from '../src/wildlife/trees.ts'

;(globalThis as unknown as { performance: unknown }).performance ??= { now: () => Date.now() }

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }

// Load the farm exactly as App.tsx does: trees.bin, trees, bluff rocks, water, building pads.
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)), treeCover: Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255) }
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const wet = (x: number, z: number) => waterLevelAt(x, z) > sampleHeight(hm, x, z)

// ---- Habitat ----
const h = bakeHabitat(hm)
check(h.bakeMs < 150, `habitat bake ${h.bakeMs.toFixed(0)} ms (< 150)`)
const counts = CLASS_NAMES.map((_, k) => { let n = 0; for (let i = 0; i < h.cls.length; i++) if (h.cls[i] === k && h.inside[i]) n++; return n })
console.log('     hectares inside the farm:', Object.fromEntries(CLASS_NAMES.map((name, k) => [name, Math.round((counts[k] * 64) / 10000)])))
for (const k of [Cls.Woods, Cls.Edge, Cls.Open, Cls.Creek, Cls.Pond]) check(counts[k] > 20, `farm has ${CLASS_NAMES[k]} cells (${counts[k]})`)
const farmPonds = getWater().ponds.filter((p) => h.zone[cellAt(h, p.center[0], p.center[1])])
check(farmPonds.length >= 7 && farmPonds.every((p) => h.cls[cellAt(h, p.center[0], p.center[1])] === Cls.Water), `every pond centre is water (${farmPonds.length} ponds)`)
let bluffNearWest = 0
for (let z = 0; z <= 80; z += 8) for (let x = -300; x <= -220; x += 8) if (h.cls[cellAt(h, x, z)] === Cls.Bluff) bluffNearWest++
check(bluffNearWest > 0, `the west bluff (-262, 40) has bluff cells (${bluffNearWest})`)
for (const sp of SPECIES) {
  if (sp.groups === 0 && sp.flyover) continue // only ever seen passing over
  let n = 0
  for (let i = 0; i < h.cls.length; i++) if (h.inside[i] && sp.score(h, i) > 0) n++
  check(n > 0, `${sp.id} likes ${n} cells inside the farm`)
}

// ---- Residents ----
const trees = new TreeIndex(wildlifeTrees(treeSpots(hm)))
const ALL_MODELS = new Set(SPECIES.flatMap((s) => [...s.models, ...(s.leaderModel ? [s.leaderModel] : [])]))
const mk = (seed = 7, forced: string[] = [], available = ALL_MODELS) =>
  new Population(h, { seed, available, trees, wet, forced, date: new Date(2026, 11, 6) })
const t0 = performance.now()
const pop = mk()
pop.update(0, 0, 7.5, 'fall', () => false)
console.log(`     population seeded in ${(performance.now() - t0).toFixed(0)} ms`)
const bySp = (p: Population, id: string) => p.agents.filter((a) => a.sp.id === id)
const deer = bySp(pop, 'deer')
check(deer.length >= 14 && deer.length <= 30, `${deer.length} deer residents (14..30)`)
check(bySp(pop, 'vulture').length >= 4 && bySp(pop, 'heron').length === 3 && bySp(pop, 'coyote').length >= 2, 'vultures, herons and coyotes seeded')
const again = mk()
again.update(0, 0, 7.5, 'fall', () => false)
check(JSON.stringify(again.residents.map((a) => [a.sp.id, Math.round(a.x), Math.round(a.z)])) === JSON.stringify(pop.residents.map((a) => [a.sp.id, Math.round(a.x), Math.round(a.z)])), 'same seed, same residents')
const okSpot = (a: Agent) => a.sp.body === 'soar' || a.sp.body === 'bat' || a.lift > 1 || walkable(h, a.x, a.z) && !wet(a.x, a.z)
const badRes = pop.residents.filter((a) => a.present && !okSpot(a))
check(badRes.length === 0, `no resident in water, on a bluff or a building pad (${badRes.map((a) => `${a.sp.id}@${Math.round(a.x)},${Math.round(a.z)}`).join(' ')})`)
check(pop.residents.every((a) => a.home && a.home.feeds.length > 0), 'every resident has a bed and feeding spots')

// ---- Rare days ----
const elkForced = mk(7, ['elk'])
elkForced.update(0, 0, 7.5, 'summer', () => false)
const elk = bySp(elkForced, 'elk').filter((a) => a.present)
check(elk.length >= 7 && elk.every((a) => { const i = cellAt(h, a.x, a.z); return h.cover[i] < 0.2 }), `#wildlife=elk: ${elk.length} elk out, all in open fields`)
let elkDays = 0
for (let d = 1; d <= 200; d++) {
  const p = mk(7, [], ALL_MODELS)
  ;(p as unknown as { date: Date }).date = new Date(2026, 0, d)
  p.update(0, 0, 7.5, 'fall', () => false)
  if (p.rare.elk) elkDays++
}
check(elkDays > 40 && elkDays < 100, `elk out on ${elkDays} of 200 fall days (about 35%)`)
const winter = mk()
winter.update(0, 0, 7.5, 'winter', () => false)
check(bySp(winter, 'bear').every((a) => !a.present), 'no bear in winter')
const dawnPop = mk()
dawnPop.update(0, 0, 5, 'fall', () => false)
const key0 = dawnPop.dayKey
dawnPop.update(0, 0, 7.2, 'fall', () => false)
check(dawnPop.dayKey !== key0, `passing dawn rolls a new day (${key0} -> ${dawnPop.dayKey})`)

// ---- Ambient ring ----
const amb = mk()
const P: [number, number] = [-140, -520] // the farmstead
amb.update(P[0], P[1], 8, 'summer', () => false)
const ambient = () => amb.agents.filter((a) => !a.resident)
const first = ambient().map((a) => `${a.sp.id}@${Math.round(a.x)},${Math.round(a.z)}`).sort()
check(first.length > 3 && first.length <= AMBIENT_CAP, `${first.length} critters round the farmstead at 8 AM`)
check(ambient().every((a) => { const d = Math.hypot(a.x - P[0], a.z - P[1]); return d > 20 && d < 170 }), 'critters spawn in the ring round the player')
const west = ambient().filter((a) => a.x < P[0]).length
check(west > first.length * 0.2 && west < first.length * 0.8, `critters on both sides of the player (${west} west of ${first.length})`)
check(ambient().every(okSpot), 'no critter in water, on a bluff or a pad')
amb.update(P[0] + 450, P[1] + 400, 8, 'summer', () => false)
check(!amb.agents.some((a) => !a.resident && Math.hypot(a.x - P[0], a.z - P[1]) < 100), 'walking 600 m away drops them')
amb.update(P[0], P[1], 8, 'summer', () => false)
const back = ambient().map((a) => `${a.sp.id}@${Math.round(a.x)},${Math.round(a.z)}`).sort()
check(JSON.stringify(back) === JSON.stringify(first), 'coming back finds the same critters in the same spots')
const inView = mk()
inView.update(P[0], P[1], 8, 'summer', () => true)
check(inView.agents.filter((a) => !a.resident).every((a) => Math.hypot(a.x - P[0], a.z - P[1]) > 80), 'nothing pops up close in view')

const ids = (p: Population) => new Set(p.agents.filter((a) => !a.resident).map((a) => a.sp.id))
const noonSp = new Set<string>(), nightSp = new Set<string>()
for (const [x, z] of [[-140, -520], [0, 400], [380, 480], [-200, 100], [100, -100], [300, 150]] as const) {
  const n = mk(); n.update(x, z, 12, 'summer', () => false); ids(n).forEach((s) => noonSp.add(s))
  const g = mk(); g.update(x, z, 22, 'summer', () => false); ids(g).forEach((s) => nightSp.add(s))
}
console.log('     noon:', [...noonSp].join(' '), '| 10 PM:', [...nightSp].join(' '))
check(!noonSp.has('frog') && !noonSp.has('raccoon') && !noonSp.has('owl'), 'no frogs, raccoons or owls at noon')
check(!nightSp.has('squirrel') && !nightSp.has('songbird'), 'no squirrels or songbirds at 10 PM')
check(nightSp.has('frog') && noonSp.has('squirrel'), 'frogs at night, squirrels by day')

// ---- Brain ----
const sp0 = (id: string) => SPECIES.find((s) => s.id === id)!
const env = pop.env
env.hour = 7.5; env.season = 'fall'
/** A calm deer standing on open ground near the woods, and a fresh copy of it per test. */
const base = deer.find((a) => a.present && h.cover[cellAt(h, a.x, a.z)] < 0.45)!
const fresh = (sp = base.sp): Agent => ({ ...base, sp, state: 'forage', timer: 30, meter: 0, lift: 0, hidden: false, verb: 'eat', leader: null })
const run = (a: Agent, secs: number, threats: Threat[], f?: (t: number) => void) => { for (let t = 0; t < secs; t += 1 / 30) { f?.(t); step(a, 1 / 30, env, threats) } }
const at = (a: Agent, d: number, factor: number): Threat[] => [{ x: a.x + d, z: a.z, factor }]

let a = fresh(); run(a, 2, at(a, 25, 1))
check(a.state === 'flee' || a.state === 'hide', `walking up to 25 m: the deer flees (${a.state})`)
a = fresh(); const d0 = Math.hypot(a.x - base.x, a.z - base.z); run(a, 3, at(base, 18, 0.45))
check(a.state !== 'flee' && a.state !== 'hide' && Math.hypot(a.x - base.x, a.z - base.z) - d0 < 3, `crouching at 18 m: it stays put (${a.state}, meter ${a.meter.toFixed(2)})`)
a = fresh(); run(a, 2, at(a, 50, 2.2))
check(a.state === 'flee' || a.state === 'hide', `a vehicle at 50 m: it flees (${a.state})`)
// Threat on the open side: the deer runs away from it, into the woods.
const [wx, wz] = towardsWoods(h, base.x, base.z)
a = fresh(); run(a, 1, [{ x: a.x - wx * 25, z: a.z - wz * 25, factor: 1 }])
for (let k = 0; k < 600 && a.state === 'flee'; k++) step(a, 1 / 30, env, [])
const ci = cellAt(h, a.x, a.z)
check(h.dWoods[ci] < h.dWoods[cellAt(h, base.x, base.z)] + 1 || h.cover[ci] > 0.45, `it runs towards the woods (${h.dWoods[cellAt(h, base.x, base.z)].toFixed(0)} -> ${h.dWoods[ci].toFixed(0)} m from woods)`)
const rabbitSp = SPECIES.find((s) => s.id === 'rabbit')!
a = fresh(rabbitSp); run(a, 0.2, [{ x: a.x + 5, z: a.z, factor: 0, startle: 8 }])
check(a.state === 'flee', `a stone landing 5 m away startles a rabbit (${a.state})`)
a = fresh(rabbitSp); run(a, 1, [{ x: a.x + 15, z: a.z, factor: 0, startle: 8 }])
check(a.state !== 'flee', '...but not one 15 m away')
const squirrel = SPECIES.find((s) => s.id === 'squirrel')!
const woodsCell = (() => { for (const tr of treesNear(base.x, base.z)) return tr; return null })()
function* treesNear(x: number, z: number) { for (let r = 10; r < 400; r += 10) { const t = trees.nearest(x, z, r); if (t) { yield t; return } } }
check(!!woodsCell, "there is a tree near the deer bed for the squirrel check")
if (woodsCell) {
  a = { ...fresh(squirrel), x: woodsCell.x + 6, z: woodsCell.z }
  let maxLift = 0
  run(a, 8, [{ x: a.x + 10, z: a.z, factor: 1 }], () => { maxLift = Math.max(maxLift, a.lift) })
  check(maxLift > 3, `a squirrel runs up a trunk (${maxLift.toFixed(1)} m)`)
}
const opossum = SPECIES.find((s) => s.id === 'opossum')!
a = fresh(opossum); run(a, 1.5, at(a, 3, 1))
check(a.verb === 'dead', 'an opossum plays dead')
let wetSteps = 0
for (const r of pop.residents.filter((x) => x.sp.body === 'ground')) {
  const c = { ...r, state: 'forage' as const, meter: 0, timer: 1 }
  for (let k = 0; k < 6 * 30; k++) {
    step(c, 1 / 30, env, [{ x: c.x + 15, z: c.z + 5, factor: 1.6 }])
    if (wet(c.x, c.z) || !walkable(h, c.x, c.z)) wetSteps++
  }
}
check(wetSteps === 0, `fleeing never enters water, bluffs or pads (${wetSteps} bad steps)`)

// Groups: one songbird flushes, the flock goes with it to the same trees; one deer bolts, the herd follows.
const songbird = sp0('songbird')
const flock: Agent[] = [0, 1, 2, 3].map((k) => ({ ...fresh(songbird), id: 5000 + k, x: base.x + k * 2, z: base.z }))
for (const m of flock.slice(1)) m.leader = flock[0]
run(flock[1], 1, at(flock[1], 6, 1))
check(flock[1].state === 'flee', `a songbird 6 m from you flushes (${flock[1].state})`)
spreadAlarm(flock[1], flock, env)
const flushed = flock.filter((m) => m.state === 'flee')
const spreadTo = Math.max(...flushed.map((m) => Math.hypot(m.tx - flock[1].tx, m.tz - flock[1].tz)))
check(flushed.length === 4 && spreadTo < 8, `...and the whole flock goes with it, to the same spot (${flushed.length} of 4, within ${spreadTo.toFixed(1)} m)`)
const herd: Agent[] = [0, 1, 2].map((k) => ({ ...fresh(), id: 6000 + k, x: base.x + k * 3 }))
for (const m of herd.slice(1)) m.leader = herd[0]
run(herd[0], 2, at(herd[0], 25, 1))
spreadAlarm(herd[0], herd, env)
for (const m of herd.slice(1)) step(m, 1 / 30, env, [])
check(herd.every((m) => m.state === 'flee'), `one deer bolts, the herd bolts (${herd.map((m) => m.state).join(' ')})`)

// Flyovers: a flock passes high over you, crosses and is let go.
const sky = mk()
sky.update(P[0], P[1], 11, 'fall', () => false)
sky.env.hour = 11; sky.env.season = 'fall'
sky.flyoverIn = 0
sky.tick(1 / 30, P[0], P[1], [])
const over = sky.agents.filter((a) => a.tile === FLYOVER)
check(over.length >= 3 && over.every((a) => a.lift > 15 && a.verb === 'fly' && ['crow', 'goose'].includes(a.sp.id)), `a flock flies over (${over.length} ${over[0]?.sp.id}, ${over[0]?.lift.toFixed(0)} m up)`)
let closest = Infinity
const overIds = new Set(over.map((a) => a.id))
for (let t = 0; t < 150 && sky.agents.some((a) => overIds.has(a.id)); t += 0.25) {
  sky.tick(0.25, P[0], P[1], [])
  for (const a of sky.agents) if (a.tile === FLYOVER) closest = Math.min(closest, Math.hypot(a.x - P[0], a.z - P[1]))
}
check(closest < 90, `it passes near overhead (${closest.toFixed(0)} m to the side)`)
check(!sky.agents.some((a) => overIds.has(a.id)), 'and is gone once across')

// Timing: 500 animals, near (every frame) for a second's worth of frames.
const many: Agent[] = []
for (let k = 0; k < 500; k++) { const r = pop.residents[k % pop.residents.length]; many.push({ ...r, timer: k % 7, meter: 0 }) }
const threats: Threat[] = [{ x: base.x + 20, z: base.z, factor: 1 }]
const tt = performance.now()
for (let f = 0; f < 60; f++) for (const m of many) step(m, 1 / 60, env, threats)
const per = (performance.now() - tt) / 60
check(per < 1, `500 animals think in ${per.toFixed(3)} ms a frame (< 1)`)

// Calls: a deer that spots you snorts (once), frogs call at night.
const { playCalls } = await import('../src/wildlife/calls.ts')
const { sfxLog } = await import('../src/audio/sfx.ts')
;(globalThis as unknown as { localStorage: unknown }).localStorage ??= { getItem: () => null }
const caller = fresh(); caller.event = 'alert'
playCalls([caller, { ...caller, id: 999 }], caller.x + 20, caller.z, 0, -1, 100, 1 / 60, 7.5, 'fall', () => 1)
check(sfxLog.filter((n) => n === 'snort').length === 1, `an alerted deer snorts once (${sfxLog.join(' ')})`)

// Activity curves.
const sp = (id: string) => SPECIES.find((s) => s.id === id)!
check(activity(sp('deer'), 7.4, 'fall') > 0.9 && activity(sp('deer'), 12, 'fall') < 0.3, 'deer are out at dawn, bedded at noon')
check(activity(sp('frog'), 22, 'winter') === 0, 'no frogs in winter')

// ---- Models ----
const manifestPath = 'public/models/wildlife/manifest.json'
if (existsSync(manifestPath)) {
  const man = JSON.parse(readFileSync(manifestPath, 'utf8')) as { models: Record<string, { file: string; clips: string[]; length: number }> }
  const { NodeIO } = await import('@gltf-transform/core')
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions')
  const { MeshoptDecoder } = await import('meshoptimizer')
  await MeshoptDecoder.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  for (const [id, m] of Object.entries(man.models)) {
    const path = `public/models/wildlife/${m.file}`
    const ok = existsSync(path)
    const doc = ok ? await io.read(path) : null
    const clips = doc?.getRoot().listAnimations().map((x) => x.getName()) ?? []
    check(ok && m.clips.every((c) => clips.includes(c)) && m.length > 0, `model ${id}: ${m.file}, ${clips.length} clips`)
  }
  const avail = new Set(Object.keys(man.models))
  const real = mk(7, [], avail)
  check(real.species.length > 0, `with the built models: ${real.species.map((s) => s.id).join(', ')}`)
} else check(false, `${manifestPath} missing: run npm run models:wildlife`)

console.log(failed ? `\n${failed} check(s) failed` : '\nall wildlife checks passed')
process.exitCode = failed ? 1 : 0
