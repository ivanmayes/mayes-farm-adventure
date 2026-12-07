/**
 * Headless check of the Hay Bale Range (src/games/range/) on the real farm data:
 * the scoring rules (bullseye rings, streaks, ribbons, falling cans), then the
 * game itself driven like the browser does: start, shots at cans and the
 * ground, round 2, the end and quitting.
 *   npm run check:range
 */
import { ringPoints, Streak, HOT, ribbonFor, nextRibbon, PYRAMID, fallsWith, HELPERS, RIBBONS } from '../src/games/range/rules.ts'

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }

// ---- Rules ----
check(ringPoints(0.1) === 50, 'bullseye centre (0.10 m) scores 50')
check(ringPoints(0.2) === 30, 'middle ring (0.20 m) scores 30')
check(ringPoints(0.5) === 10, 'outer board (0.50 m) scores 10')
check(ringPoints(0.68) === 10, 'a near miss just off a 0.55 m board still scores 10 (the helper pad let it hit)')

const s = new Streak()
const mults: number[] = []
for (let i = 0; i < 6; i++) { s.hit(); mults.push(s.multiplier) }
check(mults.join(',') === '1,1,1,1,2,2', `streak doubles from the 5th hit (${mults})`)
s.miss()
check(s.multiplier === 2, 'a miss during a Hot shot does not break it')
s.tick(HOT.time + 0.1)
check(s.count === 0 && s.multiplier === 1 && s.fill === 0, `the Hot shot runs out after ${HOT.time} s and the meter starts again`)
s.hit(); s.hit(); s.miss()
check(s.count === 0, 'a miss resets the streak')

check(ribbonFor(299) === null, '299 points: no ribbon yet')
check(ribbonFor(300)?.name === 'White ribbon', '300 points: white ribbon')
check(ribbonFor(1600)?.name === 'Blue ribbon', '1600 points: blue ribbon')
check(ribbonFor(2600)?.name === 'Grand Champion', '2600 points: Grand Champion')
const nr = nextRibbon(900)
check(nr?.name === 'Blue ribbon' && nr.need === 600, `900 points: blue is next, 600 to go (${JSON.stringify(nr)})`)
check(nextRibbon(RIBBONS[RIBBONS.length - 1].at) === null, 'nothing after Grand Champion')

const allUp = () => PYRAMID.map(() => true)
const mid = fallsWith(1, allUp())
check(mid.sort().join(',') === '3,4,5', `knocking the bottom middle can drops both middle cans and the top (${mid})`)
const corner = fallsWith(0, allUp())
check(corner.sort().join(',') === '3,5', `knocking a bottom corner drops the can on it and the top (${corner})`)
const top = fallsWith(5, allUp())
check(top.length === 0, 'knocking the top can drops nothing else')

check(HELPERS.little.wind === 0 && HELPERS.little.pad > HELPERS.big.pad && HELPERS.grown.pad === 0, 'helper levels: Little has no wind and the biggest pad, Grown-up no pad')
check(HELPERS.little.nearest && HELPERS.little.rangefinder && HELPERS.big.rangefinder && !HELPERS.big.nearest && !HELPERS.grown.rangefinder, 'helper levels: Little lights the right distance line, Big kid reads the distance, Grown-up judges it')

// ---- The game on the real farm (with the yard trees from trees.bin, like the browser) ----
const R = (await import('@dimforge/rapier3d-compat')).default
const THREE = await import('three')
const { readFileSync } = await import('node:fs')
const { decodeHeights } = await import('../src/terrain/heightmap.ts')
const { prepareWater } = await import('../src/world/water.ts')
const { stretchBluffs } = await import('../src/world/bluffStretch.ts')
const { levelBuildingPads } = await import('../src/world/pads.ts')
const { buildStaticColliders } = await import('../src/physics/colliders.ts')
const { treeSpots } = await import('../src/scene/Trees.tsx')
const { bluffRocks } = await import('../src/scene/Bluffs.tsx')

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { performance: unknown }).performance ??= { now: () => Date.now() }

const { startActivity, tickActivities, activityState, quitActivity, useActivityHud } = await import('../src/games/activities.ts')
const { juiceState } = await import('../src/games/fx.ts')
const { playerRequests } = await import('../src/games/playerApi.ts')
const { initProjectiles, tickProjectiles, launch, liveProjectiles } = await import('../src/games/projectiles.ts')
const { tickTargets, getTarget, listTargets } = await import('../src/games/targets.ts')
const { aimState, updateAim } = await import('../src/games/aim.ts')
const { nearestInteractable } = await import('../src/games/interact.ts')
const { registerCatalog } = await import('../src/games/catalog.ts')
const { RANGE_ID, rangeState, switchRangeTool, critterId, CLAY_ID } = await import('../src/games/range/range.ts')
const { setHelperLevel } = await import('../src/games/range/helper.ts')
const { rangeSpots } = await import('../src/games/range/spots.ts')
const { RANGE, ROUND_SECONDS, CRITTER, CLAY } = await import('../src/games/range/rules.ts')

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const hb = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(hb.buffer, hb.byteOffset, hb.length / 2)), treeCover: Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255) }
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
const statics = buildStaticColliders(R, world, hm)
world.step()
initProjectiles(R, world, hm)
check(statics.counts.range === 7 + 2 + 1 + 5, `range colliders: 7 backstop bales, 2 board bales, the plank, 5 critter stumps (${statics.counts.range})`)

const spots = rangeSpots(hm)
const hand = new THREE.Vector3(RANGE.x + 0.25, spots.start.y + 1.55, RANGE.z)

// Nothing else stands in the lane: a ray from the hand to each target reaches it.
const sights = [...spots.cans.slice(0, 3).map((c) => ({ x: c.x, y: c.y + 0.12, z: c.z, what: 'can' })), ...spots.boards.map((b) => ({ ...b, what: `board ${b.id}` })),
  ...spots.balloonPosts.map((p) => ({ x: p.x, y: p.y + 1.85, z: p.z, what: 'balloon' }))]
for (const t of sights) {
  const d = new THREE.Vector3(t.x, t.y, t.z).sub(hand)
  const len = d.length()
  const hit = world.castRay(new R.Ray(hand, d.normalize()), len - 0.3, true)
  check(!hit, `clear line of sight from the firing line to the ${t.what} (${len.toFixed(1)} m)`)
}

const offCatalog = registerCatalog(hm)
check(nearestInteractable(RANGE.x, RANGE.z)?.label.startsWith('start Hay Bale Range') === true, 'the firing line shows "start Hay Bale Range"')
check(nearestInteractable(spots.sign.x, spots.sign.z)?.label.startsWith('helper: Big kid') === true, 'the sign shows the helper level (Big kid by default)')

const tick = (secs: number) => { const dt = 1 / 60; for (let i = 0; i < Math.round(secs / dt); i++) { tickActivities(dt, { x: RANGE.x, z: RANGE.z }); tickProjectiles(dt); tickTargets(dt) } }

/** Fire the held tool so it lands on (x, y, z): the low ballistic solution for its speed and gravity. */
function shootAt(x: number, y: number, z: number, from = hand) {
  const tool = aimState.tool!
  const hand = from
  const v = tool.speed, g = tool.gravity ?? 9.81
  const dx = x - hand.x, dz = z - hand.z, h = y - hand.y
  const d = Math.hypot(dx, dz)
  const disc = v ** 4 - g * (g * d * d + 2 * h * v * v)
  const theta = Math.atan((v * v - Math.sqrt(disc)) / (g * d))
  const dir = new THREE.Vector3((dx / d) * Math.cos(theta), Math.sin(theta), (dz / d) * Math.cos(theta))
  tool.fire({ origin: hand.clone(), dir, power: 1, speed: v, velocity: dir.clone().multiplyScalar(v) })
}

setHelperLevel('big')
startActivity(RANGE_ID)
check(aimState.tool === null, 'no tool during the countdown, so nothing can be knocked down before "Go!"')
switchRangeTool()
check(rangeState()!.tool === 'slingshot', 'Q during the countdown does nothing')
check(listTargets().filter((t) => t.id.startsWith('range:') && t.up).length === 6 + 2 + 4, 'six cans, two bullseyes and four balloons stand up; the tin waits for round 2')
tick(3.1)
check(activityState().running?.phase === 'running', 'running after the countdown')
check(aimState.tool?.id === 'slingshot' && (aimState.tool.chargeTime ?? 0) > 0 && !aimState.tool.arc && aimState.tool.scope?.rangefinder === true && aimState.tool.scope.nearest === false, 'at "Go!" you get a charging slingshot with a scope and rangefinder, no arc (Big kid)')
check(playerRequests.planted === true, 'at "Go!" you stand at the line (no walking off)')

// The bottom middle can takes the three above it with it.
const c1 = spots.cans[1]
shootAt(c1.x, c1.y + 0.1, c1.z)
tick(1.5)
const st1 = rangeState()!
check(st1.cansUp === 2 && st1.hits === 1, `one shot at the bottom middle can drops four cans (${st1.cansUp} left, ${st1.hits} hit)`)
const score1 = activityState().running!.score
check(score1 >= 40 && score1 <= 60, `four cans score 40, more with the gold can (${score1})`)

// A shot into the grass breaks the streak.
shootAt(RANGE.x + 3, spots.start.y, RANGE.z - 6)
tick(1.5)
check(rangeState()!.streak === 0 && rangeState()!.misses === 1, 'a shot into the grass is a miss and resets the streak')

// Bullseye: dead centre of the left board scores 50 and leaves a mark; the board stays up.
const bl = spots.boards[0]
const before = activityState().running!.score
shootAt(bl.x, bl.y, bl.z)
tick(1.5)
const gained = activityState().running!.score - before
check(gained === 50 && rangeState()!.marks.L === 1 && getTarget('range:board:L')!.up, `dead centre on the left board: +${gained}, one mark, still standing`)
// Straight back at it: the board rests for 3 s after paying out, so spamming it scores nothing.
const restBefore = { score: activityState().running!.score, streak: rangeState()!.streak, hits: rangeState()!.hits }
shootAt(bl.x, bl.y, bl.z)
tick(1)
check(activityState().running!.score === restBefore.score && rangeState()!.streak === restBefore.streak && rangeState()!.hits === restBefore.hits && rangeState()!.marks.L === 2,
  'a second shot into a resting board sticks but scores nothing and leaves the streak alone')
check(rangeState()!.resting.includes('range:board:L'), 'the left board is resting')
tick(2.2)
check(rangeState()!.resting.length === 0, '...and ready again 3 s after it scored')

// Clearing the last two cans: +50 Pyramid, and a fresh pyramid 1.5 s later.
const beforePyramid = activityState().running!.score
for (const i of [0, 2]) { const c = spots.cans[i]; shootAt(c.x, c.y + 0.1, c.z); tick(1.2) }
const pyramidGain = activityState().running!.score - beforePyramid
check(rangeState()!.cansUp === 0 && pyramidGain >= 70, `the last two cans and the Pyramid bonus: +${pyramidGain}`)
tick(1.6)
check(rangeState()!.cansUp === 6 && listTargets().filter((t) => t.id.startsWith('range:can:') && t.up).length === 6, 'a fresh pyramid stands up')

// Streak: bullseye and two cans make 3; the 4th hit scores 20, the 5th doubles to 40.
check(rangeState()!.streak === 3, `three hits in a row (${rangeState()!.streak})`)
const gains: number[] = []
for (const i of [1, 2]) {
  const b = getTarget(`range:balloon:${i}`)!
  const s0 = activityState().running!.score
  shootAt(b.x, b.y, b.z); tick(1)
  gains.push(activityState().running!.score - s0)
}
check(gains[0] === 20 && gains[1] === 40, `4th hit +${gains[0]}, 5th hit doubled +${gains[1]}`)
check(rangeState()!.hot > 0 && useActivityHud.getState().meter?.hot === true, `the 5th hit starts a Hot shot (${rangeState()!.hot} s, meter ${JSON.stringify(useActivityHud.getState().meter)})`)
check(juiceState.count.praise > 0 && juiceState.count.fov > 0, 'Hot shot: praise and a FOV punch')
tick(HOT.time + 0.2)
check(rangeState()!.hot === 0 && rangeState()!.streak === 0 && useActivityHud.getState().meter?.hot === false, 'the Hot shot runs out')
{
  const b = getTarget('range:balloon:3')!
  if (b.up) { shootAt(b.x, b.y, b.z); tick(1) }
}

// A pellet that sinks in water is a miss too (the range has no pond, but stray shots can find one).
shootAt(RANGE.x, spots.start.y + 2, RANGE.z - 20)
const wet = liveProjectiles().at(-1)!
wet.onEvent?.({ type: 'water', point: wet.pos.clone(), speed: 20, skipped: false, skips: 0 }, wet)
check(rangeState()!.streak === 0, `a splash ends the streak (${rangeState()!.streak})`)
tick(2)

// Into the backstop: the bales stop it (a solid hit, a miss).
const back = spots.backstop[3]
let stopped = false
launch({ kind: 'pellet', pos: new THREE.Vector3(back.x, back.y + 0.9, back.z + 3), vel: new THREE.Vector3(0, 0, -30), gravity: 0, onEvent: (e) => { if (e.type === 'solid') stopped = true } })
tick(0.5)
check(stopped, 'the bale backstop stops a shot')

// The blaster.
switchRangeTool()
check(aimState.tool?.id === 'blaster' && rangeState()!.tool === 'blaster' && aimState.tool.arc === false, 'Q switches to the foam blaster (no aim line on Big kid)')
const b0 = getTarget('range:balloon:0')!
shootAt(b0.x, b0.y, b0.z)
tick(0.8)
check(!getTarget('range:balloon:0')!.up, 'a dart pops a balloon')
tick(3)
check(getTarget('range:balloon:0')!.up, '...and a new one is up 2.5 s later')
// The blaster holds 6 darts, then reloads by itself.
const down = new THREE.Vector3(-0.3, -0.4, -1).normalize()
for (let i = 0; i < 8; i++) { updateAim(0.35, { aim: true, fireHeld: false, firePressed: true }, hand, down); tick(0.35) }
check(aimState.tool!.ammo === 0 && rangeState()!.darts === 0, `six darts and it's empty (${aimState.tool!.ammo})`)
tick(1.6)
check(aimState.tool!.ammo === 6 && rangeState()!.darts === 6, `reloaded after 1.5 s (${aimState.tool!.ammo})`)

// Juice: the bullseye rang (gold shock ring), boards chipped, cans and balloons sparkled; the round has a mission chip.
check(juiceState.count.ring > 0 && juiceState.count.clod > 0 && juiceState.count.spark > 0 && juiceState.count.popup > 0,
  `hits throw debris, rings and pop-up points (${JSON.stringify(juiceState.count)})`)
check(!!useActivityHud.getState().mission && !!rangeState()!.mission, `round 1 has a mission: ${rangeState()!.mission}`)

// Critters: one at a time flips up somewhere downrange, drops when you're too slow, scores when hit.
{
  let up = -1
  for (let i = 0; i < 600 && up < 0; i++) { tick(1 / 60); up = rangeState()!.critter }
  const ups = CRITTER.spots.map((_, i) => getTarget(critterId(i))!.up)
  check(up >= 0 && ups.filter(Boolean).length === 1, `a critter flips up (#${up}), one at a time`)
  tick(CRITTER.up + 0.1)
  check(!getTarget(critterId(up))!.up, '...and drops again if nobody hits it')
  let next = -1
  for (let i = 0; i < 600 && next < 0; i++) { tick(1 / 60); next = rangeState()!.critter }
  const c = getTarget(critterId(next))!
  const before = activityState().running!.score
  // From 2 m in front of the critter, so nothing else in the lane is in the way.
  shootAt(c.x, c.y + CRITTER.height * 0.45, c.z, new THREE.Vector3(c.x, c.y + 0.6, c.z + 2))
  tick(1)
  const got = activityState().running!.score - before
  check(!c.up && got >= 25, `hitting a critter scores ${got}`)
}

// Round 2.
tick(ROUND_SECONDS - activityState().running!.elapsed + 0.5)
const r2 = rangeState()!
check(r2.round === 2 && r2.tinUp && Math.abs(r2.wind) === 0.6, `after a minute: round 2, the tin is up, wind ${r2.wind} on Big kid`)
const tinX0 = getTarget('range:tin')!.x
tick(1)
check(Math.abs(getTarget('range:tin')!.x - tinX0) > 0.3, 'the tin slides along the clothesline')

// The clay finale: the last seconds of round 2, clays across the lane.
tick(2 * ROUND_SECONDS - CLAY.finale - activityState().running!.elapsed + 0.2)
check(rangeState()!.finale === true, 'the clay finale starts near the end of round 2')
let flying = false
for (let i = 0; i < 300 && !flying; i++) { tick(1 / 60); flying = rangeState()!.clay }
const clay = getTarget(CLAY_ID)!
const cx0 = clay.x
tick(0.3)
check(flying && clay.up && clay.x > cx0 + 0.5, `a clay flies across the lane (${cx0.toFixed(1)} -> ${clay.x.toFixed(1)})`)
{
  const before = activityState().running!.score
  const near = new THREE.Vector3(clay.x + 0.1, clay.y, clay.z + 0.6) // close, so the clay barely moves before the dart gets there
  const tl = aimState.tool!
  tl.fire({ origin: near, dir: new THREE.Vector3(0, 0, -1), power: 1, speed: 40, velocity: new THREE.Vector3(0, 0, -40) })
  tick(0.2)
  check(!clay.up && activityState().running!.score - before >= 40, `hitting a clay scores (${activityState().running!.score - before}, up ${clay.up}, tool ${tl.id}, y ${clay.y.toFixed(2)})`)
}

// The end.
tick(2 * ROUND_SECONDS - activityState().running!.elapsed + 1)
const res = useActivityHud.getState().result
check(activityState().running === null && res?.completed === true, `the run ends at two minutes (${res?.value} points)`)
check(typeof res?.note === 'string' && res.note.length > 0, `the results card names a ribbon or what's next (${res?.note})`)
check(aimState.tool === null && listTargets().every((t) => !t.id.startsWith('range:')), 'the tool and every range target are gone')

// Little: no wind, the whole arc; quitting cleans up too.
setHelperLevel('little')
startActivity(RANGE_ID)
tick(3.1)
check(aimState.tool?.scope?.nearest === true && getTarget('range:can:0')!.hitPad === 0.35, 'Little: the scope lights the distance line and a 0.35 m near-miss pad')
tick(ROUND_SECONDS + 0.5)
check(rangeState()!.wind === 0, 'Little: no wind in round 2')
quitActivity()
check(activityState().running === null && aimState.tool === null && listTargets().every((t) => !t.id.startsWith('range:')), 'quitting takes the tool and the targets away')
check(playerRequests.planted === false, '...and lets you walk again')
offCatalog()

if (failed) { console.log(`\n${failed} failed`); process.exitCode = 1 } else console.log('\nall passed')
