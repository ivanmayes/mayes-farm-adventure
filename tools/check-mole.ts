/**
 * Headless check of the playable mole (src/games/mole/) on the real farm data:
 * what's diggable, burrowing under the hay field, bonking on the county road,
 * popping up and diving, worms, the hawk, the Worm Hunt and the deep dig.
 *   npm run check:mole
 */
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight, slopeDegrees } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}

const { createDigMap } = await import('../src/games/mole/digMap.ts')
const { MoleSim, MOLE } = await import('../src/games/mole/moleSim.ts')
const { mole, initMole, becomeMole, leaveMole, tickMole, DEN, enterDeep } = await import('../src/games/mole/mole.ts')
const { registerWormHunt, HUNT_START } = await import('../src/games/mole/wormHunt.ts')
const { DeepDig, ROWS, COLS } = await import('../src/games/mole/deepDig.ts')
const { nearestInteractable } = await import('../src/games/interact.ts')
const { activityState, tickActivities, openBriefing, confirmBriefing, setScore, cancelActivity, bestFor } = await import('../src/games/activities.ts')
const { setMoleLevel, medalFor, TUNING } = await import('../src/games/mole/level.ts')
const { WormField } = await import('../src/games/mole/worms.ts')
const { moleJuice, onEat, onSwoop, onHawkMissed, tickMoleJuice, resetMoleJuice, FRENZY, MISSION_BONUS } = await import('../src/games/mole/moleJuice.ts')
const { juiceState } = await import('../src/games/fx.ts')
const { useActivityHud } = await import('../src/games/activities.ts')

const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) } as Parameters<typeof createDigMap>[0]
hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
const trees = treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const NONE = new Set<string>()
const dt = 1 / 60

// ---- What you can dig ----
const dig = createDigMap(hm)
check(dig.at(DEN.x, DEN.z).level === 0, 'the mole den in the middle pasture is soft ground')
check(dig.at(36, -504).level === 2, 'the county road is too hard to dig')
check(dig.at(-129, -521).level === 3, 'the house is a wall')
check(dig.at(369, 505).level === 3, 'the big pond is a wall (water)')
let bluff: [number, number] | null = null
for (let x = -320; x < -180 && !bluff; x += 2) for (let z = -60; z < 60 && !bluff; z += 2) if (slopeDegrees(hm, x, z) > 45) bluff = [x, z]
check(!!bluff && dig.at(bluff[0], bluff[1]).level === 3, 'a bluff face is a wall')
const tree = trees.find((t) => !t.conifer && Math.hypot(t.x - 40, t.z + 440) < 300)
check(!!tree && dig.at(tree.x, tree.z).level === 3 && dig.at(tree.x + 2, tree.z).level >= 1, 'a tree trunk is a wall and its roots are slow')
check(dig.at(-80, -553).level === 1, 'the barn lane (packed dirt) is slow')

// ---- Burrowing ----
const sim = new MoleSim(hm, dig)
sim.place(DEN.x, DEN.z, true)
// A heading with 40 m of soft ground ahead.
let heading = 0
for (let a = 0; a < 32; a++) {
  const ang = (a / 32) * Math.PI * 2
  let clear = true
  for (let d = 1; d < 42 && clear; d += 0.5) clear = dig.at(DEN.x + Math.sin(ang) * d, DEN.z + Math.cos(ang) * d).level === 0
  if (clear) { heading = ang; break }
}
for (let i = 0; i < 10 / dt; i++) sim.step(dt, { wishX: Math.sin(heading), wishZ: Math.cos(heading), fast: false, pop: false })
const travelled = Math.hypot(sim.x - DEN.x, sim.z - DEN.z)
check(travelled > 28 && travelled < 34, `burrows ~3.2 m/s (${travelled.toFixed(1)} m in 10 s)`)
check(Math.abs(sim.y - (sampleHeight(hm, sim.x, sim.z) - MOLE.depth)) < 0.01, 'rides 0.18 m under the surface')
check(sim.trailCount > 100, `leaves a ridge (${sim.trailCount} points)`)

// Head north to the county road: it stops at the gravel.
sim.place(36, -480, true)
let bonks = 0
for (let i = 0; i < 12 / dt; i++) { sim.step(dt, { wishX: 0, wishZ: -1, fast: true, pop: false }); bonks += sim.events.filter((e) => e.type === 'bonk').length; sim.events.length = 0 }
check(sim.z > -504 + 2.5 && bonks > 0, `bonks at the county road instead of crossing (z ${sim.z.toFixed(1)}, ${bonks} bonks)`)

// Pop up, scurry over the gravel, can't dive there.
sim.place(DEN.x, DEN.z, true)
sim.step(dt, { wishX: 0, wishZ: 0, fast: false, pop: true })
check(!sim.under && sim.hills.length >= 1, 'popping up leaves a molehill')
sim.place(36, -504, false)
sim.events.length = 0
sim.step(dt, { wishX: 0, wishZ: 0, fast: false, pop: true })
check(!sim.under && sim.events.some((e) => e.type === 'noDive'), "can't dive into the gravel road")

// ---- The live mole: den, worms, hawk ----
initMole(hm)
registerWormHunt(hm)
check(nearestInteractable(DEN.x + 0.5, DEN.z)?.label === 'be the mole', 'the den says "be the mole"')
nearestInteractable(DEN.x, DEN.z)!.item.use()
check(mole.active && mole.sim!.under, 'using the den makes you the mole, under the ground')
tickMole(dt, { wishX: 0, wishZ: 0, fast: false, actions: new Set(['interact']) })
check(mole.active, 'the E that made you the mole does not also turn you back')
const w = mole.worms.list.find((w) => w.alive)!
check(mole.worms.list.filter((w) => w.alive).length >= 8, `worms out in free play (${mole.worms.list.filter((w) => w.alive).length})`)
mole.sim!.place(w.x - 0.5, w.z, true)
tickMole(dt, { wishX: 1, wishZ: 0, fast: false, actions: NONE })
check(!w.alive || mole.eaten > 0, 'a burrowing mole eats a worm it touches')

// Stay up: the hawk circles, then swoops, then you're back under.
tickMole(dt, { wishX: 0, wishZ: 0, fast: false, actions: new Set(['jump']) })
check(!mole.sim!.under, 'Space pops up')
let swooped = false, circled = false
for (let i = 0; i < 25 / dt && !swooped; i++) {
  tickMole(dt, { wishX: 0, wishZ: 0, fast: false, actions: NONE })
  circled ||= mole.hawk.state === 'circling'
  swooped = mole.hawk.swoops > 0
}
check(circled && swooped, 'staying up brings the hawk, and it swoops')
check(mole.sim!.under, 'after the swoop the mole is back under')
tickMole(dt, { wishX: 0, wishZ: 0, fast: false, actions: new Set(['interact']) })
check(!mole.active, 'E turns you back into yourself')

// ---- Worm Hunt ----
check(nearestInteractable(HUNT_START.x, HUNT_START.z)?.label.startsWith('start Worm Hunt') === true, 'the Worm Hunt ring is beside the den')
openBriefing('worm-hunt'); confirmBriefing()
check(mole.active, 'starting the Worm Hunt makes you the mole')
const run = (secs: number, f?: () => void) => { for (let i = 0; i < secs / dt; i++) { f?.(); tickMole(dt, { wishX: 0, wishZ: 0, fast: false, actions: NONE }); tickActivities(dt, { x: mole.sim!.x, z: mole.sim!.z }) } }
run(3.1)
check(activityState().running?.phase === 'running', 'Worm Hunt runs after the countdown')
check(mole.worms.list.filter((w) => w.alive).length >= 12, 'at least 12 worms are out')
const hw = mole.worms.list.find((w) => w.alive && !w.gold)!
mole.sim!.place(hw.x, hw.z, true)
run(0.1)
check(activityState().running!.score >= 1, `eating a worm scores (${activityState().running!.score})`)
const before = activityState().running!.score
check(enterDeep(), 'C under the hay field digs deep')
const deep = mole.deep!
const wormCell = deep.worms[0]
deep.mole = { r: wormCell.r - 1, c: wormCell.c }
deep.cells[wormCell.r - 1][wormCell.c].dug = true
deep.cells[wormCell.r][wormCell.c].kind = 'soil'
deep.move(1, 0)
check(deep.eaten > 0 && activityState().running!.score === before, 'deep-dig worms do not count in the Worm Hunt')
run(90)
const res = activityState().lastResult
check(res?.completed === true && !mole.active, `the hunt ends after 90 s and you are yourself again (${res?.value} worms)`)

// ---- Levels (Easy / Pro) ----
const hawkTakes = (level: 'easy' | 'pro') => {
  setMoleLevel(level)
  openBriefing('worm-hunt'); confirmBriefing()
  run(3.1)
  setScore(5)
  tickMole(dt, { wishX: 0, wishZ: 0, fast: false, actions: new Set(['jump']) })
  const swoops = mole.hawk.swoops
  for (let i = 0; i < 25 / dt && mole.hawk.swoops === swoops; i++) { tickMole(dt, { wishX: 0, wishZ: 0, fast: false, actions: NONE }); tickActivities(dt, { x: mole.sim!.x, z: mole.sim!.z }) }
  const lost = 5 - activityState().running!.score
  const lv = activityState().running!.level
  cancelActivity()
  if (mole.active) leaveMole()
  return { lost, lv }
}
const easy = hawkTakes('easy')
check(easy.lost === 0 && easy.lv === 'easy', `Easy: the hawk takes no worms (lost ${easy.lost})`)
const pro = hawkTakes('pro')
check(pro.lost === 2 && pro.lv === 'pro', `Pro: the hawk snatches 2 worms (lost ${pro.lost})`)
check(TUNING.pro.hawkAfter < TUNING.easy.hawkAfter && TUNING.pro.hawkCloseIn > TUNING.easy.hawkCloseIn, 'Pro: the hawk comes sooner and faster')
const field = new WormField(dig)
field.list.push({ id: 1, x: 40, z: -440, gold: false, alive: true })
const fled = field.flee(40, -442, TUNING.pro.shyRadius)
const fw = field.list[0]
check(fled.length === 1 && Math.hypot(fw.x - 40, fw.z + 442) > 3 && dig.at(fw.x, fw.z).level === 0, 'Pro: a worm feels you coming and dives away onto soft ground')
check(field.flee(fw.x, fw.z + 1, TUNING.pro.shyRadius).length === 0, 'it only dives away once')
check(field.flee(40, -442, TUNING.easy.shyRadius).length === 0, 'Easy: worms never dive away')
check(medalFor('easy', 9) === null && medalFor('easy', 10) === 'bronze' && medalFor('easy', 30) === 'gold' && medalFor('pro', 16) === 'silver', 'medals per level')
check(res?.level === 'easy' && bestFor('worm-hunt', 'easy') === res?.value && bestFor('worm-hunt', 'pro') === null, 'Worm Hunt bests are kept per level')
setMoleLevel('easy')

// ---- Fun layer: streaks, Dig Frenzy, missions, close calls (moleJuice.ts) ----
resetMoleJuice()
const praised = juiceState.count.praise
for (let i = 0; i < 4; i++) onEat(0, 0, 0, false, i)
check(moleJuice.streak === 4 && moleJuice.frenzy === 0 && moleJuice.charge === 4, `worms in a row fill the frenzy meter (${moleJuice.charge}/${FRENZY.fill})`)
onEat(0, 0, 0, false, 4)
check(moleJuice.frenzy > 0 && moleJuice.frenzies === 1, 'the fifth worm in a row starts a Dig Frenzy')
check(juiceState.count.praise > praised, 'streaks and the frenzy pop praise')
check(tickMoleJuice(0.1, 4.1, { x: 0, y: 0, z: 0, digging: true }) === FRENZY.boost, `digging is faster in a frenzy (x${FRENZY.boost})`)
for (let t = 4.2; t < 10.6; t += 0.1) tickMoleJuice(0.1, t, { x: 0, y: 0, z: 0, digging: false })
check(moleJuice.frenzy <= 0 && tickMoleJuice(0.1, 10.7, { x: 0, y: 0, z: 0, digging: false }) === 1, 'the frenzy wears off after 5 s')
check(moleJuice.streak === 0, `the streak breaks after ${FRENZY.gap} s with no worm`)
onEat(0, 0, 0, true, 20); onEat(0, 0, 0, false, 21)
onSwoop(0, 0, 0)
check(moleJuice.streak === 0 && moleJuice.charge === 0, 'a hawk swoop breaks the streak')
const before2 = juiceState.count.praise
onHawkMissed(0, 0, 0, 0.3)
const far = juiceState.count.praise
onHawkMissed(0, 0, 0, 0.8)
check(far === before2 && juiceState.count.praise === far + 1, '"Close call!" only when the hawk was nearly on you')
setMoleLevel('easy')
openBriefing('worm-hunt'); confirmBriefing()
run(0.1)
const chip = useActivityHud.getState().mission
check(!!chip && chip.total > 0 && !!useActivityHud.getState().meter, `the Worm Hunt shows a mission chip ("${chip?.text}") and the frenzy meter`)
cancelActivity()
if (mole.active) leaveMole()
check(useActivityHud.getState().mission === null && moleJuice.mission === null, 'the mission clears when the round ends')
check(MISSION_BONUS > 0, `a finished mission is worth ${MISSION_BONUS} bonus worms`)

// ---- Deep dig ----
const d = new DeepDig(40, -440, 7, false)
check(d.cells.length === ROWS && d.cells[0].length === COLS, `slice is ${COLS} x ${ROWS} cells`)
d.mole = { r: 2, c: 5 }
d.cells[3][5].kind = 'soil'; d.cells[3][5].root = false
check(d.move(1, 0) === 'dug' && d.mole.r === 3, 'digs down through topsoil')
d.cells[4][5].kind = 'rock'
check(d.move(1, 0) === 'blocked' && d.mole.r === 3, 'a chert rock blocks')
d.mole = { r: ROWS - 3, c: 8 }
d.cells[ROWS - 2][8].kind = 'lime'
check(d.move(1, 0) === 'blocked', 'limestone blocks')
d.mole = { r: 2, c: 10 }
d.cells[2][11].kind = 'soil'; d.cells[2][11].root = true; d.cells[2][11].dug = false
check(d.move(0, 1) === 'roots' && d.mole.c === 10 && d.move(0, 1) === 'dug' && d.mole.c === 11, 'roots take two pushes')
d.mole = { r: 6, c: 3 }
d.cells[6][3].dug = true; d.cells[6][4].dug = true; d.cells[6][4].kind = 'soil'
d.water.clear(); d.water.add('6,4')
for (let i = 0; i < 4; i++) d.tick(0.7)
check(d.mole.r === 2 && d.floods > 0, 'a seep floods the tunnel and the mole is pushed back up')
d.mole = { r: 2, c: 6 }
check(d.move(-1, 0) === 'exit' && d.exited, 'digging up into the grass climbs out')

console.log(failed ? `\n${failed} check(s) failed` : '\nall mole checks passed')
if (failed) process.exitCode = 1
void leaveMole
