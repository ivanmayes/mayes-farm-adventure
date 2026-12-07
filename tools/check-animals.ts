/**
 * Headless check of the playable animals (src/animals) and their home games
 * (src/games/animals) on the real farm data: bodies, the fox pounce, the bear
 * on steep ground, the snake swimming, eagle flight, and each game played through.
 *   npm run check:animals
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'

// Browser bits the store and the bests use.
const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { location: unknown }).location ??= { hash: '', search: '' }

const { decodeHeights, sampleHeight, slopeDegrees } = await import('../src/terrain/heightmap.ts')
const { prepareWater, getWater } = await import('../src/world/water.ts')
const { stretchBluffs } = await import('../src/world/bluffStretch.ts')
const { levelBuildingPads } = await import('../src/world/pads.ts')
const { buildStaticColliders } = await import('../src/physics/colliders.ts')
const { treeSpots } = await import('../src/scene/Trees.tsx')
const { bluffRocks } = await import('../src/scene/Bluffs.tsx')
const { PlayerMotor, HUMAN_BODY, player } = await import('../src/player/motor.ts')
const { ANIMALS } = await import('../src/animals/animals.ts')
const { animalState, becomeAnimal, becomeHuman } = await import('../src/animals/state.ts')
const { eagleFlight } = await import('../src/animals/eagle.ts')
const { registerCatalog } = await import('../src/games/catalog.ts')
const { startActivity, tickActivities, activityState, cancelActivity } = await import('../src/games/activities.ts')
const { emitGameEvent } = await import('../src/games/events.ts')
const { startAnimalSenses, tickSenses, rearPitch } = await import('../src/animals/senses.ts')
const { playerRequests } = await import('../src/games/playerApi.ts')
const { allProps } = await import('../src/games/props.ts')
const { frameInput } = await import('../src/controls/frameInput.ts')
const { RODEO } = await import('../src/games/animals/rodeo.ts')
const { BARREL_RACE } = await import('../src/games/animals/barrelRace.ts')
const { ridgeCourse, RIDGE_RINGS } = await import('../src/games/animals/ridgeRings.ts')
const { placeById } = await import('../src/world/places.ts')
const { MOUSE_LEVEL } = await import('../src/games/animals/mouseHunt.ts')
const { medalNote } = await import('../src/games/animals/levels.ts')
type MotorInput = import('../src/player/motor.ts').MotorInput
type Motor = InstanceType<typeof PlayerMotor>

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
world.step()

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const none: MotorInput = { wishX: 0, wishZ: 0, up: false, down: false, sprint: false, jump: false, toggleFly: false, analog: false }
const step = (m: Motor, secs: number, inp: Partial<MotorInput> = {}, once: Partial<MotorInput> = {}, each?: (m: Motor) => void) => {
  const dt = 1 / 60
  for (let i = 0; i < Math.round(secs * 60); i++) { m.step(dt, { ...none, ...inp, ...(i === 0 ? once : {}) }); world.step(); each?.(m) }
}
const at = (x: number, z: number) => new THREE.Vector3(x, sampleHeight(hm, x, z) + 0.2, z)
const m = new PlayerMotor(R, world, hm, at(52, -478))
player.motor = m
step(m, 0.5)

// ---- Bodies ----
const p0 = m.pos.clone()
m.setBody(ANIMALS.bear.body)
check(m.body.id === 'bear' && m.pos.distanceTo(p0) < 0.3, 'setBody keeps you where you stand')
check(Math.abs(m.centerY - (ANIMALS.bear.body.radius + ANIMALS.bear.body.halfHeight)) < 1e-6, '...and the collider centre follows the new body')
m.setBody(HUMAN_BODY)

// Jog speed: the fox outruns you, the horse at a gallop more so.
const speedOf = (body: typeof HUMAN_BODY, inp: Partial<MotorInput>) => {
  m.setBody(body); m.teleport(at(52, -478)); step(m, 0.3)
  const s = m.pos.clone(); step(m, 2, { wishZ: -1, ...inp })
  return m.pos.distanceTo(s) / 2
}
const human = speedOf(HUMAN_BODY, {}), fox = speedOf(ANIMALS.fox.body, {}), horse = speedOf(ANIMALS.horse.body, { sprint: true })
console.log(`     jog: human ${human.toFixed(1)} m/s, fox ${fox.toFixed(1)}, horse gallop ${horse.toFixed(1)}`)
check(fox > human, 'the fox runs faster than you jog')
check(horse > 10, 'a galloping horse goes over 10 m/s')

// Fox pounce: a running jump carries further than yours.
const jumpLength = (body: typeof HUMAN_BODY) => {
  m.setBody(body); m.teleport(at(52, -478)); step(m, 0.3); step(m, 1, { wishZ: -1 })
  const s = m.pos.clone(); step(m, 0.05, { wishZ: -1 }, { jump: true })
  let n = 0; while (!m.grounded && n++ < 200) step(m, 1 / 60, { wishZ: -1 })
  return Math.hypot(m.pos.x - s.x, m.pos.z - s.z) / Math.max(0.1, human)
}
const humanJump = jumpLength(HUMAN_BODY), foxJump = jumpLength(ANIMALS.fox.body)
check(foxJump > humanJump, `the fox pounce carries further (fox ${foxJump.toFixed(2)} vs you ${humanJump.toFixed(2)}, in jog-seconds)`)

// Forgiving jumps: a press just before landing still jumps when you touch down.
{
  m.setBody(ANIMALS.horse.body); m.teleport(at(52, -478)); step(m, 0.5)
  step(m, 1 / 60, {}, { jump: true })
  let n = 0; while (!(m.vel.y < 0 && m.pos.y - sampleHeight(hm, m.pos.x, m.pos.z) < 0.25) && n++ < 200) step(m, 1 / 60)
  const first = m.jumpedAt
  step(m, 1 / 60, {}, { jump: true })
  let again = false; n = 0
  while (n++ < 30) { step(m, 1 / 60); if (m.jumpedAt !== first) { again = true; break } }
  check(again, 'a jump pressed just before landing (0.14 s buffer) jumps again on touch-down')
  m.setBody(HUMAN_BODY)
}

// Bear on steep woods: find long 35-38 degree slopes (no rock face) and walk straight up one.
// Trees and rocks block either body, so use the first slope the bear gets a few metres up.
let bearDone = false
const climb = (body: typeof HUMAN_BODY, sx: number, sz: number, ux: number, uz: number) => {
  m.setBody(body); m.teleport(at(sx - ux * 3, sz - uz * 3)); step(m, 0.3)
  const y = m.pos.y; step(m, 4, { wishX: ux, wishZ: uz })
  return m.pos.y - y
}
for (let z = -900; z < 900 && !bearDone; z += 6) for (let x = -600; x < 500 && !bearDone; x += 6) {
  const s = slopeDegrees(hm, x, z, 1.5)
  if (!(s > 35 && s < 38 && slopeDegrees(hm, x, z, 4) > 34 && slopeDegrees(hm, x, z, 4) < 40)) continue
  const gx = sampleHeight(hm, x + 2, z) - sampleHeight(hm, x - 2, z), gz = sampleHeight(hm, x, z + 2) - sampleHeight(hm, x, z - 2)
  const gl = Math.hypot(gx, gz)
  const bear = climb(ANIMALS.bear.body, x, z, gx / gl, gz / gl)
  if (bear < 2) continue
  const you = climb(HUMAN_BODY, x, z, gx / gl, gz / gl)
  check(bear > you + 1, `the bear climbs a ${s.toFixed(0)}° slope you can't (bear +${bear.toFixed(1)} m, you +${you.toFixed(1)} m) at ${x},${z}`)
  bearDone = true
}
if (!bearDone) check(false, 'found a 35-38° slope the bear can climb')

// Snake: swims at the surface of the house pond.
const pond = getWater().ponds[0]
m.setBody(ANIMALS.snake.body); m.teleport(at(pond.center[0], pond.center[1])); step(m, 2)
check(m.swimming && m.waterDepth < 0.3, `the snake swims at the surface (depth at the feet ${m.waterDepth.toFixed(2)} m)`)
const sp = m.pos.clone(); step(m, 2, { wishX: 1 })
check(m.pos.distanceTo(sp) > 2, '...and swims along')

// ---- Eagle ----
becomeHuman()
m.teleport(at(-255, 34))
becomeAnimal('eagle')
step(m, 0.3)
// Face east, out over the valley (the bluff top rises to the south).
eagleFlight.heading = Math.PI / 2
const ground = () => m.pos.y - sampleHeight(hm, m.pos.x, m.pos.z)
step(m, 0.1, {}, { jump: true })
check(m.flying, 'flap on the ground takes off')
for (let i = 0; i < 6; i++) step(m, 0.3, {}, { jump: true })
check(ground() > 4, `flapping climbs (${ground().toFixed(1)} m up, ${eagleFlight.flaps} flaps)`)
step(m, 3)
check(m.flying && m.vel.y < 0 && m.vel.y > -2.5, `hands off, it glides down slowly (${m.vel.y.toFixed(1)} m/s)`)
step(m, 1.5, { sprint: true })
check(eagleFlight.diving && Math.hypot(m.vel.x, m.vel.z) > 18, 'dive is fast')
let t = 0
while (m.flying && t < 40) { step(m, 0.5, { sprint: true }); t += 0.5 }
check(!m.flying, `diving into the ground lands you, no crash (${t.toFixed(1)} s)`)
check(m.pos.y >= sampleHeight(hm, m.pos.x, m.pos.z) - 0.3, '...on top of the ground')

// ---- Games ----
const offCatalog = registerCatalog(hm)
const tick = (secs: number, f?: (dt: number) => void) => { const dt = 1 / 60; for (let i = 0; i < Math.round(secs * 60); i++) { f?.(dt); tickActivities(dt, { x: m.pos.x, z: m.pos.z }) } }
const go = (id: string, x: number, z: number) => { becomeHuman(); m.teleport(at(x, z)); startActivity(id); tick(3.1) }

// Mouse hunt: landing a pounce on a mouse catches it; anywhere else doesn't.
const den = placeById('fox-den')!.at
go('mouse-hunt', den[0] + 4, den[1] + 4)
check(animalState.id === 'fox', 'Mouse hunt turns you into the fox')
const mice = allProps().filter((p) => p.kind === 'mouse')
check(mice.length === 5, '5 mice hiding')
// A patch of grass at least 3 m from every mouse (the layout is random each round).
const grass = [4, 6, 8, 10, 12].flatMap((r) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ x: mice[0].x + r * Math.cos(k), z: mice[0].z + r * Math.sin(k) })))
  .find((g) => mice.every((mo) => Math.hypot(mo.x - g.x, mo.z - g.z) > 3))!
emitGameEvent('animal:land', { id: 'fox', x: grass.x, z: grass.z })
check(activityState().running?.score === 0, 'a pounce on empty grass catches nothing')
emitGameEvent('animal:land', { id: 'fox', x: mice[0].x + 0.4, z: mice[0].z })
check(activityState().running?.score === 1, 'a pounce on a mouse catches it')
tick(91)
check(activityState().lastResult?.name === 'Mouse hunt' && activityState().lastResult?.value === 1, 'ends after 90 s with the catch count')
check(animalState.id === null, 'the game ending turns you back into yourself')

// Mouse hunt Pro: a mouse bolts from a fox running at it, but not from one stalking in low.
MOUSE_LEVEL.set('pro')
go('mouse-hunt', den[0] + 4, den[1] + 4)
const proMice = allProps().filter((p) => p.kind === 'mouse')
const runAt = (mo: (typeof proMice)[number], low: boolean) => {
  m.pos.set(mo.x + 3, mo.y, mo.z)
  m.actualVel.set(-5, 0, 0)
  m.grounded = true
  m.crouching = low
  tick(0.05)
}
runAt(proMice[1], true)
check(proMice[1].hidden === true, 'Pro: stalking in low, the mouse stays put')
runAt(proMice[0], false)
check(proMice[0].hidden === false, 'Pro: running at a mouse makes it bolt')
m.crouching = false
m.actualVel.set(0, 0, 0)
cancelActivity()
MOUSE_LEVEL.set('easy')
check(medalNote({ easy: { gold: 45, silver: 35, bronze: 20 }, pro: { gold: 1, silver: 1, bronze: 1 } }, 'points', 'mice', () => false)(null, { value: 38, completed: true }) === 'Silver medal! Gold is 45 mice.', 'medal line: silver, and what gold needs')
check(medalNote({ easy: { gold: 22, silver: 30, bronze: 45 }, pro: { gold: 1, silver: 1, bronze: 1 } }, 'time', 's', () => false)(null, { value: 20, completed: true }) === 'Gold medal!', 'medal line: gold time')

// Horse: at a full gallop it can't turn round on the spot.
becomeHuman()
m.setBody(ANIMALS.horse.body)
m.teleport(at(52, -478))
step(m, 0.5)
m.vel.set(14, m.vel.y, 0)
step(m, 0.25, { wishX: -1, sprint: true })
check(m.vel.x > 3, `a galloping horse swings round in an arc (still ${m.vel.x.toFixed(1)} m/s east after 0.25 s)`)
m.setBody(HUMAN_BODY)

// Honey hunt: walking up to each hive takes its honey; all five finishes.
const bd = placeById('bear-den')!.at
go('honey-hunt', bd[0] + 6, bd[1] - 8)
check(animalState.id === 'bear', 'Honey hunt turns you into the bear')
for (const h of allProps().filter((p) => p.kind === 'hive')) { m.pos.set(h.x + 1, h.y, h.z); tick(0.1) }
check(activityState().lastResult?.name === 'Honey hunt' && activityState().lastResult?.completed === true, 'finding all five hives finishes it')

// Rodeo: leaning against the bull stays on for eight seconds; never leaning falls off.
RODEO.seed = 7
const ring = placeById('bull-ring')!.at
go('rodeo', ring[0], ring[1] + 3)
check(animalState.id === 'bull', 'Rodeo puts you on the bull')
// A simple rider: lean the way the bull's twist pushes you (read the HUD bar).
const { useActivityHud } = await import('../src/games/activities.ts')
tick(12, () => {
  const s = useActivityHud.getState().status
  const dot = s.indexOf('●'), mid = s.indexOf('┃') >= 0 ? s.indexOf('┃') : s.length / 2
  frameInput.moveX = dot < 0 ? 0 : dot < mid ? -1 : dot > mid ? 1 : 0
})
frameInput.moveX = 0
check(activityState().lastResult?.name === 'Eight-second rodeo' && activityState().lastResult?.value === RODEO.ride * 10 + 20, `leaning against it rides the full eight seconds (${activityState().lastResult?.value} pts)`)
check(animalState.id === null, '...and you hop off at the end')
go('rodeo', ring[0], ring[1] + 3)
tick(12, () => { frameInput.moveX = 0 })
const fell = activityState().lastResult
check(fell?.name === 'Eight-second rodeo' && (fell?.value ?? 999) < RODEO.ride * 10, `no leaning: thrown off early (${fell?.value} pts), landed on your feet`)

// Barrel race: loop each barrel, then back over the start line.
const hh = placeById('horse-herd')!.at
const sx = hh[0] - 8, sz = hh[1] - 8
go('barrel-race', sx, sz)
check(animalState.id === 'horse', 'Barrel race puts you on a horse')
for (const [dx, dz] of BARREL_RACE.barrels) {
  for (let a = 0; a <= Math.PI * 2 + 0.3; a += 0.15) { m.pos.set(sx + dx + Math.sin(a) * 4, m.pos.y, sz + dz + Math.cos(a) * 4); tick(1 / 30) }
}
m.pos.set(sx + 8, m.pos.y, sz); tick(0.1)
m.pos.set(sx, m.pos.y, sz); tick(0.1)
check(activityState().lastResult?.name === 'Barrel race' && activityState().lastResult?.completed === true, `three barrel loops and home finishes (${activityState().lastResult?.value?.toFixed(1)} s)`)

// Ridge rings: every ring is in the open air, and flying the line through them finishes.
const course = ridgeCourse(hm)
check(RIDGE_RINGS.every(([x, z, y]) => y - sampleHeight(hm, x, z) >= 5), 'every ring is placed at least 5 m off the ground')
const nest = placeById('eagle-nest')!.at
go('ridge-rings', nest[0] + 4, nest[1] - 4)
check(animalState.id === 'eagle', 'Ridge rings turns you into the eagle')
for (const g of course.gates) {
  const c = new THREE.Vector3(g.x, sampleHeight(hm, g.x, g.z) + (g.above ?? 0), g.z)
  const d = new THREE.Vector3(-Math.sin(g.heading), 0, -Math.cos(g.heading))
  m.pos.copy(c).addScaledVector(d, -2); tick(1 / 60)
  m.pos.copy(c).addScaledVector(d, 2); tick(1 / 60)
}
check(activityState().lastResult?.name === 'Ridge rings' && activityState().lastResult?.completed === true, 'flying through the eight rings finishes')
cancelActivity()
offCatalog()

// ---- Senses (Q / pad B) do something real ----
{
  const stop = startAnimalSenses()
  becomeAnimal('horse')
  emitGameEvent('animal:sense', { id: 'horse' })
  tickSenses(0.3)
  check(rearPitch() > 0.3, 'whinny: the horse rears up')
  becomeAnimal('bull')
  emitGameEvent('animal:sense', { id: 'bull' })
  tickSenses(0.1)
  check(playerRequests.autoSprint, 'snort: the bull charges')
  tickSenses(3)
  check(!playerRequests.autoSprint, '...and the charge stops after a moment')
  becomeHuman()
  stop()
}

console.log(failed ? `${failed} FAILED` : 'all animal checks passed')
process.exit(failed ? 1 : 0)
