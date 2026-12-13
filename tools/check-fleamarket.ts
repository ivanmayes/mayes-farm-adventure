/**
 * Headless check of Moomoo's Flea Market (src/games/fleamarket/): the rules one at a time,
 * every shipped room (in bounds, no overlaps, par re-proved by the solver, and won in exactly
 * par slides by a bot that walks Moomoo and presses her real moves), coins, the spot by the
 * workshop, and whole Market Days in the activity framework.
 *   npm run check:fleamarket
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

const R = await import('../src/games/fleamarket/rules.ts')
const { ROOMS } = await import('../src/games/fleamarket/levels.ts')
const { RING, cellWorld, SHOP } = await import('../src/games/fleamarket/board.ts')
const { flea } = await import('../src/games/fleamarket/state.ts')
const F = await import('../src/games/fleamarket/flea.ts')
const A = await import('../src/games/activities.ts')
const { frameInput } = await import('../src/controls/frameInput.ts')
const { placeById } = await import('../src/world/places.ts')
const { WORKSHOP } = await import('../src/world/bigBuildings.ts')
const { FleaSession, SHAPES, solve, orderCoins, orderStars, mooStart } = R
const { botMove, botPlay, makeMove } = await import('../src/games/fleamarket/bot.ts')
type Room = import('../src/games/fleamarket/rules.ts').Room

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }

// ---- Rules, one at a time ----
const tiny = (pieces: Room['pieces'], W = 5, H = 5, door: [number, number] = [1, 3]): Room => ({ W, H, door, par: 0, pieces })
{
  // Treasure at the back, a crate in the middle; Moomoo starts at the door, middle row.
  const s = new FleaSession(tiny([{ s: 'box', n: 'Radio', x: 4, y: 0 }, { s: 'box', n: 'Crate', x: 2, y: 2 }]))
  check(s.moo.x === 0 && s.moo.y === 2, `Moomoo starts by the door, middle row (${s.moo.x},${s.moo.y})`)
  s.step(1, 0)
  check(s.moo.x === 1 && s.moves === 0, 'walking to a free square is not a move')
  s.step(1, 0)
  check(s.pieces[1].x === 3 && s.moo.x === 2 && s.moves === 1, 'walking into a crate pushes it one square: 1 move')
  s.step(1, 0)
  check(s.pieces[1].x === 4 && s.moves === 2, 'and again')
  s.events.length = 0
  s.step(1, 0)
  check(s.pieces[1].x === 4 && s.moves === 2 && s.events.some((e) => e.kind === 'bonk'), 'against the wall it bonks: no move, a bonk')
  s.undo()
  check(s.pieces[1].x === 3 && s.moo.x === 2 && s.moves === 1, 'undo puts the crate, Moomoo and the moves back')
  // Pull: face the crate, grab, walk away.
  s.toggleGrab()
  check(s.grab === 1, 'grab latches the crate she faces')
  s.step(-1, 0)
  check(s.pieces[1].x === 2 && s.moo.x === 1 && s.moves === 2, 'walking away while holding pulls it')
  s.step(0, 1)
  check(s.pieces[1].y === 3 && s.moo.y === 3 && s.moves === 3, 'walking sideways while holding scoots it along')
  s.toggleGrab()
  s.step(0, -1)
  check(s.pieces[1].y === 3 && s.moo.y === 2, 'let go: walking away leaves it')
  // Hands out: the next piece she steps toward is held, not pushed.
  const s2 = new FleaSession(tiny([{ s: 'box', n: 'Radio', x: 4, y: 0 }, { s: 'box', n: 'Crate', x: 2, y: 2 }]))
  s2.step(0, -1) // face up at (0,1): nothing ahead
  s2.toggleGrab()
  check(s2.hands && s2.grab < 0, 'grab with nothing in front: hands out')
  s2.step(0, 1); s2.step(1, 0)
  check(s2.moo.x === 1 && s2.moo.y === 2 && s2.hands, 'hands out, walking still walks')
  s2.step(1, 0)
  check(s2.grab === 1 && s2.pieces[1].x === 2 && s2.moves === 0, 'stepping toward a piece with hands out holds it instead of pushing')
  // Holding one piece, reaching toward another moves her grip.
  const s3 = new FleaSession(tiny([{ s: 'box', n: 'Radio', x: 4, y: 0 }, { s: 'box', n: 'Crate', x: 1, y: 2 }, { s: 'box', n: 'Lamp', x: 0, y: 3 }]))
  s3.toggleGrab()
  check(s3.grab === 1, 'grab the crate in front')
  s3.step(0, 1)
  check(s3.grab === 2 && s3.moo.y === 2 && s3.moves === 0, 'stepping toward the lamp beside her moves her grip to it, nothing slides')
}
{
  // Selling: the treasure leaves only when pushed left from column 0 in the door rows.
  const s = new FleaSession(tiny([{ s: 'box', n: 'Radio', x: 1, y: 2 }, { s: 'shelf', n: 'Shelf', x: 4, y: 0 }]))
  // Moomoo starts at (0,2)? The radio blocks (1,2); she starts on the door's nearest free square.
  const st = mooStart(s.room)
  check(st.x === 0, 'start square is in column 0')
  s.moo.x = 2; s.moo.y = 2
  s.step(-1, 0)
  check(s.pieces[0].x === 0 && !s.sold, 'pushing the radio to column 0')
  s.step(-1, 0)
  check(s.sold && s.pieces[0].gone && s.moves === 2, 'pushing it again in a door row sells it')
  check(s.events.some((e) => e.kind === 'sold'), 'a sold event')
  const t = new FleaSession(tiny([{ s: 'box', n: 'Radio', x: 1, y: 0 }]))
  t.moo.x = 2; t.moo.y = 0
  t.step(-1, 0); t.events.length = 0; t.step(-1, 0)
  check(!t.sold && t.pieces[0].x === 0 && t.events.some((e) => e.kind === 'bonk'), 'outside the door rows the wall stops it (bonk)')
}
check(orderCoins(9, 9) === 100 && orderCoins(19, 9) === 80 && orderCoins(49, 9) === 40 && orderCoins(200, 9) === 40, 'coins: 100 at par, 2 less per move over, never under 40')
check(orderStars(9, 9) === 3 && orderStars(13, 9) === 2 && orderStars(14, 9) === 1, 'stars: par 3, half again 2, else 1')

// ---- Every shipped room ----
for (const lv of ['little', 'normal', 'pro'] as const) {
  const rooms = ROOMS[lv]
  check(rooms.length === 8, `${lv}: 8 rooms`)
  const pars: number[] = []
  let bad = ''
  for (const [k, room] of rooms.entries()) {
    const occ = new Set<number>()
    let ok = true
    for (const p of room.pieces) for (const [a, b] of SHAPES[p.s]) {
      const x = p.x + a, y = p.y + b
      if (x < 0 || y < 0 || x >= room.W || y >= room.H || occ.has(y * room.W + x)) ok = false
      occ.add(y * room.W + x)
    }
    if (!ok || room.W * room.H - occ.size < 3) { bad += ` #${k} overlaps or too full`; continue }
    const t0 = performance.now()
    const sol = solve(room, room.pieces, mooStart(room), 3_000_000)
    const ms = performance.now() - t0
    if (!sol || sol.par !== room.par) { bad += ` #${k} solver says ${sol?.par ?? 'no way'} not ${room.par}`; continue }
    const s = new FleaSession(room)
    if (!sol.moves.every((mv) => makeMove(s, mv)) || !s.sold || s.moves !== room.par) bad += ` #${k} bot sold in ${s.moves} (${s.sold ? 'sold' : 'stuck'})`
    pars.push(room.par)
    if (ms > 4000) console.log(`     (${lv} #${k} took ${(ms / 1000).toFixed(1)} s to solve)`)
  }
  check(!bad, `${lv}: every room is in bounds, its par is right and the bot sells it in par slides (pars ${pars.join(' ')})${bad}`)
}
check(ROOMS.little[0].W === 5 && ROOMS.normal[0].W === 6 && ROOMS.pro[0].W === 7, 'boards: Little 5 wide, Normal 6, Pro 7')
check(ROOMS.pro.some((r) => r.pieces.some((p) => p.s === 'piano')), 'Pro rooms have the piano')
check(ROOMS.normal.some((r) => r.pieces.some((p) => p.s === 'sofaL' || p.s === 'sofaJ')), 'Normal rooms have corner sofas')

// ---- The spot ----
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) } as Parameters<typeof sampleHeight>[0]
hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)
check(slopeDegrees(hm, RING.x, RING.z) < 6, `the start ring is on flat ground (${slopeDegrees(hm, RING.x, RING.z).toFixed(1)} deg)`)
{
  // The ring is outside the door, and every board fits inside the workshop's walls.
  const c = Math.cos(SHOP.rot), s = Math.sin(SHOP.rot)
  const local = (x: number, z: number) => ({ u: (x - SHOP.x) * c - (z - SHOP.z) * s, v: (x - SHOP.x) * s + (z - SHOP.z) * c })
  const r = local(RING.x, RING.z)
  check(r.v > WORKSHOP.length / 2 + RING.radius && Math.abs(r.u) < WORKSHOP.door.width / 2, `the ring is just outside the roll-up door (${r.v.toFixed(1)} m out)`)
  let fits = true
  for (const lv of ['little', 'normal', 'pro'] as const) for (const room of ROOMS[lv]) for (const [x, y] of [[-0.5, -0.5], [room.W - 0.5, room.H - 0.5], [-0.5, room.H - 0.5], [room.W - 0.5, -0.5]]) {
    const w = cellWorld(room.H, x, y), l = local(w.x, w.z)
    if (Math.abs(l.u) > WORKSHOP.core / 2 - 0.2 || Math.abs(l.v) > WORKSHOP.length / 2 - 0.2) fits = false
  }
  check(fits, 'every board fits on the workshop floor')
  const door = cellWorld(5, -0.5, 2), dl = local(door.x, door.z)
  check(Math.abs(dl.u) < 0.01 && Math.abs(dl.v - (WORKSHOP.length / 2 - 0.35)) < 0.01, 'the door rows are centred on the roll-up door')
}
const place = placeById(F.FLEA_ID)
check(place?.game?.status === 'ready' && Math.hypot(place.at[0] - RING.x, place.at[1] - RING.z) < 6, "the map's marker is at the workshop door, ready")

// ---- The game in the activity framework ----
const dt = 1 / 60
const off = F.registerFleaMarket(hm)
check(F.FLEA_DIFFICULTY.levels.map((l) => l.id).join() === 'little,normal,pro', 'three levels, easiest first')
const spec = A.activitySpec(F.FLEA_ID)!
check(spec.place === F.FLEA_ID && spec.scoring === 'points', 'registered at its place, scored in coins')
const tick = (n: number) => { for (let i = 0; i < n && A.activeRun(); i++) A.tickActivities(dt, RING) }
const press = (action: string) => { frameInput.actions.add(action); tick(1); frameInput.actions.clear() }
function playDay(level: 'little' | 'normal' | 'pro') {
  F.FLEA_DIFFICULTY.set(level)
  A.openBriefing(F.FLEA_ID)
  A.confirmBriefing()
  tick(60 * 4)
  let guard = 0
  while (A.activeRun() && guard++ < 20) {
    const s = flea.session!
    if (!s.sold) botPlay(s, 3_000_000)
    tick(60 * 3)
  }
  return A.activityState().lastResult
}
const r1 = playDay('little')
check(!!r1 && r1.completed && r1.level === 'little' && r1.value === 300, `a Little Market Day at par: 3 orders, 300 coins (${r1?.value})`)
check(!flea.active && flea.session === null, 'the day is over: Moomoo puts the board away')
check(A.bestFor(F.FLEA_ID, 'little') === 300 && A.bestFor(F.FLEA_ID, 'normal') === null, 'its best is saved under Little only')
check(spec.duration === undefined, 'Little has no clock')
const r2 = playDay('normal')
check(!!r2 && r2.completed && r2.value > 300 && r2.value < 300 + 300, `a Normal day at par earns 300 plus seconds left (${r2?.value})`)
check(spec.duration === 300, 'Normal has a 5 minute clock')
check(mem.get('farm-adventure:flea:level') === 'normal', 'the level is remembered')

// Input: a tap walks one square, holding repeats, Space grabs, Z undoes, Backspace restarts.
F.FLEA_DIFFICULTY.set('little')
A.openBriefing(F.FLEA_ID)
A.confirmBriefing()
tick(60 * 4)
{
  const s = flea.session!
  // A free square next to Moomoo, and the key that walks there (moveY > 0 is up the board).
  const [dx, dy] = R.DIRS.find(([ex, ey]) => s.inside(s.moo.x + ex, s.moo.y + ey) && s.pieceAt(s.moo.x + ex, s.moo.y + ey) < 0)!
  const x0 = s.moo.x, y0 = s.moo.y
  frameInput.moveX = dx; frameInput.moveY = -dy
  tick(1)
  check(s.moo.x === x0 + dx && s.moo.y === y0 + dy && s.moves === 0, 'a tap of a direction walks Moomoo one square')
  tick(10)
  const moved = s.moo.x !== x0 + dx || s.moo.y !== y0 + dy
  frameInput.moveX = 0; frameInput.moveY = 0
  tick(1)
  check(!moved, 'no repeat before the hold time')
  frameInput.moveX = -dx; frameInput.moveY = dy
  tick(1)
  frameInput.moveX = 0; frameInput.moveY = 0
  tick(1)
  check(s.moo.x === x0 && s.moo.y === y0, 'and back')
  // Walk to the first hint and make it, then undo it with Z.
  botMove(s)
  const after = s.moves
  press('toggleWalk')
  check(s.moves === after - 1, 'Z undoes the last slide')
  press('toggleFly')
  check(!!flea.hint, 'F shows a hint on Little')
  const hint = flea.hint
  frameInput.actions.add('doubleTap'); press('toggleFly')
  check(flea.hint === hint, 'a double tap of Space (which also sends fly) does not count as a hint press')
  botMove(s)
  frameInput.letGo = true
  tick(20)
  check(s.moves > 0, 'a short press of Backspace does nothing')
  tick(40)
  frameInput.letGo = false
  tick(1)
  check(s.moves === 0 && s.moo.x === mooStart(s.room).x, 'holding Backspace starts the order again')
  // On a controller: the D-pad walks one square per press, D-pad down doesn't restart, holding B does.
  frameInput.gamepad = true
  const [ex, ey] = R.DIRS.find(([ddx, ddy]) => s.inside(s.moo.x + ddx, s.moo.y + ddy) && s.pieceAt(s.moo.x + ddx, s.moo.y + ddy) < 0)!
  const pad = ey < 0 ? 'emote1' : ey > 0 ? 'animalPicker' : ex < 0 ? 'emote2' : 'emote3'
  const sx = s.moo.x, sy = s.moo.y
  if (pad === 'animalPicker') frameInput.actions.add('lastGate')
  press(pad)
  check(s.moo.x === sx + ex && s.moo.y === sy + ey, `the D-pad walks Moomoo one square (${pad})`)
  botMove(s)
  const m1 = s.moves
  frameInput.actions.add('animalPicker'); press('lastGate')
  check(m1 > 0 && s.moves >= m1, 'D-pad down on a pad does not start the order again')
  frameInput.letGo = true // pad B held
  tick(60)
  frameInput.letGo = false
  tick(1)
  check(s.moves === 0, 'holding pad B starts the order again')
  frameInput.gamepad = false
}
A.quitActivity()
check(!A.activeRun() && !flea.active, 'R quits and the board goes away')
F.FLEA_DIFFICULTY.set('pro')
A.openBriefing(F.FLEA_ID)
A.confirmBriefing()
tick(60 * 4)
press('toggleFly')
check(flea.active && !flea.hint, 'no hint on Pro')
A.tickActivities(dt, { x: RING.x + 40, z: RING.z })
check(!A.activeRun() && !flea.active, 'walking away cancels it')
off()

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed')
if (failed) process.exitCode = 1
