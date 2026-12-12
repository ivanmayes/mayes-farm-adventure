/**
 * Headless check of Egg Raid (src/games/eggs/) on the real farm data: the spots
 * (ring, rocks, nests clear of everything), the snake climbing the hay bale steps up
 * to the nest boxes and hiding under it on the real physics, the rules one at a
 * time, the three levels with their own bests, and whole rounds played by a
 * sharp bot and a kid-speed bot on every level.
 *   npm run check:eggs
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
;(globalThis as unknown as { location: unknown }).location ??= { hash: '', search: '' }

const { decodeHeights, sampleHeight, slopeDegrees } = await import('../src/terrain/heightmap.ts')
const { prepareWater, waterLevelAt } = await import('../src/world/water.ts')
const { stretchBluffs } = await import('../src/world/bluffStretch.ts')
const { levelBuildingPads } = await import('../src/world/pads.ts')
const { buildStaticColliders } = await import('../src/physics/colliders.ts')
const { treeSpots } = await import('../src/scene/Trees.tsx')
const { bluffRocks } = await import('../src/scene/Bluffs.tsx')
const { PlayerMotor } = await import('../src/player/motor.ts')
const { ANIMALS } = await import('../src/animals/animals.ts')
const { registerCatalog } = await import('../src/games/catalog.ts')
const A = await import('../src/games/activities.ts')
const { placeById } = await import('../src/world/places.ts')
const E = await import('../src/games/eggs/rules.ts')
const { eggSpots } = await import('../src/games/eggs/spots.ts')
const { eggBales } = await import('../src/games/eggs/shelf.ts')
const { eggRaid, EGG_DIFFICULTY } = await import('../src/games/eggs/eggs.ts')
const { snakeLook, SNAKE_LENGTH } = await import('../src/animals/snakeModel.ts')
const { BELLY_MAX, BALES, BALE_OUT_X, BALE_TOP_X, NEST_TOP_GAP, COOP, DEN, EGG_ID, LEVELS, LEVEL_ORDER, ROUND, REACH, START, GRASS, EggSession, coopToWorld, worldToCoop, starsFor } = E
type LevelId = import('../src/games/eggs/rules.ts').LevelId
type SnakeIn = import('../src/games/eggs/rules.ts').SnakeIn
type MotorInput = import('../src/player/motor.ts').MotorInput

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) } as Parameters<typeof sampleHeight>[0]
hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
const trees = treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
buildStaticColliders(R, world, hm)
world.step()

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const dt = 1 / 60
const spots = eggSpots(hm)

// ---- The spots ----
check(slopeDegrees(hm, START.x, START.z) < 8, `the start ring is on gentle ground (${slopeDegrees(hm, START.x, START.z).toFixed(1)} deg)`)
check(Math.hypot(START.x - DEN.x, START.z - DEN.z) > DEN.r + START.radius + 0.5, 'the ring is clear of the rocks (starting does not bank anything)')
check(placeById('snake-den')?.game?.status === 'ready' && Math.hypot(placeById('snake-den')!.at[0] - DEN.x, placeById('snake-den')!.at[1] - DEN.z) < 1, "the map's snake rocks marker is on the den")
/** Anything solid (not the ground) overlapping a small ball here? */
function blocked(x: number, y: number, z: number, r = 0.1) {
  let hit = ''
  world.intersectionsWithShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(r), (c) => {
    if (c.shapeType() === R.ShapeType.HeightField) return true
    hit = R.ShapeType[c.shapeType()]
    return false
  })
  return hit
}
const allTrees = trees
spots.nests.forEach((p, i) => {
  const n = E.GROUND_NESTS[i]
  const t = Math.min(...allTrees.map((tr) => Math.hypot(tr.x - p.x, tr.z - p.z)))
  check(!blocked(p.x, p.y + 0.15, p.z, 0.18) && slopeDegrees(hm, p.x, p.z) < 18 && waterLevelAt(p.x, p.z) < p.y - 0.1 && t > 0.9,
    `nest by ${n.name}: clear, dry, ${slopeDegrees(hm, p.x, p.z).toFixed(0)} deg, nearest trunk ${t.toFixed(1)} m`)
  check(Math.hypot(p.x - START.x, p.z - START.z) < E.LEAVE_RADIUS - 5, `  ...and inside the game area (${Math.hypot(p.x - START.x, p.z - START.z).toFixed(0)} m from the ring)`)
})
check(spots.boxes.length === 3 && spots.boxes.every((p) => p.y - spots.floorY > 0.7 && p.y - spots.floorY < 1.1), `the coop's three nest boxes are ${(spots.boxes[0].y - spots.floorY).toFixed(2)} m up`)
const clutchEggs = E.GROUND_NESTS.reduce((n, g) => n + (g.clutch ?? 1), 0)
check(spots.ground.length === clutchEggs && E.GROUND_NESTS.some((g) => (g.clutch ?? 1) >= 3), `${E.GROUND_NESTS.length} nests out in the yard hold ${clutchEggs} eggs (clutches included)`)
{
  const near = E.GROUND_NESTS.filter((g, i) => Math.hypot(spots.nests[i].x - DEN.x, spots.nests[i].z - DEN.z) < 20).length
  check(near >= 2, `${near} yard nests within 20 m of the rocks (quick trips away from the hens)`)
}
const [plankFootX, plankFootZ] = coopToWorld(BALE_OUT_X + 0.45, BALES.z)
check(!blocked(plankFootX, sampleHeight(hm, plankFootX, plankFootZ) + 0.2, plankFootZ, 0.15) && slopeDegrees(hm, plankFootX, plankFootZ) < 12, 'the ground in front of the hay bales is clear')
{
  const [bale] = eggBales(hm)
  const rise = bale.top - sampleHeight(hm, plankFootX, plankFootZ)
  check(rise > 0.15 && rise < 0.42, `one easy hop up onto the bales (${rise.toFixed(2)} m)`)
  const egg = Math.min(...spots.boxes.map((b) => b.y))
  check(egg - bale.top >= NEST_TOP_GAP - 1e-6 && egg - bale.top < REACH.dy - 0.1, `...whose top is just under the nest eggs (${(egg - bale.top).toFixed(2)} m below)`)
  const [sx, sz] = coopToWorld(BALE_TOP_X, BALES.z)
  check(!blocked(sx, bale.top + 0.2, sz, 0.12), '...with room on top for a snake under the nest-box lid')
}

// ---- The snake on the real physics: up the hay bales to the nest boxes, and under the coop ----
const none: MotorInput = { wishX: 0, wishZ: 0, up: false, down: false, sprint: false, jump: false, toggleFly: false, analog: false }
const at = (x: number, z: number) => new THREE.Vector3(x, sampleHeight(hm, x, z) + 0.05, z)
const m = new PlayerMotor(R, world, hm, at(START.x, START.z))
m.setBody(ANIMALS.snake.body)
const run = (secs: number, inp: Partial<MotorInput> = {}) => { for (let i = 0; i < Math.round(secs * 60); i++) { m.step(dt, { ...none, ...inp }); world.step() } }
const along = (lx: number, lz: number) => { const [x0, z0] = coopToWorld(0, 0), [x1, z1] = coopToWorld(lx, lz); const d = Math.hypot(x1 - x0, z1 - z0); return { wishX: (x1 - x0) / d, wishZ: (z1 - z0) / d } }
const reachTop = { x: 0, y: 0, z: 0 }
{
  m.teleport(at(plankFootX, plankFootZ)); run(0.4)
  // Onto the bales, towards the coop (-x).
  for (let i = 0; i < 240; i++) { run(1 / 60, along(-1, 0)) }
  const [lx, lz] = worldToCoop(m.pos.x, m.pos.z)
  Object.assign(reachTop, { x: m.pos.x, y: m.pos.y, z: m.pos.z })
  check(m.pos.y > eggBales(hm)[0].top - 0.1 && lx < BALE_TOP_X + 0.2, `the snake climbs the hay bales to the nest boxes (feet ${(m.pos.y - spots.floorY).toFixed(2)} m up, lx ${lx.toFixed(2)}, lz ${lz.toFixed(2)})`)
  const d = spots.boxes.map((b) => Math.hypot(b.x - m.pos.x, b.z - m.pos.z))
  const dy = spots.boxes.map((b) => Math.abs(b.y - m.pos.y))
  check(d[1] < REACH.r && Math.max(...d) < REACH.strike && Math.max(...dy) < REACH.dy, `...where the middle egg is in reach and the others a strike away (${d.map((x) => x.toFixed(2)).join(', ')} m; up/down ${Math.max(...dy).toFixed(2)})`)
  // Along the top of the bales: right up to each end box.
  for (const [dir, box] of [[-1, 0], [1, 2]] as const) {
    m.teleport(new THREE.Vector3(reachTop.x, reachTop.y + 0.02, reachTop.z)); run(0.2)
    let best = 9
    for (let i = 0; i < 40; i++) {
      run(1 / 60, along(-0.4, dir))
      if (m.pos.y > reachTop.y - 0.1) best = Math.min(best, Math.hypot(spots.boxes[box].x - m.pos.x, spots.boxes[box].z - m.pos.z))
    }
    check(best < REACH.r, `...slither along the bales and box ${box + 1}'s egg is in reach (${best.toFixed(2)} m)`)
  }
  m.teleport(new THREE.Vector3(reachTop.x, reachTop.y + 0.02, reachTop.z))
  run(1.5)
  const [lx2] = worldToCoop(m.pos.x, m.pos.z)
  check(m.pos.y > reachTop.y - 0.1 && lx2 < BALE_TOP_X + 0.3, '...and can stay there (no sliding off)')
  // Off the side, down to the ground.
  run(1, along(0, 1))
  check(m.pos.y < spots.floorY + 0.3, '...and drops off the side to the ground')
  // Under the coop: there's room between the posts, and you stay low.
  const [ux, uz] = coopToWorld(0.3, 0.2)
  m.teleport(new THREE.Vector3(ux, sampleHeight(hm, ux, uz) + 0.05, uz)); run(1)
  check(m.pos.y < spots.floorY + 0.3, `there's room under the coop to hide (${(m.pos.y - spots.floorY).toFixed(2)} m)`)
  check(E.underCoop(m.pos.x, m.pos.y, m.pos.z, spots.floorY), '...and the rules know you are under it')
  // And you can slither out from under it.
  run(1.2, along(0, 1))
  check(!E.underCoop(m.pos.x, m.pos.y, m.pos.z, spots.floorY), '...and slither out again')
}

// ---- Rules, one at a time ----
const snake = (x: number, z: number, extra: Partial<SnakeIn> = {}): SnakeIn => ({ x, y: sampleHeight(hm, x, z), z, coiled: false, striking: false, sensing: false, ...extra })
{
  const s = new EggSession('rat', 1, spots)
  const e = s.eggs.find((x) => x.alive && x.nest < spots.boxes.length)!
  s.tick(dt, 1, { ...snake(e.x, e.z), y: e.y - 0.05 })
  check(s.belly.length === 1 && !e.alive, 'touching an egg swallows it')
  check(s.speedFactor() < 1 && Math.abs(s.speedFactor() - (1 - E.BELLY_SLOW)) < 1e-6, `a lump slows you (${(s.speedFactor() * 100).toFixed(0)}%)`)
  const e2 = s.eggs.find((x) => x.alive && x.kind !== 'rotten' && x.kind !== 'gold' && x !== e)!
  s.tick(dt, 1, { ...snake(e2.x + 0.7, e2.z), y: e2.y })
  check(e2.alive, 'an egg 0.7 m away is out of reach...')
  s.tick(dt, 1, { ...snake(e2.x + 0.7, e2.z), y: e2.y, striking: true })
  check(!e2.alive, '...but a strike reaches it')
  const pts = s.bellyPoints
  s.tick(dt, 2, snake(DEN.x, DEN.z))
  check(s.belly.length === 0 && s.score === pts && s.banked === 2, `back at the rocks the eggs bank (+${pts})`)
}
{
  const s = new EggSession('rat', 2, spots)
  for (const k of ['white', 'white', 'white', 'white', 'white'] as const) { s.belly.push(k); s.bellyAge.push(0) }
  const e = s.eggs.find((x) => x.alive)!
  s.tick(dt, 1, { ...snake(e.x, e.z), y: e.y })
  check(e.alive && s.events.some((x) => x.kind === 'full'), `a full belly (${BELLY_MAX}) can't take more`)
}
{
  const s = new EggSession('rat', 3, spots)
  const rotten = s.eggs.find((x) => x.kind === 'rotten')!
  s.tick(dt, 1, { ...snake(rotten.x, rotten.z), y: rotten.y })
  check(s.slow > 0 && s.belly.length === 0 && s.speedFactor() < 0.6, 'a rotten egg makes you slow and is worth nothing')
}
{
  const s = new EggSession('rat', 4, spots)
  s.tick(dt, E.GOLD_AT[0], snake(START.x, START.z))
  const g = s.eggs.find((x) => x.kind === 'gold' && x.alive)
  check(!!g && s.events.some((x) => x.kind === 'gold'), `a golden egg turns up at ${E.GOLD_AT[0]} s`)
  if (g) {
    s.tick(dt, E.GOLD_AT[0] + 1, { ...snake(g.x, g.z), y: g.y })
    check(s.flee > 0 && s.chickens.every((c) => c.mode === 'flee'), 'eating it makes every chicken run')
    check(s.bellyPoints === 3, 'and it is worth 3')
  }
}
/** A hen standing right by the snake, alert time already passed. */
function henNextTo(level: LevelId, seed: number, extra: Partial<SnakeIn> = {}) {
  const s = new EggSession(level, seed, spots)
  const h = s.chickens[0]
  const p = snake(h.x + 3, h.z, extra)
  h.heading = Math.PI / 2 // looking at the snake (+x)
  for (let i = 0; i < 4; i++) { s.belly.push('brown'); s.bellyAge.push(1) }
  return { s, h, p }
}
{
  const { s, h, p } = henNextTo('rat', 5)
  let t = 0
  while (t < 4 && !s.events.some((x) => x.kind === 'peck')) { s.tick(dt, 10 + t, p); t += dt }
  const alertAt = s.events.findIndex((x) => x.kind === 'alert')
  check(alertAt >= 0, 'a hen that sees you raises the alarm')
  check(s.pecks === 1 && s.belly.length === 3, `then chases and pecks: one egg lost (${t.toFixed(1)} s from spotting to peck)`)
  check(t > E.HEN.alert, `there's a warning before the chase (${E.HEN.alert} s)`)
  const pk = s.events.find((x) => x.kind === 'peck') as { chicken: number } | undefined
  check(!!pk && s.chickens[pk.chicken].mode === 'rest', 'and then the hen backs off')
  void h
}
{
  const { s, p } = henNextTo('hatchling', 6)
  for (let t = 0; t < 4; t += dt) s.tick(dt, 10 + t, { ...p, x: s.chickens[0].x + 0.3 })
  check(s.pecks === 0 && s.belly.length === 4, 'Hatchling: hens never chase or peck')
}
{
  // Coiled in long grass: invisible even close up.
  const g = GRASS[0]
  const s = new EggSession('rat', 7, spots)
  const h = s.chickens[0]
  h.x = g.x + 1.8; h.z = g.z; h.homeX = h.x; h.homeZ = h.z
  const p = snake(g.x, g.z, { coiled: true })
  for (let t = 0; t < 3; t += dt) s.tick(dt, 10 + t, p)
  check(s.pecks === 0 && h.mode !== 'chase', 'coiled in the long grass, a hen 1.8 m away walks right past')
  const p2 = snake(g.x + 10, g.z + 10, { coiled: false })
  check(!s.hidden(p2, 3) && s.hidden({ ...p2, coiled: true }, 3), 'out in the open a coiled snake still hides beyond 2.5 m')
}
{
  const s = new EggSession('king', 8, spots)
  const r = s.chickens.find((c) => c.kind === 'rooster')!
  for (let i = 0; i < 3; i++) { s.belly.push('white'); s.bellyAge.push(1) }
  const p = snake(r.x + 2, r.z)
  for (let t = 0; t < 5 && !s.events.some((x) => x.kind === 'chasedHome'); t += dt) s.tick(dt, 10 + t, p)
  check(s.events.some((x) => x.kind === 'chasedHome') && s.belly.length === 0 && s.lost === 3, 'King: the rooster runs you home and you lose the lot')
}
{
  const s = new EggSession('rat', 9, spots)
  const before = s.eggs.filter((e) => e.alive && e.nest < spots.boxes.length).length
  for (let t = 0; t < LEVELS.rat.layEvery + 0.1; t += dt) s.tick(dt, t, snake(START.x, START.z))
  const after = s.eggs.filter((e) => e.alive && e.nest < spots.boxes.length).length
  check(after === before + 1 && s.events.some((x) => x.kind === 'lay'), `the hens lay a new egg in the boxes every ${LEVELS.rat.layEvery} s`)
}
{
  // Behind a hen: she doesn't see you, and slipping right past her is Sneaky!
  const { s, h } = henNextTo('rat', 12)
  h.heading = -Math.PI / 2 // looking away (-x)
  const p = snake(h.x + 4, h.z)
  for (let t = 0; t < 1; t += dt) { h.heading = -Math.PI / 2; s.tick(dt, 10 + t, p) }
  check(h.mode === 'roam', 'a hen looking the other way does not see you')
  const near = snake(h.x + 1.8, h.z)
  for (let t = 0; t < 0.2; t += dt) { h.heading = -Math.PI / 2; s.tick(dt, 11 + t, near) }
  check(s.sneaky === 1 && s.events.some((x) => x.kind === 'sneaky'), 'sliding right behind her is Sneaky!')
  const face = new EggSession('rat', 12, spots)
  const f = face.chickens[0]
  for (let t = 0; t < 0.3; t += dt) { f.heading = -Math.PI / 2; face.tick(dt, 10 + t, snake(f.x + 0.6, f.z)) }
  check(f.mode !== 'roam', '...but this close she feels you anyway')
}
{
  // The mission: bank 3 without a peck (Rat snake) gives a bonus once.
  const s = new EggSession('rat', 13, spots)
  for (const k of ['white', 'brown'] as const) { s.belly.push(k); s.bellyAge.push(1) }
  s.tick(dt, 5, snake(DEN.x, DEN.z))
  check(!s.mission.done && s.mission.have === 2 && s.score === 2, 'mission: 2 of 3 banked')
  s.events.length = 0
  s.belly.push('white'); s.bellyAge.push(1)
  s.tick(dt, 6, snake(DEN.x, DEN.z))
  check(s.mission.done && s.score === 3 + E.MISSION.rat.bonus && s.events.some((x) => x.kind === 'mission'), `mission done: +${E.MISSION.rat.bonus} bonus`)
  const t2 = new EggSession('rat', 14, spots)
  t2.belly.push('white'); t2.bellyAge.push(1)
  t2.tick(dt, 5, snake(DEN.x, DEN.z))
  const h = t2.chickens[0]
  const pk = snake(h.x + 0.3, h.z)
  for (let t = 0; t < 2 && t2.pecks === 0; t += dt) t2.tick(dt, 10 + t, pk)
  check(t2.pecks === 1 && t2.mission.have === 0, 'a peck starts the mission count again')
}
for (const lv of LEVEL_ORDER) {
  const s = new EggSession(lv, 10, spots)
  check(s.chickens.filter((c) => c.kind === 'hen').length === LEVELS[lv].hens && s.chickens.some((c) => c.kind === 'rooster') === LEVELS[lv].rooster, `${LEVELS[lv].name}: ${LEVELS[lv].hens} hens${LEVELS[lv].rooster ? ' and the rooster' : ''}`)
}

// ---- Bots play whole rounds ----
interface Bot { name: string; speed: number; sprint: number; react: number; bankAt: number | Record<LevelId, number>; hide: boolean; only?: 'boxes' | 'yard' }
const BOTS: Bot[] = [
  { name: 'bot', speed: 2.8, sprint: 5.5, react: 0.2, bankAt: { hatchling: 4, rat: 2, king: 3 }, hide: true },
  { name: 'kid', speed: 2.2, sprint: 3.6, react: 1.0, bankAt: 2, hide: false },
]
// The bale steps: in front of them, and where a snake ends up on top (from the physics run above).
const [rampFootX, rampFootZ] = coopToWorld(BALE_OUT_X + 0.3, BALES.z)
const [rampTopX, rampTopZ] = [reachTop.x, reachTop.z]
const PLANK_LEN = Math.hypot(rampFootX - rampTopX, rampFootZ - rampTopZ) + BALES.h
function playRound(lv: LevelId, bot: Bot, seed: number) {
  const s = new EggSession(lv, seed, spots)
  const p = snake(START.x, START.z)
  // The sharp bot knows when to cash in: often when hens chase, a big belly when they don't.
  const bankAt = typeof bot.bankAt === 'number' ? bot.bankAt : bot.bankAt[lv]
  let onShelf = false, chasedFor = 0, route: { x: number; z: number; shelf?: boolean }[] = []
  let target: typeof s.eggs[0] | null = null, plan: unknown = null
  for (let t = 0; t < ROUND; t += dt) {
    const chased = s.chickens.some((c) => (c.mode === 'chase' || c.mode === 'alert') && Math.hypot(c.x - p.x, c.z - p.z) < 10)
    chasedFor = chased ? chasedFor + dt : 0
    const scared = chasedFor > bot.react
    const k = s.speedFactor()
    let speed = (scared ? bot.sprint : bot.speed) * k
    // Where to: home when the belly says so (or a hen's after you), else the nearest egg.
    // Once it has turned for home with eggs it keeps going (no dithering when a hen looks up).
    const goHome = (plan === 'home' && s.belly.length > 0) || s.belly.length >= bankAt || (scared && s.belly.length > 0) || (ROUND - t < 20 && s.belly.length > 0)
    // Plan only when the goal changes, so the route doesn't flip-flop at the ramp foot.
    const goal = goHome ? 'home' : target && target.alive ? target : null
    if (goal !== plan || route.length === 0) {
      plan = goal
      if (goHome) { onShelf = false; route = [{ x: DEN.x, z: DEN.z }] }
      else {
        let best: { e: typeof s.eggs[0]; d: number } | null = null
        for (const e of s.eggs) {
          if (!e.alive || e.kind === 'rotten') continue
          const box = e.nest < spots.boxes.length
          if ((bot.only === 'boxes' && !box) || (bot.only === 'yard' && box)) continue
          const d = box && !onShelf ? Math.hypot(rampFootX - p.x, rampFootZ - p.z) + PLANK_LEN
            : !box && onShelf ? 1 + Math.hypot(e.x - p.x, e.z - p.z) : Math.hypot(e.x - p.x, e.z - p.z)
          if (!best || d < best.d) best = { e, d }
        }
        target = best?.e ?? null
        plan = target
        // Nothing to eat right now: take home what you have, or wait where you are for the hens to lay.
        if (!target) { if (s.belly.length) { onShelf = false; route = [{ x: DEN.x, z: DEN.z }] } else route = [] }
        else if (target.nest < spots.boxes.length) route = onShelf ? [] : [{ x: rampFootX, z: rampFootZ }, { x: rampTopX, z: rampTopZ, shelf: true }]
        else { onShelf = false; route = [{ x: target.x, z: target.z }] }
      }
    }
    // A hiding bot coils in grass when a hen is on it and it's in cover.
    p.coiled = bot.hide && scared && E.inGrass(p.x, p.z)
    if (p.coiled) speed = 0
    const w = route[0]
    if (w && speed > 0) {
      const dx = w.x - p.x, dz = w.z - p.z, d = Math.hypot(dx, dz)
      const step = Math.min(d, speed * dt)
      if (d > 1e-6) { p.x += (dx / d) * step; p.z += (dz / d) * step }
      if (d < 0.05) { if (w.shelf) onShelf = true; route.shift(); if (route.length === 0 && plan === 'home') route = [{ x: DEN.x, z: DEN.z }] }
    }
    // On top of the bales: strike at a box egg (they're behind the nest boxes' front lip).
    p.striking = onShelf && !!target && target.alive && target.nest < spots.boxes.length
    if (onShelf && (!target || !target.alive || target.nest >= spots.boxes.length) && !goHome) route = []
    p.y = onShelf ? reachTop.y : sampleHeight(hm, p.x, p.z)
    s.tick(dt, t, p)
    // What the game does to you: a peck knocks you back off the shelf, the rooster runs you home.
    for (const ev of s.events) {
      if (ev.kind === 'peck') { const a = Math.atan2(p.x - ev.fromX, p.z - ev.fromZ); p.x += Math.sin(a) * 1.4; p.z += Math.cos(a) * 1.4; onShelf = false; route = [] }
      if (ev.kind === 'chasedHome') { p.x = DEN.x; p.z = DEN.z; onShelf = false; route = [] }
    }
    s.events.length = 0
  }
  return s
}
const table: string[] = []
for (const lv of LEVEL_ORDER) {
  for (const bot of BOTS) {
    const scores: number[] = [], pecks: number[] = []
    for (let seed = 1; seed <= 5; seed++) { const s = playRound(lv, bot, seed); scores.push(s.score); pecks.push(s.pecks) }
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length
    table.push(`${LEVELS[lv].name.padEnd(17)} ${bot.name.padEnd(4)} scores ${scores.join(', ').padEnd(22)} mean ${mean.toFixed(1).padStart(5)}  stars ${starsFor(lv, Math.round(mean))}  pecks ${pecks.join(',')}`)
    if (bot.name === 'bot') check(starsFor(lv, Math.round(mean)) >= 2, `${LEVELS[lv].name}: the sharp bot gets two stars or more (mean ${mean.toFixed(1)})`)
    else check(lv === 'king' || starsFor(lv, Math.round(mean)) >= 1, `${LEVELS[lv].name}: the kid-speed bot ${lv === 'king' ? 'plays' : 'gets a star'} (mean ${mean.toFixed(1)})`)
    if (lv === 'hatchling' && bot.name === 'kid') check(Math.min(...scores) >= LEVELS.hatchling.stars[0], 'Hatchling: the kid gets a star every round')
  }
}
console.log('\n' + table.join('\n') + '\n')
// Two ways to win: raiding only the nest boxes, or only the nests out in the yard, both earn stars.
for (const only of ['boxes', 'yard'] as const) {
  for (const lv of ['hatchling', 'rat'] as const) {
    const bot = { ...BOTS[0], only }
    let sum = 0
    for (let seed = 1; seed <= 5; seed++) sum += playRound(lv, bot, seed).score
    const mean = sum / 5
    check(starsFor(lv, Math.round(mean)) >= 2, `${LEVELS[lv].name}: only the ${only === 'boxes' ? 'nest boxes' : 'yard nests'} still gets two stars (mean ${mean.toFixed(1)})`)
  }
}
{
  let sharp = 0, kid = 0
  for (let seed = 1; seed <= 5; seed++) { sharp += playRound('rat', BOTS[0], seed).score; kid += playRound('rat', BOTS[1], seed).score }
  check(sharp > kid + 5, `skill shows: the sharp bot beats the kid on Rat snake (${sharp} vs ${kid} over 5 rounds)`)
}

// ---- The activity: start card, levels, bests ----
const offCatalog = registerCatalog(hm)
check(A.listActivities().some((a) => a.id === EGG_ID), 'Egg Raid is registered')
const spec = A.listActivities().find((a) => a.id === EGG_ID)!
check(spec.difficulty === EGG_DIFFICULTY && EGG_DIFFICULTY.levels.map((l) => l.id).join() === 'hatchling,rat,king', 'three levels, easiest first')
function playActivity(level: LevelId, eggs: number) {
  EGG_DIFFICULTY.set(level)
  eggRaid.testSnake = snake(START.x, START.z)
  A.startActivity(EGG_ID)
  for (let t = 0; t < 4; t += dt) A.tickActivities(dt)
  const s = eggRaid.session!
  for (let i = 0; i < eggs; i++) { s.belly.push('white'); s.bellyAge.push(0) }
  Object.assign(eggRaid.testSnake, { x: DEN.x, z: DEN.z })
  A.tickActivities(dt)
  const grew = snakeLook.length
  for (let t = 0; t < ROUND + 1; t += 0.25) A.tickActivities(0.25)
  eggRaid.testSnake = null
  return { grew, result: A.useActivityHud.getState().result }
}
{
  const a = playActivity('rat', 6)
  check(a.result?.value === 6 + E.MISSION.rat.bonus && a.result.level === 'rat' && a.result.completed, `a round banks its eggs as the score, with the mission bonus (${a.result?.value}) on Rat snake`)
  check(a.grew > SNAKE_LENGTH, `banking makes the snake longer (${a.grew.toFixed(2)} m)`)
  check(snakeLook.length === SNAKE_LENGTH && snakeLook.bulges.length === 0, 'and it goes back to normal after the round')
  const b2 = playActivity('hatchling', 2)
  check(b2.result?.level === 'hatchling' && A.bestFor(EGG_ID, 'hatchling') === 2 && A.bestFor(EGG_ID, 'rat') === 8, 'bests are kept per level (Hatchling 2, Rat snake 8)')
}
offCatalog()

console.log(failed ? `\n${failed} check(s) FAILED` : '\nall egg raid checks passed')
process.exit(failed ? 1 : 0)
