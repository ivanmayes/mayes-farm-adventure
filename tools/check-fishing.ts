/**
 * Headless check of the fishing game (src/games/fishing/): catch odds by depth
 * and hour, the line fight in each mode, the line state machine on the real
 * house pond, the rod rack, the mode sign and the derby.
 *   npm run check:fishing
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { decodeHeights } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { performance: unknown }).performance ??= { now: () => Date.now() }

const { SPECIES, MODES, rollCatch, speciesById, timeBucket } = await import('../src/games/fishing/species.ts')
const { newFight, stepFight } = await import('../src/games/fishing/fight.ts')

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
/** Seeded RNG so runs repeat exactly. */
const rng = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

// ---- Odds ----
const tally = (depth: number, hour: number, n = 3000) => {
  const r = rng(7), out: Record<string, number> = {}
  for (let i = 0; i < n; i++) { const s = rollCatch(depth, hour, r); out[s.id] = (out[s.id] ?? 0) + 1 }
  return out
}
check(timeBucket(7) === 'dawn' && timeBucket(12) === 'day' && timeBucket(17.5) === 'dusk' && timeBucket(23) === 'night', 'hour buckets: 7 dawn, 12 day, 17.5 dusk, 23 night')
const shallowNoon = tally(0.5, 12)
const top = Object.entries(shallowNoon).sort((a, b) => b[1] - a[1])[0][0]
check(top === 'bluegill', `shallow water at noon: bluegill most likely (${JSON.stringify(shallowNoon)})`)
check((shallowNoon.catfish ?? 0) < 3000 * 0.05, 'shallow at noon: catfish rare')
const deepNight = tally(3, 23)
const topN = Object.entries(deepNight).sort((a, b) => b[1] - a[1])[0][0]
check(topN === 'catfish', `deep water at night: catfish most likely (${JSON.stringify(deepNight)})`)
const w = (deepNight.whiskers ?? 0) / 3000
check(w > 0.01 && w < 0.08, `deep at night: Old Whiskers about 1 in 30 (${(w * 100).toFixed(1)}%)`)
check(!tally(3, 12).whiskers && !tally(3, 7).whiskers, 'Old Whiskers never bites by day or at dawn')
check(!tally(1.2, 23).whiskers, '...nor in shallow water')
const dawnBass = tally(1.4, 7), noonBass = tally(1.4, 12)
check((dawnBass.bass ?? 0) > (noonBass.bass ?? 0) * 2, 'bass bite far more at dawn than at noon')
check(SPECIES.every((s) => s.len[0] < s.len[1]), 'every species has a length range')

// ---- Fight ----
/** Reel while tension is under `limit` (a sensible player), or always (limit 9). */
const fightOut = (id: string, mode: keyof typeof MODES, limit: number, secs = 90, seed = 3) => {
  const r = rng(seed)
  const sp = speciesById(id)
  const f = newFight(sp, (sp.len[0] + sp.len[1]) / 2, mode, 15, r)
  let t = 0, reeling = true
  while (t < secs && !f.landed && !f.snapped) {
    reeling = reeling ? f.tension < limit : f.tension < limit - 0.25
    stepFight(f, 1 / 60, reeling, r)
    t += 1 / 60
  }
  return { landed: f.landed, snapped: f.snapped, t }
}
for (const s of SPECIES) {
  const h = fightOut(s.id, 'helper', 9)
  check(h.landed && !h.snapped, `Helper, reel held the whole time: ${s.name} landed in ${h.t.toFixed(1)} s, never snaps`)
}
for (const id of ['bluegill', 'bass', 'catfish']) {
  const n = fightOut(id, 'normal', 0.85, 60)
  check(n.landed, `Normal, easing off at 0.85: ${id} landed in ${n.t.toFixed(1)} s`)
}
const greedy = fightOut('catfish', 'normal', 9)
check(greedy.snapped, `Normal, reel held on a catfish: the line snaps (${greedy.t.toFixed(1)} s)`)
const pro = fightOut('catfish', 'pro', 9)
check(pro.snapped && pro.t <= greedy.t, `Pro snaps sooner (${pro.t.toFixed(1)} s vs ${greedy.t.toFixed(1)} s)`)
const boot = fightOut('boot', 'pro', 9)
check(boot.landed, 'an old boot comes in even reeling flat out on Pro')
{
  // Runs: a bass takes line even while you reel; a boot never runs.
  const r = rng(4)
  const bass = newFight(speciesById('bass'), 16, 'normal', 15, r)
  let gained = 0, last = bass.distance, t = 0
  while (t < 8 && !bass.runs) { stepFight(bass, 1 / 60, false, r); t += 1 / 60 }
  last = bass.distance
  for (let i = 0; i < 30; i++) stepFight(bass, 1 / 60, true, r)
  gained = bass.distance - last
  check(bass.runs === 1 && gained > 0, `a bass makes a run within ${t.toFixed(1)} s and takes ${gained.toFixed(2)} m of line while you reel`)
  const b = newFight(speciesById('boot'), 10, 'pro', 15, r)
  for (let i = 0; i < 600; i++) stepFight(b, 1 / 60, false, r)
  check(b.runs === 0, 'an old boot never makes a run')
}
{
  // Shadows: cruise inside the pond; the taker is under the bobber when it bites.
  const { newShadows, stepShadows, APPROACH_TIME } = await import('../src/games/fishing/shadows.ts')
  const pond = { center: [-291, -627] as [number, number], radius: [17, 14] as [number, number] }
  const r = rng(9)
  const sh = newShadows(pond, 4, r)
  const bobber = { x: -296, z: -627 }
  let inside = true
  for (let i = 0; i < 600; i++) {
    stepShadows(sh, 1 / 60, { bobber, untilBite: Infinity, hooked: false, rng: r })
    for (const f of sh.fish) if (Math.hypot((f.x - pond.center[0]) / pond.radius[0], (f.z - pond.center[1]) / pond.radius[1]) > 1) inside = false
  }
  check(inside && sh.taker === -1, 'fish shadows cruise and stay in the pond')
  let until = APPROACH_TIME + 0.5
  while (until > 0) { stepShadows(sh, 1 / 60, { bobber, untilBite: until, hooked: false, rng: r }); until -= 1 / 60 }
  const tk = sh.fish[sh.taker]
  const d = tk ? Math.hypot(tk.x - bobber.x, tk.z - bobber.z) : 99
  check(sh.taker >= 0 && d < 0.6, `a shadow swims up and is under the bobber at the bite (${d.toFixed(2)} m)`)
}

// ---- Session on the real pond (U2) ----
await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)

await import('./check-fishing-session.ts').then((m) => m.checkSession({ R, world, hm, check, rng, THREE }))

console.log(failed ? `\n${failed} check(s) failed` : '\nall fishing checks passed')
process.exit(failed ? 1 : 0)
