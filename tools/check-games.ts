/**
 * Headless check of the shared mini-game layer (src/games/) on the real farm data:
 * activity lifecycle and saved bests, stones skipping on a pond, a stone knocking
 * a can off, the aim charge, and a course of gates.
 *   npm run check:games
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
import { layout } from '../src/world/layout.ts'

// A browser-ish localStorage for the saved bests.
const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { performance: unknown }).performance ??= { now: () => Date.now() }

const { registerActivity, startActivity, tickActivities, addPoints, finishActivity, activityState, bestFor, cancelActivity, openBriefing, confirmBriefing, closeBriefing, useActivityHud, quitActivity, onQuit, quitSpot, cycleCardOption, stepCardLevel, setCardLevel, bestsByLevel, levelOf } = await import('../src/games/activities.ts')
const { nearestInteractable } = await import('../src/games/interact.ts')
const { initProjectiles, launch, tickProjectiles, liveProjectiles } = await import('../src/games/projectiles.ts')
const { registerTarget, getTarget } = await import('../src/games/targets.ts')
const { equipTool, updateAim, aimState, scopeMarks } = await import('../src/games/aim.ts')
const { CourseRun } = await import('../src/games/course.ts')
const { onGameEvent } = await import('../src/games/events.ts')
const { fxCount, liveFx } = await import('../src/games/fx.ts')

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
const run = (secs: number, f = (_dt: number) => {}) => { const dt = 1 / 60; for (let i = 0; i < secs / dt; i++) { f(dt); tickActivities(dt); tickProjectiles(dt) } }

// ---- Activities ----
let ended = 0
const off = registerActivity({ id: 'test-points', name: 'Test', blurb: '', start: { x: 0, z: 0 }, scoring: 'points', duration: 5, onEnd: () => ended++ })
check(nearestInteractable(0.5, 0.5)?.label.startsWith('start Test') === true, 'start spot shows "start Test" within its radius')
check(nearestInteractable(10, 0) === null, '...and nothing 10 m away')
startActivity('test-points')
check(activityState().running?.phase === 'countdown', 'starts with a countdown')
addPoints(10)
check(activityState().running?.score === 0, 'no points during the countdown')
run(3.1)
check(activityState().running?.phase === 'running', 'running after 3 s')
addPoints(10); addPoints(15)
run(5.1)
const st = activityState()
check(st.running === null && st.lastResult?.value === 25 && st.lastResult.completed && st.lastResult.newBest, `ends at the time limit with 25 points, a new best (${JSON.stringify(st.lastResult)})`)
check(bestFor('test-points') === 25 && ended === 1, 'best saved, onEnd called once')
startActivity('test-points'); run(3.1); addPoints(5); finishActivity()
check(activityState().lastResult?.newBest === false && bestFor('test-points') === 25, 'a worse score keeps the best')
off()

registerActivity({ id: 'test-time', name: 'Race', blurb: '', scoring: 'time', countdown: 0 })
startActivity('test-time'); run(2); finishActivity()
const t1 = activityState().lastResult!.value
check(Math.abs(t1 - 2) < 0.05 && bestFor('test-time') !== null, `time games record the time (${t1.toFixed(2)} s)`)
startActivity('test-time'); run(1); cancelActivity()
check(activityState().running === null && bestFor('test-time') === t1, 'cancelling saves nothing')

// Start card: E opens it, Cancel closes it with nothing started, Start starts.
openBriefing('test-time')
check(useActivityHud.getState().briefing === 'test-time' && activityState().running === null, 'E opens the start card, nothing runs yet')
closeBriefing()
check(useActivityHud.getState().briefing === null && activityState().running === null, 'cancel on the card starts nothing')
openBriefing('test-time'); confirmBriefing()
check(useActivityHud.getState().briefing === null && activityState().running?.id === 'test-time', 'start on the card starts the game')

// Quitting puts you just outside the start ring, facing it.
registerActivity({ id: 'test-ring', name: 'Ring', blurb: '', scoring: 'points', countdown: 0, start: { x: 10, z: 20, radius: 2 } })
let quitTo: { x: number; z: number; yawDeg: number } | null = null
onQuit((spec) => { quitTo = quitSpot(spec, { x: 10, z: 40 }) })
startActivity('test-ring'); run(1); quitActivity(); onQuit(null)
const q = quitTo as { x: number; z: number; yawDeg: number } | null
check(activityState().running === null && !!q && Math.abs(q.x - 10) < 1e-6 && Math.abs(q.z - 16.8) < 1e-6 && Math.abs(Math.abs(q.yawDeg) - 180) < 1e-6,
  `quit lands on the far side of the ring, 1.2 m outside it, looking back at it (${JSON.stringify(q)})`)

// ---- Bests per difficulty level ----
let lvl = 'normal'
const diff = { label: 'Who', levels: [{ id: 'little', name: 'Little' }, { id: 'normal', name: 'Normal' }, { id: 'pro', name: 'Pro' }], current: () => lvl, set: (id: string) => { lvl = id } }
mem.set('farm-adventure:best:test-levels', '7') // a best from before the split
const lvSpec = { id: 'test-levels', name: 'Levels', blurb: '', scoring: 'points' as const, duration: 5, countdown: 0, difficulty: diff }
registerActivity(lvSpec)
check(bestFor('test-levels', 'normal') === 7 && !mem.has('farm-adventure:best:test-levels'), 'an old best moves onto the level the game is on')
const playOn = (level: string, pts: number) => { lvl = level; startActivity('test-levels'); addPoints(pts); run(6) }
playOn('pro', 3)
check(activityState().lastResult?.newBest === true && activityState().lastResult?.level === 'pro' && bestFor('test-levels', 'pro') === 3, 'a Pro run is a new Pro best even below the Normal best')
playOn('little', 20)
check(bestFor('test-levels', 'little') === 20 && bestFor('test-levels', 'normal') === 7 && bestFor('test-levels', 'pro') === 3, 'each level keeps its own best')
check(bestFor('test-levels') === 20, 'bestFor without a level reads the level the game is on')
check(JSON.stringify(bestsByLevel(lvSpec).map((r) => [r.level, r.best, r.current])) === '[["little",20,true],["normal",7,false],["pro",3,false]]', 'the score board lists every level, easiest first, the current one lit')
lvl = 'little'; startActivity('test-levels'); addPoints(1); lvl = 'pro'; run(6)
check(bestFor('test-levels', 'pro') === 3 && activityState().lastResult?.level === 'little', 'a run is scored on the level it started on')
// The card: X cycles the level and wraps, the D-pad steps without wrapping.
lvl = 'normal'; openBriefing('test-levels')
cycleCardOption(); check(levelOf(lvSpec) === 'pro', 'X on the card: next level')
cycleCardOption(); check(levelOf(lvSpec) === 'little', 'X wraps back to the easiest')
stepCardLevel(-1); check(levelOf(lvSpec) === 'little', 'D-pad up at the easiest stays put')
stepCardLevel(1); stepCardLevel(1); stepCardLevel(1); check(levelOf(lvSpec) === 'pro', 'D-pad down steps to the hardest and stops')
setCardLevel('normal'); check(levelOf(lvSpec) === 'normal', 'clicking a board row picks that level')
closeBriefing()
check(nearestInteractable(1e4, 1e4) === null, 'no stray rings') // (the test game has no ring)

// ---- Family boards: names, places, records ----
{
  const { readBoard, fileScore, OLD_RECORD, BOARD_SIZE, SCORES_KEY, ordinal, lastPlayed } = await import('../src/games/scoreboard.ts')
  const { useWorld } = await import('../src/world/store.ts')
  const { CHARACTERS } = await import('../src/player/characters/index.ts')
  const { boardFor } = await import('../src/games/activities.ts')
  // An old nameless best becomes an "Old record" row, and a better run takes first place from it.
  check(readBoard('t', 'pro', 'points', 9)[0]?.name === OLD_RECORD && readBoard('t', 'pro', 'points').length === 0, 'an old best shows as one "Old record" row until a board exists')
  let f = fileScore('t', 'pro', 'points', 'Cora', 12, 1, 9)
  check(f.rank === 1 && f.record && f.rows.length === 2 && f.rows[1].name === OLD_RECORD, `beating the old best is a farm record (${JSON.stringify(f.rows.map((r) => r.name))})`)
  f = fileScore('t', 'pro', 'points', 'Roland', 10, 2)
  check(f.rank === 2 && !f.record && f.personalBest, 'a second player lands 2nd')
  f = fileScore('t', 'pro', 'points', 'Roland', 8, 3)
  check(f.rank === 2 && !f.personalBest && f.rows.filter((r) => r.name === 'Roland').length === 1 && f.rows[1].value === 10, 'a worse run keeps your best and one row per player')
  f = fileScore('t', 'pro', 'points', 'Roland', 15, 4)
  check(f.rank === 1 && f.record && f.previous === 10, 'Roland passes Cora: a new record')
  for (const [i, n] of ['A', 'B', 'C', 'D'].entries()) fileScore('t', 'pro', 'points', n, 1 + i, 10 + i)
  const rows = readBoard('t', 'pro', 'points')
  check(rows.length === BOARD_SIZE && !rows.some((r) => r.name === 'A'), `only the top ${BOARD_SIZE} stay (${rows.map((r) => r.name).join(', ')})`)
  check(fileScore('t', 'pro', 'points', 'Z', 0.5, 20).rank === null, 'a run below the top 5 is not on the board')
  f = fileScore('tt', null, 'time', 'Cora', 30, 1)
  f = fileScore('tt', null, 'time', 'Haw', 25, 2)
  check(f.rank === 1 && f.record && readBoard('tt', null, 'time')[1].name === 'Cora', 'time games: the lower time is first')
  mem.set(SCORES_KEY('tt', null), '{broken')
  check(readBoard('tt', null, 'time').length === 0, 'a corrupt board is ignored')
  check(['1st', '2nd', '3rd', '4th', '11th', '12th', '21st', '22nd'].join() === [1, 2, 3, 4, 11, 12, 21, 22].map(ordinal).join(), 'ordinals read right')
  // Through the activity layer: the run is filed under the character you play as.
  const who = CHARACTERS[0]
  useWorld.setState({ character: who.id })
  lvl = 'pro'; startActivity('test-levels'); addPoints(50); run(6)
  const res = useActivityHud.getState().result!
  check(res.player === who.name && res.rank === 1 && res.record && boardFor(lvSpec, 'pro')[0].name === who.name, `a finished run lands on the family board under ${who.name}`)
  check(lastPlayed()?.id === 'test-levels' && lastPlayed()?.level === 'pro', 'the Records room will open on the game and level just played')
  const { unlockedBy } = await import('../src/games/unlocks.ts')
  check(['scarf-red', 'cape-blue', 'scarf-blue', 'cape-red', 'scarf-gold'].every((id) => unlockedBy(who.name).includes(id)), `records unlock rewards (${unlockedBy(who.name).join(', ')})`)
  lvl = 'pro'; startActivity('test-levels'); addPoints(60); run(6)
  check(useActivityHud.getState().result!.unlocked.length === 0, 'an unlock is only announced once')
  // Every unlock is something the skins code can draw (src/player/characters/cosmetics.ts).
  const { COSMETIC_IDS } = await import('../src/player/characters/cosmetics.ts')
  const { UNLOCKS, FREE_UNLOCKS } = await import('../src/games/unlocks.ts')
  const unknown = [...FREE_UNLOCKS, ...UNLOCKS.map((u) => u.id)].filter((id) => !(COSMETIC_IDS as readonly string[]).includes(id))
  const unearnable = COSMETIC_IDS.filter((id) => !FREE_UNLOCKS.includes(id) && !UNLOCKS.some((u) => u.id === id))
  check(!unknown.length && !unearnable.length, `unlock ids match the cosmetics list (unknown: ${unknown.join(',') || '-'}; no way to earn: ${unearnable.join(',') || '-'})`)

  // The chase line: what it takes to pass the leader on this level, then "New record!".
  mem.set(SCORES_KEY('test-chase', null), JSON.stringify([{ name: 'Cora', value: 20, at: 1 }]))
  registerActivity({ id: 'test-chase', name: 'Chase', blurb: '', scoring: 'points', duration: 10, countdown: 0, units: 'pts' })
  startActivity('test-chase')
  check(useActivityHud.getState().chase === '20 pts to beat Cora', `starts with the leader to chase ("${useActivityHud.getState().chase}")`)
  addPoints(20)
  check(useActivityHud.getState().chase === 'Tied with Cora!', 'level with the leader: tied')
  addPoints(1)
  check(useActivityHud.getState().chase === 'New record!' && useActivityHud.getState().chaseWon, 'passing the leader flips it to "New record!"')
  cancelActivity()
  check(useActivityHud.getState().chase === '', 'the chase line clears when the game ends')
  registerActivity({ id: 'test-chase-t', name: 'ChaseT', blurb: '', scoring: 'time', duration: 60, countdown: 0 })
  mem.set(SCORES_KEY('test-chase-t', null), JSON.stringify([{ name: 'Haw', value: 5, at: 1 }]))
  startActivity('test-chase-t'); run(2)
  check(/left to beat Haw$/.test(useActivityHud.getState().chase), `time games count down to the record ("${useActivityHud.getState().chase}")`)
  run(4)
  check(useActivityHud.getState().chase === 'Keep going!', 'past the record time: keep going')
  cancelActivity()
}

// ---- Stones skip on a pond ----
// The widest pond, so a skipping stone has room.
const pond = [...layout.ponds].sort((a, b) => b.radius[0] - a.radius[0])[0]
const [px, pz] = pond.center
const wl = waterLevelAt(px, pz)
let skips = 0, splashed = false
const start = new THREE.Vector3(px - pond.radius[0] + 2, wl + 1.2, pz)
launch({ kind: 'stone', pos: start, vel: new THREE.Vector3(18, -1.5, 0), skip: true, onEvent: (e) => { if (e.type === 'water') { skips = e.skips; if (!e.skipped) splashed = true } } })
run(4)
check(skips >= 2 && splashed, `a flat fast stone skips (${skips} skips) then sinks`)
let plunk = -1
launch({ kind: 'stone', pos: start, vel: new THREE.Vector3(4, 6, 0), skip: true, onEvent: (e) => { if (e.type === 'water') plunk = e.skips } })
run(3)
check(plunk === 0, 'a lobbed stone just plunks in')

// ---- A shot that misses leaves one ring where it first lands; a thrown stone doesn't ----
{
  const gx = -140, gz = -470, gy = sampleHeight(hm, gx, gz)
  const before = fxCount.mark
  launch({ kind: 'pellet', pos: new THREE.Vector3(gx, gy + 1.5, gz), vel: new THREE.Vector3(12, -2, 0), bounce: 0.2, life: 4 })
  run(3)
  const ring = liveFx().find((f) => f.kind === 'mark')
  check(fxCount.mark === before + 1, `a pellet's miss leaves exactly one landing ring (${fxCount.mark - before})`)
  check(!!ring && Math.abs(ring.y - sampleHeight(hm, ring.x, ring.z)) < 0.2 && ring.ny > 0.8, 'the ring lies on the ground, facing up')
  launch({ kind: 'stone', pos: new THREE.Vector3(gx, gy + 1.5, gz), vel: new THREE.Vector3(8, 2, 0) })
  run(3)
  check(fxCount.mark === before + 1, 'a thrown stone leaves no ring')
}

// ---- A scope's distance lines are where the shot really is ----
{
  // Well above the farm, so nothing gets in the way.
  const gx = -140, gz = -470, gy = sampleHeight(hm, gx, gz) + 40
  const o = new THREE.Vector3(gx, gy, gz)
  const dir = new THREE.Vector3(0, 0.03, -1).normalize()
  const marks = scopeMarks(o, dir, 34, 9.81, [10, 20])
  const seen: (THREE.Vector3 | null)[] = [null, null]
  const p = launch({ kind: 'pellet', pos: o, vel: dir.clone().multiplyScalar(34), life: 2 })
  for (let i = 0; i < 480 && p.alive; i++) {
    const prev = p.pos.clone()
    const before = Math.hypot(prev.x - gx, prev.z - gz)
    tickProjectiles(1 / 240)
    const after = Math.hypot(p.pos.x - gx, p.pos.z - gz)
    for (const [k, d] of [10, 20].entries()) if (before < d && after >= d) seen[k] = prev.lerp(p.pos, (d - before) / (after - before))
  }
  const off = marks.map((m, k) => (m.at && seen[k] ? m.at.distanceTo(seen[k]!) : Infinity))
  check(off.every((e) => e < 0.05), `scope lines at 10 m and 20 m sit where the pellet passes (${off.map((e) => e.toFixed(3)).join(', ')} m)`)

  // Aiming from the hand at the crosshair 15 m out: with no gravity the shot crosses the camera's line there.
  const eye = new THREE.Vector3(gx + 0.7, gy + 0.3, gz + 2.5)
  equipTool({ id: 'scoped', name: 'Scoped', speed: 30, gravity: 0, scope: { zoom: 1.8, marks: [15] }, fire: () => {} })
  updateAim(1 / 60, { aim: true, fireHeld: false, firePressed: false }, o, dir, eye)
  const at15 = o.clone().addScaledVector(aimState.dir, eye.clone().addScaledVector(dir, 15).distanceTo(o))
  check(at15.distanceTo(eye.clone().addScaledVector(dir, 15)) < 0.01, 'a scoped shot from the hand crosses the crosshair 15 m out')
  check(aimState.marks.length === 1 && aimState.marks[0].at !== null, 'aiming a scoped tool fills in its distance marks')
  equipTool(null)
  check(aimState.marks.length === 0, 'putting the tool away clears the marks')
}

// ---- A stone knocks a can off ----
const cx = -140, cz = -470
const cy = sampleHeight(hm, cx, cz) + 1
let hits = 0
const offHit = onGameEvent('target:hit', () => hits++)
registerTarget({ id: 'can', kind: 'can', x: cx, y: cy, z: cz, radius: 0.05, height: 0.12, points: 10 })
// Aim straight at it from 8 m with a little loft, using the stones tool and the aim system.
const { stones } = await import('../src/games/tools.ts')
equipTool(stones())
const hand = new THREE.Vector3(cx, cy + 0.06, cz + 8)
// Pitch that lands a ~19.8 m/s throw 8 m away at hand height, minus the tool's 6 degree loft.
const pitch = Math.asin(9.81 * 8 / 19.8 ** 2) / 2 - THREE.MathUtils.degToRad(6)
const look = new THREE.Vector3(0, Math.tan(pitch), -1).normalize()
updateAim(1 / 60, { aim: true, fireHeld: false, firePressed: false }, hand, look)
check(aimState.path.length > 5, `aiming draws an arc (${aimState.path.length} points)`)
updateAim(1 / 60, { aim: true, fireHeld: true, firePressed: true }, hand, look)
for (let i = 0; i < 40; i++) updateAim(1 / 60, { aim: true, fireHeld: true, firePressed: false }, hand, look)
check(aimState.charge > 0.9, `holding fire charges (${aimState.charge.toFixed(2)})`)
updateAim(1 / 60, { aim: true, fireHeld: false, firePressed: false }, hand, look)
check(aimState.shots === 1 && liveProjectiles().length > 0, 'releasing throws a stone')
run(2)
check(!getTarget('can')!.up && hits === 1, 'the stone knocks the can down')
offHit()
equipTool(null)

// ---- Near-miss pad, shorter aim arcs, a note on the results card ----
const { segmentHitsTarget } = await import('../src/games/targets.ts')
const offPad = registerTarget({ id: 'pad-can', kind: 'can', x: 0, y: 0, z: 0, radius: 0.1, height: 0.3, points: 10 })
const past = (a: THREE.Vector3, b2: THREE.Vector3) => segmentHitsTarget(a, b2, 0)?.target.id === 'pad-can'
const p0 = new THREE.Vector3(0.2, 0.15, 2), p1 = new THREE.Vector3(0.2, 0.15, -2)
check(!past(p0, p1), 'a shot 10 cm wide of a can misses')
getTarget('pad-can')!.hitPad = 0.15
check(past(p0, p1), '...and hits with a 0.15 m helper pad')
offPad()

const full = { ...stones(), arc: true }
equipTool(full)
updateAim(1 / 60, { aim: true, fireHeld: false, firePressed: false }, hand, look)
const fullLen = aimState.path.length
equipTool({ ...full, arcLength: 0.5 })
updateAim(1 / 60, { aim: true, fireHeld: false, firePressed: false }, hand, look)
const halfLen = aimState.path.length
equipTool({ ...full, arcLength: 0 })
updateAim(1 / 60, { aim: true, fireHeld: false, firePressed: false }, hand, look)
check(Math.abs(halfLen - Math.ceil(fullLen / 2)) <= 1 && aimState.path.length === 3, `arcLength trims the aim arc (${fullLen} -> ${halfLen}, never under 3: ${aimState.path.length})`)
equipTool(null)

registerActivity({ id: 'test-note', name: 'Note', blurb: '', scoring: 'points', countdown: 0, resultNote: (r) => `scored ${r.score}` })
startActivity('test-note'); addPoints(7); finishActivity()
check(useActivityHud.getState().result?.note === 'scored 7', `a game can add a note to its results card (${useActivityHud.getState().result?.note})`)

// ---- Course ----
const course = { id: 'test', name: 'Test', gates: [
  { x: 0, z: 0, heading: 0, width: 6, kind: 'gate' as const },
  { x: 0, z: -40, heading: 0, width: 6, kind: 'gate' as const },
] }
const cr = new CourseRun(course, hm)
const pos = new THREE.Vector3(10, sampleHeight(hm, 10, 10) + 1, 10), prev = new THREE.Vector3()
const go = (x: number, z: number) => { prev.copy(pos); pos.set(x, sampleHeight(hm, x, z) + 1, z); return cr.update(prev, pos) }
check(go(10, -10) === null, 'going round a gate misses it')
go(0, 5)
check(go(0, -5) === 'gate' && cr.next === 1, 'driving through the first gate counts')
check(go(0, 5) === null, 'backing through the next one does not')
go(0, -35)
check(go(0, -45) === 'finish' && cr.done, 'through the last gate finishes')

// ---- Trampoline games ----
{
  const { emitGameEvent } = await import('../src/games/events.ts')
  const { registerTrickStreak } = await import('../src/games/trampoline/trickStreak.ts')
  const { registerSkyStars, skyStars, catchStars, STAR_HEIGHTS } = await import('../src/games/trampoline/skyStars.ts')
  const { registerCopyMe, copyMe, WIN_ROUNDS } = await import('../src/games/trampoline/copyMe.ts')
  const { TRAMPOLINES, matTop } = await import('../src/world/trampolines.ts')
  const tr = TRAMPOLINES[0]
  const trick = (name: string, grade: 'clean' | 'wobbly' | 'flop' = 'clean', points = 100) =>
    emitGameEvent('trampoline:trick', { id: tr.id, name, grade, dir: 1, flips: name ? 1 : 0, halfTwists: 0, seat: false, points, height: 0, rot: null })

  const offs = [registerTrickStreak(), registerSkyStars(hm), registerCopyMe((p) => p[0])]
  startActivity('trick-streak')
  trick('Front flip')
  run(3.1)
  check(activityState().running?.score === 0, 'trick streak: tricks in the countdown do not count')
  trick('Front flip'); trick('Back flip', 'clean', 120)
  check(activityState().running?.score === 100 + Math.round(120 * 1.25), `trick streak: second new trick gets x1.25 (${activityState().running?.score})`)
  trick('Front flip', 'flop')
  trick('Front flip')
  check(activityState().running?.score === 250 + 100, 'trick streak: a flop resets the multiplier')
  run(60)
  check(activityState().lastResult?.name === 'Trick streak' && activityState().lastResult?.value === 350, 'trick streak ends after 60 s with the score')

  startActivity('sky-stars'); run(3.1)
  const top = matTop(hm, tr)
  check(skyStars.list.length === STAR_HEIGHTS.length, 'sky stars: ten stars over the mat')
  check(catchStars(tr.x + 2, top + 0.1, tr.z) === 0, 'sky stars: nothing caught off to the side')
  check(catchStars(tr.x, top + 0.3, tr.z) === 1, 'sky stars: hips at 1.2 m catch the lowest star')
  const third = skyStars.list[2]
  check(catchStars(third.x, third.y - 0.9, third.z) === 0 && !third.got, 'sky stars: out of order does not count (only the lit star)')
  // The higher stars hang round the mat, out of reach from the middle: bouncing straight up misses them.
  const { player } = await import('../src/player/motor.ts')
  const fake = { pos: new THREE.Vector3(tr.x, top, tr.z) }
  player.motor = fake as unknown as typeof player.motor
  run(1, (dt) => { fake.pos.y += 6 * dt })
  check(activityState().running?.id === 'sky-stars' && skyStars.list.filter((s) => !s.got).length >= 8, 'sky stars: straight up the middle misses the outer stars')
  // The game reads the player's motor each tick: steer the fake under each star in turn.
  for (const star of skyStars.list.slice()) { fake.pos.set(star.x, star.y - 0.9, star.z); run(1 / 60) }
  player.motor = null
  const sky = activityState().lastResult
  check(sky?.name === 'Sky stars' && skyStars.list.length === 0 && sky.value >= 10 + 50, `sky stars: the last star finishes, seconds left are bonus points (${sky?.value})`)

  startActivity('copy-me'); run(3.1)
  check(copyMe.seq.join() === 'Front flip', 'copy me: starts with one trick')
  trick(''); trick('Front flip')
  check(copyMe.round === 1 && copyMe.seq.length === 2 && copyMe.letters === 0, 'copy me: plain bounce ignored, landing it adds a round')
  for (let i = 0; i < 5; i++) trick('Seat drop')
  check(activityState().lastResult?.name === 'Copy me' && activityState().lastResult?.value === 1 && copyMe.letters === 5, 'copy me: five misses spell TRAMP and end it')
  // A good player wins at WIN_ROUNDS: one letter on the way, so 10 rounds + 2 x 4 letters left.
  startActivity('copy-me'); run(3.1)
  trick('Seat drop')
  for (let r = 0; r < WIN_ROUNDS && activityState().running; r++) for (const name of copyMe.seq.slice()) trick(name)
  check(activityState().running === null && activityState().lastResult?.value === WIN_ROUNDS + 8 && activityState().lastResult?.completed === true, `copy me: ${WIN_ROUNDS} rounds wins, with 2 points per letter left (${activityState().lastResult?.value})`)
  offs.forEach((o) => o())
}

// ---- Trampoline feel: pumps, milestones, landings, game meters ----
{
  const { emitGameEvent } = await import('../src/games/events.ts')
  const { registerTrampolineJuice, trampJuice, hintFor, PERFECT_PUMP } = await import('../src/games/trampoline/juice.ts')
  const { juiceState } = await import('../src/games/fx.ts')
  const { registerTrickStreak } = await import('../src/games/trampoline/trickStreak.ts')
  const { TRAMPOLINES } = await import('../src/world/trampolines.ts')
  const { useActivityHud } = await import('../src/games/activities.ts')
  const tr = TRAMPOLINES[0]
  const offJ = registerTrampolineJuice(hm)
  const bounce = (speed: number, pumpLead = -1, impact = speed) => emitGameEvent('trampoline:bounce', { id: tr.id, speed, impact, pumpLead })
  const c0 = { ...juiceState.count }
  bounce(8, PERFECT_PUMP / 2); bounce(10, 0.05); bounce(12, 0.08)
  check(trampJuice.pumpStreak === 3 && juiceState.count.spark > c0.spark && juiceState.count.popup > c0.popup, `three timed pumps: a streak of 3 with sparkles and a "Perfect pump!" pop-up (${trampJuice.pumpStreak})`)
  bounce(12)
  check(trampJuice.pumpStreak === 0, 'a high unpumped bounce ends the pump streak')
  check(trampJuice.reached.has(3) && !trampJuice.reached.has(4), `a 12 m/s bounce (3.3 m) calls out 2 m and 3 m, not 4 m (${[...trampJuice.reached]})`)
  bounce(15.5)
  check(trampJuice.reached.has(5), 'near the top bounce: "Sky high!" at 5 m')
  const flop = { id: tr.id, name: '', grade: 'flop' as const, dir: 1 as const, flips: 1, halfTwists: 0, seat: false, points: 0, height: 3, rot: 'over' as const }
  emitGameEvent('trampoline:trick', flop)
  check(trampJuice.lastHint === hintFor(flop) && /sooner/.test(trampJuice.lastHint), `an over-rotated flop gets "let go sooner" (${trampJuice.lastHint})`)
  check(/longer/.test(hintFor({ ...flop, rot: 'under' })), 'an under-rotated one gets "hold longer"')
  const praise0 = juiceState.count.praise
  emitGameEvent('trampoline:trick', { ...flop, name: 'Front flip', grade: 'clean', points: 20, rot: 'under' })
  check(juiceState.count.praise === praise0 + 1 && trampJuice.cleanRun === 1, 'a clean trick gets praise')

  // Trick streak: the meter fills to x3 and turns hot ("On fire!"); the mission counts different tricks.
  const offT = registerTrickStreak()
  startActivity('trick-streak'); run(3.1)
  const names = ['Front flip', 'Back flip', 'Seat drop', 'Half turn', 'Full turn', 'Front flip', 'Back flip', 'Seat drop', 'Half turn']
  for (const n of names) emitGameEvent('trampoline:trick', { ...flop, name: n, grade: 'clean', points: 20, height: 1 })
  const hud = useActivityHud.getState()
  check(!!hud.meter?.hot && hud.meter.fill >= 1 && hud.mission?.done === hud.mission?.total, `trick streak: meter hot at x3, mission done (${JSON.stringify(hud.meter)} ${JSON.stringify(hud.mission)})`)
  emitGameEvent('trampoline:trick', { ...flop, height: 1 })
  check(useActivityHud.getState().meter?.hot === false, 'a flop puts the fire out')
  cancelActivity(); offT(); offJ()
}

// ---- Every game in the catalog: nothing to shoot or throw before "Go!" ----
// onStart runs when the countdown begins, not at Go, and the player can move then. A game that
// equips its tool in onStart lets kids knock targets down for no points; equip it in the first onTick.
{
  equipTool(null)
  const { registerCatalog } = await import('../src/games/catalog.ts')
  const { listActivities } = await import('../src/games/activities.ts')
  const offCatalog = registerCatalog(hm)
  for (const spec of listActivities()) {
    if (spec.id.startsWith('test-')) continue
    startActivity(spec.id)
    if (activityState().running?.phase === 'countdown') {
      check(aimState.tool === null, `${spec.id}: no tool in hand during the countdown (equip it in onTick, not onStart)`)
    }
    cancelActivity()
  }
  offCatalog()
}

console.log(failed ? `${failed} failed` : 'all passed')
if (failed) process.exitCode = 1
