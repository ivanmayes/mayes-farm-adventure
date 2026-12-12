/**
 * Headless check of the shared farm's pure parts: the room server (claims, seats, world,
 * lobbies, placings), snapshot interpolation and the room clock.
 *   npm run check:multiplayer
 */
import assert from 'node:assert/strict'
import { Room } from '../server/room.ts'
import { DNF_AFTER_S, LOBBY_ALL_IN_S, LOBBY_COUNTDOWN_S, LOBBY_JOIN_S, type ServerMsg } from '../src/net/protocol.ts'
import { SnapshotBuffer, Smoother, delayFor, lerpAngle, nlerpQuat, samplePos, samplePosCurve, type Vec3 } from '../src/net/snapshots.ts'
import { RoomClock } from '../src/net/clock.ts'

let failures = 0
function check(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok   ${name}`)
  } catch (e) {
    failures++
    console.log(`FAIL ${name}\n     ${(e as Error).message}`)
  }
}

const ORDER = ['explorer', 'cora', 'roland', 'amirah']

function makeRoom() {
  let now = 1_000_000
  const inbox = new Map<string, ServerMsg[]>()
  const ids = new Set<string>()
  const room = new Room((to, msg) => {
    for (const id of ids) {
      if ('only' in to && to.only !== id) continue
      if ('except' in to && to.except === id) continue
      inbox.get(id)!.push(msg)
    }
  }, () => now)
  const join = (id: string, want: string) => {
    ids.add(id)
    inbox.set(id, [])
    room.connect(id)
    room.handle(id, { k: 'hello', want, order: ORDER })
  }
  const last = <K extends ServerMsg['k']>(id: string, k: K) => [...inbox.get(id)!].reverse().find((m) => m.k === k) as Extract<ServerMsg, { k: K }> | undefined
  const leave = (id: string) => { ids.delete(id); room.close(id) }
  return { room, join, leave, last, inbox, tick: (ms: number) => { now += ms; room.tick() }, now: () => now }
}

check('claims: first come, a taken character falls back to the first free one', () => {
  const r = makeRoom()
  r.join('p1', 'cora')
  r.join('p2', 'cora')
  assert.equal(r.room.players.get('p1')!.character, 'cora')
  assert.equal(r.room.players.get('p2')!.character, 'explorer')
  const c = r.last('p2', 'claimed')!
  assert.equal(c.wanted, 'cora')
  assert.equal(c.character, 'explorer')
  // p2 can't switch to cora, can switch to roland.
  r.room.handle('p2', { k: 'claim', character: 'cora' })
  assert.equal(r.room.players.get('p2')!.character, 'explorer')
  r.room.handle('p2', { k: 'claim', character: 'roland' })
  assert.equal(r.room.players.get('p2')!.character, 'roland')
  // p1 leaves: cora is free again.
  r.leave('p1')
  r.room.handle('p2', { k: 'claim', character: 'cora' })
  assert.equal(r.room.players.get('p2')!.character, 'cora')
})

check('welcome tells a newcomer who is here; others hear the join', () => {
  const r = makeRoom()
  r.join('p1', 'cora')
  r.join('p2', 'roland')
  const w = r.last('p2', 'welcome')!
  assert.deepEqual(w.players.map((p) => p.id).sort(), ['p1', 'p2'])
  assert.equal(r.last('p1', 'join')!.player.id, 'p2')
  assert.equal(r.last('p2', 'join'), undefined)
})

check('states are relayed to everyone but the sender', () => {
  const r = makeRoom()
  r.join('p1', 'cora')
  r.join('p2', 'roland')
  r.room.handle('p1', { k: 'state', s: { t: 1, p: [1, 2, 3], v: [0, 0, 0], y: 0, c: 'Idle_Loop', cs: 1, m: 'foot' } })
  assert.equal(r.last('p2', 'state')!.id, 'p1')
  assert.equal(r.last('p1', 'state'), undefined)
})

check('seats: one driver per vehicle; leaving frees the seat and keeps the pose', () => {
  const r = makeRoom()
  r.join('p1', 'cora')
  r.join('p2', 'roland')
  r.room.handle('p1', { k: 'seat', vehicle: 2, take: true })
  assert.equal(r.room.seats.get(2), 'p1')
  r.room.handle('p2', { k: 'seat', vehicle: 2, take: true })
  assert.equal(r.room.seats.get(2), 'p1')
  assert.equal(r.last('p2', 'seat-denied')!.by, 'p1')
  const pose = { i: 2, p: [5, 1, 5] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number], v: [0, 0, 0] as [number, number, number], st: 0, sp: 0 }
  r.room.handle('p1', { k: 'seat', vehicle: 2, take: false, pose })
  assert.equal(r.room.seats.has(2), false)
  assert.deepEqual(r.room.parked.get(2)!.p, [5, 1, 5])
  r.room.handle('p2', { k: 'seat', vehicle: 2, take: true })
  assert.equal(r.room.seats.get(2), 'p2')
  // Dropping out frees the seat.
  r.leave('p2')
  assert.equal(r.room.seats.has(2), false)
})

check('world: last change wins and goes to everyone', () => {
  const r = makeRoom()
  r.join('p1', 'cora')
  r.join('p2', 'roland')
  r.room.handle('p1', { k: 'world', hour: 25.5, season: 'fall', weather: 'rain' })
  const w = r.last('p2', 'world')!.world
  assert.equal(w.hour, 1.5)
  assert.equal(w.season, 'fall')
  assert.equal(w.weather, 'rain')
  r.join('p3', 'amirah')
  assert.equal(r.last('p3', 'welcome')!.world!.weather, 'rain')
})

check('lobby: join window, one start time, ride clash goes on foot, placings and DNF', () => {
  const r = makeRoom()
  r.join('p1', 'cora')
  r.join('p2', 'roland')
  r.join('p3', 'amirah')
  r.room.handle('p1', { k: 'lobby-open', activity: 'race-rally', kind: 'race', level: 'easy', ride: 'race-rally-atv' })
  const l = [...r.room.lobbies.values()][0]
  assert.equal(l.closesAt - r.now(), LOBBY_JOIN_S * 1000)
  assert.equal(l.goAt - l.closesAt, LOBBY_COUNTDOWN_S * 1000)
  r.room.handle('p2', { k: 'lobby-join', lobby: l.id, ride: 'race-rally-atv' })
  assert.equal(l.racers[1].ride, 'race-rally-foot', 'the ATV is taken: on foot')
  assert.equal(l.racers[1].slot, 1)
  // Can't open a second lobby while in one, can't join twice.
  r.room.handle('p2', { k: 'lobby-open', activity: 'drone-hay', kind: 'drone', level: 'easy', ride: 'drone-hay' })
  assert.equal(r.room.lobbies.size, 1)
  r.room.handle('p2', { k: 'lobby-join', lobby: l.id, ride: 'race-rally-pickup' })
  assert.equal(l.racers.length, 2)
  // Too late to join after the window.
  r.tick(LOBBY_JOIN_S * 1000 + 1)
  r.room.handle('p3', { k: 'lobby-join', lobby: l.id, ride: 'race-rally-pickup' })
  assert.equal(l.racers.length, 2)
  // p2 finishes first; p1 never does: did not finish after the DNF clock.
  r.room.handle('p2', { k: 'lobby-finish', lobby: l.id, time: 41.2 })
  assert.equal(l.done, false)
  r.tick(DNF_AFTER_S * 1000 + 10)
  assert.equal(l.done, true)
  assert.equal(l.racers[0].time, -1)
  assert.equal(r.last('p1', 'lobby')!.lobby.done, true)
})

check('lobby: once everyone in the farm has joined, the window closes soon', () => {
  const r = makeRoom()
  r.join('p1', 'cora')
  r.join('p2', 'roland')
  r.room.handle('p1', { k: 'lobby-open', activity: 'race-rally', kind: 'race', level: 'easy', ride: 'race-rally-atv' })
  const l = [...r.room.lobbies.values()][0]
  assert.equal(l.closesAt - r.now(), LOBBY_JOIN_S * 1000)
  r.room.handle('p2', { k: 'lobby-join', lobby: l.id, ride: 'race-rally-pickup' })
  assert.equal(l.closesAt - r.now(), LOBBY_ALL_IN_S * 1000)
  assert.equal(l.goAt - l.closesAt, LOBBY_COUNTDOWN_S * 1000)
})

check('lobby: drones never clash; alone, the window closes at once; leaving counts as quitting', () => {
  const r = makeRoom()
  r.join('p1', 'cora')
  r.room.handle('p1', { k: 'lobby-open', activity: 'drone-hay', kind: 'drone', level: 'pro', ride: 'drone-hay' })
  const solo = [...r.room.lobbies.values()][0]
  assert.equal(solo.closesAt, r.now())
  r.room.handle('p1', { k: 'lobby-finish', lobby: solo.id, time: 30 })
  assert.equal(solo.done, true)
  r.join('p2', 'roland')
  r.room.handle('p1', { k: 'lobby-open', activity: 'drone-hay', kind: 'drone', level: 'pro', ride: 'drone-hay' })
  const l = [...r.room.lobbies.values()].find((x) => !x.done)!
  r.room.handle('p2', { k: 'lobby-join', lobby: l.id, ride: 'drone-hay' })
  assert.equal(l.racers[1].ride, 'drone-hay')
  r.room.handle('p1', { k: 'lobby-finish', lobby: l.id, time: 33 })
  r.leave('p2')
  assert.equal(l.done, true)
  assert.equal(l.racers[1].time, -1)
})

check('snapshots: interpolate between states, extrapolate briefly, then hold', () => {
  const b = new SnapshotBuffer<{ t: number; p: Vec3 }>()
  b.push({ t: 1000, p: [0, 0, 0] })
  b.push({ t: 1100, p: [10, 0, 0] })
  b.push({ t: 1050, p: [5, 0, 0] }) // late, slots in
  b.push({ t: 1050, p: [99, 0, 0] }) // duplicate, dropped
  assert.deepEqual(b.items.map((s) => s.t), [1000, 1050, 1100])
  const mid = b.bracket(1125, 100)! // draws t = 1025
  assert.equal(mid.a.t, 1000)
  assert.equal(mid.b.t, 1050)
  assert.ok(Math.abs(samplePos(mid, mid.a.p, mid.b.p, [0, 0, 0])[0] - 2.5) < 1e-9)
  const ahead = b.bracket(1250, 100)! // 50 ms past the newest
  assert.equal(ahead.ahead, 50)
  assert.ok(Math.abs(samplePos(ahead, ahead.a.p, ahead.b.p, [100, 0, 0])[0] - 15) < 1e-9)
  const far = b.bracket(5000, 100)!
  assert.equal(far.ahead, 250)
})

check('angles and rotations blend the short way round', () => {
  assert.ok(Math.abs(lerpAngle(3.0, -3.0, 0.5) - (3.0 + (2 * Math.PI - 6) / 2)) < 1e-9)
  const q = nlerpQuat([0, 0, 0, 1], [0, 0, 0, -1], 0.5)
  assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-9)
})

check('snapshots: the curve follows velocities and matches a straight line when they agree', () => {
  const b = new SnapshotBuffer<{ t: number; p: Vec3 }>()
  b.push({ t: 1000, p: [0, 0, 0] })
  b.push({ t: 1100, p: [2, 0, 0] })
  const br = b.bracket(1150, 100)! // halfway
  const straight = samplePosCurve(br, [0, 0, 0], [2, 0, 0], [20, 0, 0], [20, 0, 0])
  assert.ok(Math.abs(straight[0] - 1) < 1e-9)
  // Turning: heading +x, then +z. The curve bulges out past the straight line's midpoint.
  const bend = samplePosCurve(br, [0, 0, 0], [1, 0, 1], [15, 0, 0], [0, 0, 15])
  assert.ok(bend[0] > 0.5 && bend[2] < 0.5, `bend ${bend}`)
})

check('smoother: a hop fades out instead of snapping; a teleport snaps', () => {
  const sm = new Smoother(0.1, 4)
  const v: Vec3 = [20, 0, 0]
  let x = 0
  sm.step([x, 0, 0], v, 1 / 60)
  x += 20 / 60
  sm.step([x, 0, 0], v, 1 / 60)
  // The next state arrives and the guess was 0.5 m ahead: the raw sample hops back.
  x += 20 / 60 - 0.5
  const out = sm.step([x, 0, 0], v, 1 / 60)
  assert.ok(out[0] - x > 0.4, `drawn ${out[0]} raw ${x}`)
  for (let i = 0; i < 60; i++) { x += 20 / 60; sm.step([x, 0, 0], v, 1 / 60) }
  x += 20 / 60
  assert.ok(Math.abs(sm.step([x, 0, 0], v, 1 / 60)[0] - x) < 0.01)
  const tp = sm.step([x + 50, 0, 0], v, 1 / 60)
  assert.equal(tp[0], x + 50)
})

check('delay: closer to now for someone driving', () => {
  assert.ok(delayFor({ m: 'drive' }) < delayFor({ m: 'foot' }))
  assert.equal(delayFor(null), delayFor({ m: 'foot' }))
})

check('room clock: a better sample eases in instead of jumping', () => {
  const c = new RoomClock()
  c.add(0, 5050, 100) // rtt 100, offset 5000
  assert.equal(c.toRoom(1000), 6000)
  c.add(1000, 6015, 1020) // rtt 20, offset 5005
  assert.ok(c.toRoom(1001) - 1001 < 5001, 'no jump') // at most 0.1 ms per ms
  assert.ok(Math.abs(c.toRoom(1200) - 1200 - 5005) < 1e-9, 'there after 50 ms')
})

check('room clock: the shortest round trip wins', () => {
  const c = new RoomClock()
  c.add(0, 5050, 100) // rtt 100, offset 5000
  c.add(200, 5215, 220) // rtt 20, offset 5005
  c.add(300, 9999, 700) // rtt 400, ignored
  assert.equal(c.rtt, 20)
  assert.equal(c.offset, 5005)
  assert.equal(c.toLocal(c.toRoom(123)), 123)
})

console.log(failures ? `\n${failures} failed` : '\nall passed')
process.exit(failures ? 1 : 0)
