/**
 * Headless check of the rock games at the big pond (src/games/rocks) on the real
 * farm data: the skip model, where things stand, real throws across the pond,
 * the skip board in localStorage, and a round of each game.
 *   npm run check:rocks
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight } from '../src/terrain/heightmap.ts'
import { prepareWater, waterLevelAt } from '../src/world/water.ts'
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

const { skipModel, spinFromRelease, MAX_SPIN } = await import('../src/games/skip.ts')
const { startActivity, tickActivities, activityState, bestFor, useActivityHud } = await import('../src/games/activities.ts')
const { initProjectiles, tickProjectiles } = await import('../src/games/projectiles.ts')
const { getTarget } = await import('../src/games/targets.ts')
const { heldTool, aimState } = await import('../src/games/aim.ts')
const { juiceState } = await import('../src/games/fx.ts')
const { plunkHint } = await import('../src/games/rocks/rockJuice.ts')
const { nearestInteractable } = await import('../src/games/interact.ts')
const { registerRockGames } = await import('../src/games/rocks/index.ts')
const { throwRock, rockHand, rocksInHand, giveRocks, tickRocks, previewHops, dropRocks } = await import('../src/games/rocks/rocks.ts')
const { rockPondLayout } = await import('../src/games/rocks/layout.ts')
const { setRockAssist } = await import('../src/games/rocks/assist.ts')
const { recordBest, boardRows, bestOf, BOARD_KEY, clearBoard } = await import('../src/games/rocks/board.ts')
const { medalFor, FAR_BONUS } = await import('../src/games/rocks/skipIt.ts')
const { splashPoints } = await import('../src/games/rocks/splash.ts')
const { PLACES } = await import('../src/world/places.ts')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
world.step()
initProjectiles(R, world, hm)

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const run = (secs: number) => { const dt = 1 / 60; for (let i = 0; i < secs / dt; i++) { tickActivities(dt); tickProjectiles(dt) } }

// ---- Skip model on flat water (no terrain) ----
function skipsOnFlat(v: number, tilt: number, spin: number, shape: number, window = 32, h = 1.2, elev = 2) {
  const s = { tilt, spin, window, shape }
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const e = (elev * Math.PI) / 180
  let x = 0, y = h, vx = v * Math.cos(e), vy = v * Math.sin(e), n = 0
  for (let i = 0; i < 60000; i++) {
    const dt = 1 / 240
    vy -= 9.81 * dt; x += vx * dt; y += vy * dt
    if (y <= 0) { const r = skipModel(vx, vy, s, rand); if (!r.skip) break; n++; vy = r.vy; vx *= r.keep; y = 0 }
  }
  return { n, x }
}
const good = skipsOnFlat(12, 20, MAX_SPIN, 1)
check(good.n >= 8, `a flat 20° stone at 12 m/s with a perfect flick skips 8+ times (${good.n} skips, ${good.x.toFixed(1)} m)`)
const round = skipsOnFlat(12, 20, MAX_SPIN, 0.55)
check(round.n <= good.n / 2, `a round chunk skips far less (${round.n})`)
check(skipsOnFlat(12, 20, MAX_SPIN, 0).n === 0, 'a big rock never skips')
check(skipsOnFlat(12, 20, MAX_SPIN, 1, 32, 1.2, -35).n === 0, 'a steep throw sinks on the first touch')
check(skipsOnFlat(12, 20, 3, 1).n < good.n, `a late, low-spin flick skips less (${skipsOnFlat(12, 20, 3, 1).n})`)
check(skipsOnFlat(12, 45, MAX_SPIN, 1).n < good.n / 2, `tilted way past 20° it digs in (${skipsOnFlat(12, 45, MAX_SPIN, 1).n})`)
check(spinFromRelease(0.1, 1) === MAX_SPIN && spinFromRelease(0.8, 1) < 6 && spinFromRelease(0, 0.5) < MAX_SPIN, 'release timing sets the spin: on time full, late less, early medium')

// ---- Layout at the big pond ----
const l = rockPondLayout(hm)
const dry = (p: { x: number; z: number }) => sampleHeight(hm, p.x, p.z) > l.level + 0.2 && !(waterLevelAt(p.x, p.z) > sampleHeight(hm, p.x, p.z))
check(Object.values(l.starts).every(dry), `the three start rings are on dry bank above the water (${Object.values(l.starts).map((s) => (s.y - l.level).toFixed(1)).join(', ')} m up)`)
check([l.piles.flat, l.piles.big, l.board, l.sign].every(dry), `piles, help sign and board are on dry ground (${[l.piles.flat, l.piles.big, l.board, l.sign].map((s) => (s.y - l.level).toFixed(1)).join(', ')} m up)`)
check(l.rings.every((g) => waterLevelAt(g.x, g.z) > sampleHeight(hm, g.x, g.z)) && waterLevelAt(l.buoy.x, l.buoy.z) > sampleHeight(hm, l.buoy.x, l.buoy.z), 'rings and buoy float on the pond')
check(l.cans.length === 9 && l.cans.every((c) => c.y > l.level), 'nine cans, all above the water')
const place = PLACES.find((p) => p.id === 'rocks')!
check(place.game?.status === 'ready' && Math.hypot(place.at[0] - l.starts.cans.x, place.at[1] - l.starts.cans.z) < 3, "the 'rocks' place is ready and sits at the start rings")

// ---- Registered games and piles ----
const off = registerRockGames(hm)
check(nearestInteractable(l.piles.flat.x, l.piles.flat.z)?.label === 'pick up flat stones', 'the flat stone pile offers stones')
nearestInteractable(l.piles.flat.x, l.piles.flat.z)!.item.use()
check(heldTool()?.id === 'rocks-flat' && rocksInHand() === 5, 'picking up gives 5 flat stones')
nearestInteractable(l.piles.flat.x, l.piles.flat.z)!.item.use()
check(rocksInHand() === 10, 'picking up again adds 5 more')

// ---- Real throws across the pond (free play) ----
const from = new THREE.Vector3(l.starts.skip.x + 3, l.starts.skip.y + 1.55, l.starts.skip.z + 5)
const east = (v: number, elev: number) => new THREE.Vector3(Math.cos(elev * Math.PI / 180), Math.sin(elev * Math.PI / 180), 0).multiplyScalar(v)
rockHand.tilt = 20
throwRock('flat', from, east(16, -1), 1, 0.1)
run(8)
const t1 = rockHand.last!
check(t1 && t1.skips >= 8, `a good Normal throw from the bank skips 8+ times (${t1?.skips} skips${t1?.far ? ', reached the far end' : ''}, rings ${t1?.rings.join(',') || 'none'})`)
check(bestOf('throw') === t1.skips && mem.has(BOARD_KEY), `the board saved it for ${boardRows()[0]?.name} (${bestOf('throw')})`)
rockHand.tilt = 42
throwRock('flat', from, east(16, -1), 1, 0.1)
run(8)
check(rockHand.last!.skips < t1.skips, `tilted to 42° it skips less (${rockHand.last!.skips})`)
rockHand.tilt = 20
setRockAssist('pro')
throwRock('flat', from, east(16, -14), 1, 0.1)
run(8)
check(rockHand.last!.skips === 0, 'on Pro a downward throw from the bank plunks')
setRockAssist('easy')
throwRock('flat', from, east(16, -14), 1, 0.9)
run(8)
check(rockHand.last!.skips > 0, `on Easy the same throw, even late, still skips (${rockHand.last!.skips})`)
setRockAssist('normal')

// ---- Board in localStorage ----
check(recordBest('throw', 3, 'Cora') && !recordBest('throw', 2, 'Cora') && bestOf('throw', 'Cora') === 3, 'only a better value replaces a best')
recordBest('skipIt', 40, 'Roland')
check(boardRows().length === 3 && bestOf('skipIt', 'Roland') === 40 && bestOf('skipIt', 'Cora') === null, 'players are kept apart')
const saved = mem.get(BOARD_KEY)!
check(JSON.parse(saved).levels.normal.Cora.best.throw === 3, 'it is plain JSON in localStorage (survives a reload)')
// One board per rock help level.
setRockAssist('pro')
check(boardRows().length === 0 && bestOf('throw', 'Cora') === null, 'the Pro board starts empty: Normal throws stay on Normal')
check(recordBest('throw', 2, 'Cora') && bestOf('throw', 'Cora') === 2 && bestOf('throw', 'Cora', 'normal') === 3, 'a Pro throw goes on the Pro board only')
check(boardRows('normal').length === 3, 'another level\'s board can still be read')
setRockAssist('normal')
// A board saved before the split goes on the level the pond is on.
const before = mem.get(BOARD_KEY)!
mem.set(BOARD_KEY, JSON.stringify({ v: 1, rows: { Haw: { name: 'Haw', best: { throw: 9 }, at: {} } } }))
check(bestOf('throw', 'Haw') === 9 && bestOf('throw', 'Haw', 'pro') === null, 'an old single board shows on the current level')
mem.set(BOARD_KEY, before)
mem.set(BOARD_KEY, '{not json')
check(boardRows().length === 0 && recordBest('throw', 1, 'Cora'), 'a corrupt board is ignored and started fresh')
clearBoard()

// ---- Skip it ----
startActivity('skip-it')
run(3.1)
check(heldTool()?.id === 'rocks-flat' && rocksInHand() === 5, 'Skip it hands you 5 flat stones')
check(useActivityHud.getState().mission?.text === 'Skip through a ring', `a mission chip shows (${useActivityHud.getState().mission?.text})`)
let total = 0
let anyRing = false
const fired0 = { ...juiceState.count }
for (let i = 0; i < 5; i++) {
  throwRock('flat', from, east(15 - i, -1), 1, 0.1)
  run(7)
  const r = rockHand.last!
  total += r.skips + 3 * r.rings.length + (r.far ? FAR_BONUS : 0)
  anyRing ||= r.rings.length > 0
}
if (anyRing) total += 5 // the ring mission's bonus
check(juiceState.count.ring > fired0.ring + 10 && juiceState.count.spark > fired0.spark + 20 && juiceState.count.popup >= fired0.popup + 5, `every skip answers with a ripple ring and droplets, every stone with its count (${juiceState.count.ring - fired0.ring} rings, ${juiceState.count.popup - fired0.popup} pop-ups)`)
const st = activityState()
check(st.running === null, 'Skip it ends after the fifth stone')
check(bestFor('skip-it') === total && bestOf('skipIt') === total, `score = skips + ring and far-end bonuses (${total}, medal ${medalFor(total) ?? 'none'})`)
check(heldTool() === null, 'the stones are put away when it ends')

// ---- Knock the cans ----
startActivity('knock-cans')
run(3.1)
const can = l.cans[0]
const near = new THREE.Vector3(can.x, can.y + 0.1, can.z + 2)
throwRock('flat', near, new THREE.Vector3(0, 0.5, -10))
run(1)
check(!getTarget('rocks:can:0')!.up && activityState().running?.score === 10, `a stone knocks a can off for 10 (${activityState().running?.score})`)
for (let i = 1; i < l.cans.length; i++) {
  // Posts stand in a row east-west, the log's cans north-south: come at each from the side with nothing in the way.
  const c = l.cans[i]
  const onLog = i >= 4
  throwRock('flat', new THREE.Vector3(c.x - (onLog ? 2 : 0), c.y + 0.1, c.z + (onLog ? 0 : 2)), new THREE.Vector3(onLog ? 10 : 0, 0.5, onLog ? 0 : -10))
  run(0.5)
}
check(activityState().running === null && (bestFor('knock-cans') ?? 0) > 90, `all nine down ends it early with a time bonus (${bestFor('knock-cans')})`)
check((bestFor('knock-cans') ?? 0) > 9 * 10 + 60 - 10, `three in a row lit Hot hand and doubled the rest (${bestFor('knock-cans')})`)

// ---- Big splash ----
check(splashPoints(1, 0) === 30 && splashPoints(0.5, 10) === 5 && splashPoints(1, 2) === 18, 'splash points: size up to 10, near the buoy up to 20')
startActivity('big-splash')
run(3.1)
check(heldTool()?.id === 'rocks-big', 'Big splash hands you big rocks')
for (let i = 0; i < 5; i++) {
  // Lob it onto the buoy: 10 m out from the bank.
  const o = new THREE.Vector3(l.buoy.x - 10, l.starts.splash.y + 1.55, l.buoy.z)
  throwRock('big', o, new THREE.Vector3(8.5, 4, 0), 1, 0)
  run(4)
}
check(activityState().running === null && (bestFor('big-splash') ?? 0) >= 50, `five big rocks by the buoy score well (${bestFor('big-splash')})`)

// ---- Tips and the skip preview ----
check(plunkHint({ steep: true, tiltOff: 0, spin: 12, power: 1 }).includes('flatter') && plunkHint({ steep: false, tiltOff: 25, spin: 12, power: 1 }).includes('20°') && plunkHint({ steep: false, tiltOff: 0, spin: 12, power: 0.3 }).includes('full'), 'a plunk says why: too steep, tilt, not held')
{
  setRockAssist('normal')
  giveRocks('flat')
  aimState.aiming = true
  aimState.origin.copy(from)
  aimState.dir.set(Math.cos(-0.1), Math.sin(-0.1), 0).normalize()
  aimState.charging = true
  aimState.charge = 1
  const hops: THREE.Vector3[] = []
  const n = previewHops(hops)
  check(n >= 3 && hops[1].x > hops[0].x, `aiming on Normal shows where the stone will skip (${n} dots)`)
  setRockAssist('pro')
  check(previewHops([]) === 0, 'on Pro there are no skip dots')
  setRockAssist('normal')
  aimState.aiming = aimState.charging = false
  aimState.charge = 0
  dropRocks()
}

// ---- Can help: Normal bends a near miss onto a can, Pro doesn't ----
{
  const { canHelp } = await import('../src/games/rocks/rocks.ts')
  const { registerTarget } = await import('../src/games/targets.ts')
  const c = l.cans[0]
  const offCan = registerTarget({ id: 'help-test', kind: 'can', x: c.x, y: c.y, z: c.z, radius: 0.14, height: 0.3, points: 0 })
  const o = new THREE.Vector3(c.x - 10, c.y + 1, c.z + 0.4) // aimed 0.4 m to the side
  const v = new THREE.Vector3(12, 3.1, 0) // drops onto the can's height as it passes it
  const bent = canHelp(o, v, 0.5, l.level)
  check(!!bent && Math.abs(bent.length() - v.length()) < 1e-6 && bent.z < 0, 'Normal: a throw 0.4 m off a can is sent at it, same speed')
  check(canHelp(o, v, 0, l.level) === null && canHelp(o.clone().setZ(c.z + 3), v, 0.5, l.level) === null, 'Pro, or a clear miss: the throw is left alone')
  offCan()
}

// ---- Countdown, stray stones, the clock, empty hands ----
startActivity('skip-it')
run(1)
check(rocksInHand() === 0, 'no stones in the countdown, so nothing is wasted before Go')
throwRock('flat', from, east(15, -1), 1, 0.1) // still in the air at Go: not one of the five
run(2.1)
check(rocksInHand() === 5, 'the five stones come at Go')
run(7)
check(useActivityHud.getState().status === 'Stones left: 5', `a stone thrown before Go doesn't use a slot (${useActivityHud.getState().status})`)
clearBoard()
throwRock('flat', from, east(15, -1), 1, 0.1)
run(125)
check(activityState().running === null && (bestOf('skipIt') ?? 0) > 0, `when the clock runs out the board still gets the score (${bestOf('skipIt')})`)
giveRocks('flat', 1)
heldTool()!.ammo = 0
tickRocks(0.1)
check(heldTool() === null && rockHand.kind === null, 'an empty hand is put away outside a game')

off()
check(nearestInteractable(l.piles.flat.x, l.piles.flat.z) === null, 'unregistering removes the piles')

console.log(failed ? `\n${failed} check(s) failed` : '\nall rock checks passed')
process.exit(failed ? 1 : 0)
