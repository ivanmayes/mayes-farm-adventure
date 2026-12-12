import { test, expect, type Browser, type Page } from '@playwright/test'
import { advance, hold, state } from './game'

/**
 * The shared farm (src/net, docs/multiplayer.md): two pages on the preview server join one
 * room (?test&mp), each gets its own character, and each sees the other move. Real time
 * passes between steps so states cross the socket; game time only moves on advanceTime.
 */

interface MpState {
  connected: boolean
  me: string
  character: string
  players: { id: string; character: string }[]
  remotes: Record<string, { position: [number, number, number]; clip: string; mode: string }>
  seats: Record<string, string>
  riders: Record<string, string>
  remoteVehicles: { i: number; kind: string; position: [number, number, number] }[]
  hour: number
}

const mp = async (page: Page) => (await state(page)).mp as MpState

async function openTogether(browser: Browser, at: string, char = 'cora') {
  // Separate contexts: separate browsers on the home Wi-Fi (own storage).
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage()
  await page.goto(`/?test&mp#at=${at}&char=${char}`)
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 90_000 })
  await expect.poll(async () => (await mp(page)).connected, { timeout: 20_000 }).toBe(true)
  return page
}

/** Lets real time pass (messages cross), then steps the game so views update. */
async function settle(pages: Page[], ms = 400) {
  await pages[0].waitForTimeout(ms)
  for (const p of pages) await advance(p, 100)
}

test('two players share the farm: different characters, each sees the other walk', async ({ browser }) => {
  test.setTimeout(480_000)
  const a = await openTogether(browser, '-137,-534,0', 'cora')
  const b = await openTogether(browser, '-133,-534,0', 'cora')

  // Only one Cora: the second page gets someone else.
  await settle([a, b])
  const sa = await mp(a), sb = await mp(b)
  expect(sa.character).toBe('cora')
  expect(sb.character).not.toBe('cora')
  expect(sa.players).toHaveLength(2)
  expect(sb.players).toHaveLength(2)

  // B sees A standing where A is.
  await settle([a, b])
  const aPos = (await state(a)).player as { position: [number, number, number] }
  const seen = (await mp(b)).remotes[sa.me]
  expect(seen, 'B draws A').toBeTruthy()
  expect(Math.hypot(seen.position[0] - aPos.position[0], seen.position[2] - aPos.position[2])).toBeLessThan(0.6)

  // A walks north; B sees A arrive there, walking or jogging on the way.
  await a.keyboard.down('KeyW')
  await advance(a, 300)
  await settle([a, b], 150)
  const midClip = (await mp(b)).remotes[sa.me].clip
  await advance(a, 1700)
  await a.keyboard.up('KeyW')
  await advance(a, 400)
  await settle([a, b], 500)
  const aEnd = ((await state(a)).player as { position: [number, number, number] }).position
  const bSees = (await mp(b)).remotes[sa.me].position
  expect(aEnd[2]).toBeLessThan(aPos.position[2] - 2)
  expect(Math.hypot(bSees[0] - aEnd[0], bSees[2] - aEnd[2])).toBeLessThan(0.6)
  expect(midClip).toMatch(/Walk|Jog|Sprint/)

  // A changes the clock: B's clock follows.
  await a.keyboard.press('BracketRight')
  await advance(a, 50)
  const hourA = (await mp(a)).hour
  await settle([a, b])
  expect(Math.abs((await mp(b)).hour - hourA)).toBeLessThan(0.05)

  // Picking A's character on B is refused: B keeps its own.
  await b.evaluate(() => (window as unknown as { __mp__: { pick: (id: string) => void } }).__mp__.pick('cora'))
  await settle([a, b])
  expect((await mp(b)).character).toBe(sb.character)

  // A leaves: B stops drawing A.
  await a.context().close()
  await settle([b], 800)
  expect((await mp(b)).players).toHaveLength(1)
  expect((await mp(b)).remotes[sa.me]).toBeUndefined()
})

test('a vehicle has one driver: the other page sees it driven and cannot get in', async ({ browser }) => {
  test.setTimeout(480_000)
  // Beside the parked ATV (-146.5, -538).
  const a = await openTogether(browser, '-146.5,-535.5,180', 'roland')
  const b = await openTogether(browser, '-144,-535.5,180', 'amirah')
  await settle([a, b])

  await a.keyboard.press('KeyE')
  await advance(a, 300)
  expect(((await state(a)).player as { driving: string | null }).driving).toBeTruthy()
  await settle([a, b])
  const remoteV = (await mp(b)).remoteVehicles
  expect(remoteV).toHaveLength(1)

  // B tries to get in the same vehicle: nothing happens.
  await b.keyboard.press('KeyE')
  await advance(b, 300)
  const bDriving = ((await state(b)).player as { driving: string | null }).driving
  expect(bDriving === null || bDriving !== remoteV[0].kind).toBe(true)

  // A drives off; B sees the vehicle move.
  const before = remoteV[0].position
  await hold(a, 'KeyW', 2500)
  await settle([a, b], 500)
  const after = (await mp(b)).remoteVehicles[0]?.position
  expect(after).toBeTruthy()
  expect(Math.hypot(after[0] - before[0], after[2] - before[2])).toBeGreaterThan(2)

  // A gets out: the vehicle stays where A left it, and B can use it.
  await a.keyboard.press('KeyE')
  await advance(a, 300)
  await settle([a, b])
  expect((await mp(b)).remoteVehicles).toHaveLength(0)
  await a.context().close()
  await b.context().close()
})

test('a passenger rides along: climbs in beside the driver, moves with the vehicle, climbs out', async ({ browser }) => {
  test.setTimeout(480_000)
  // Either side of the parked UTV (-141.5, -538, facing south: the driver's side is the west).
  const a = await openTogether(browser, '-143.5,-536,180', 'roland')
  const b = await openTogether(browser, '-139.5,-536,180', 'amirah')
  await settle([a, b])
  const sb = await mp(b)

  // B climbs in on the passenger side of the parked UTV and waits there.
  await b.keyboard.press('KeyE')
  await advance(b, 300)
  const pb = (await state(b)).player as { driving: string | null; riding: string | null }
  expect(pb.driving).toBeNull()
  expect(pb.riding).toBe('utv')
  await settle([a, b])
  expect(Object.values((await mp(a)).riders)).toContain(sb.me)

  // A takes the wheel from the driver's side.
  await a.keyboard.press('KeyE')
  await advance(a, 300)
  expect(((await state(a)).player as { driving: string | null }).driving).toBe('utv')
  await settle([a, b])
  expect((await mp(a)).remotes[sb.me]?.mode).toBe('ride')
  expect(((await state(b)).player as { riding: string | null }).riding).toBe('utv')

  // A drives off: on A's screen B sits in the UTV the whole way.
  await hold(a, 'KeyW', 2500)
  await settle([a, b], 500)
  const veh = ((await state(a)).vehicles as { list: { kind: string; position: [number, number, number] }[] }).list.find((v) => v.kind === 'utv')!
  expect(veh.position[2]).toBeGreaterThan(-536) // it went south, nose first
  const bOnA = (await mp(a)).remotes[sb.me].position
  expect(Math.hypot(bOnA[0] - veh.position[0], bOnA[2] - veh.position[2])).toBeLessThan(1.5)
  // And on B's own screen B is in the vehicle A is driving.
  const vOnB = (await mp(b)).remoteVehicles.find((v) => v.kind === 'utv')!
  const bSelf = ((await state(b)).player as { position: [number, number, number] }).position
  expect(Math.hypot(bSelf[0] - vOnB.position[0], bSelf[2] - vOnB.position[2])).toBeLessThan(1.5)

  // B climbs out on the passenger side; the seat is free again.
  await b.keyboard.press('KeyE')
  await advance(b, 300)
  expect(((await state(b)).player as { riding: string | null }).riding).toBeNull()
  await settle([a, b])
  expect(Object.values((await mp(a)).riders)).not.toContain(sb.me)
  await a.context().close()
  await b.context().close()
})

interface LobbyHudState {
  waiting: { name: string; secondsLeft: number; racers: string[] } | null
  placings: { name: string; rows: { name: string; place: number | null; time: number | null; me: boolean }[] } | null
}
const games = async (page: Page) => (await state(page)).games as { running: { id: string; phase: string; elapsed?: number } | null }
const lobbyHud = async (page: Page) => (await mp(page) as unknown as { lobbyHud: LobbyHudState }).lobbyHud

test('a head-to-head drone race: one lobby, one Go, placings for both', async ({ browser }) => {
  test.setTimeout(480_000)
  // Hay Field Hop's start ring, 6 m north of the drone pad (95, -455).
  const a = await openTogether(browser, '95,-461,180', 'cora')
  const b = await openTogether(browser, '96,-461.5,180', 'roland')
  await settle([a, b])

  // A starts the race: a lobby opens instead of the run.
  await a.keyboard.press('KeyE')
  await advance(a, 200)
  await a.keyboard.press('KeyE')
  await advance(a, 200)
  await settle([a, b])
  expect((await games(a)).running).toBeNull()
  expect((await lobbyHud(a)).waiting?.name).toMatch(/hay field hop/i)

  // B hears about it and joins at the same ring.
  await b.keyboard.press('KeyE')
  await advance(b, 200)
  await b.keyboard.press('KeyE')
  await settle([a, b])
  await settle([a, b])
  const bMp = await mp(b) as unknown as { lobbies: unknown[] }
  expect((await lobbyHud(a)).waiting?.racers, JSON.stringify({ b: bMp.lobbies, bRun: (await games(b)).running })).toHaveLength(2)

  // The window closes: both runs start on the same countdown.
  await a.waitForTimeout(10_500)
  await advance(a, 100)
  await advance(b, 100)
  const ga = await games(a), gb = await games(b)
  expect(ga.running?.id).toBe('drone-hay')
  expect(gb.running?.id).toBe('drone-hay')
  expect(ga.running?.phase).toBe('countdown')
  await advance(a, 3300)
  await advance(b, 3300)
  expect((await games(a)).running?.phase).toBe('running')
  expect((await games(b)).running?.phase).toBe('running')
  // B sees A's drone up.
  await settle([a, b])

  // A finishes first, B second: both see A in 1st place.
  await advance(a, 2000)
  await a.evaluate(() => (window as unknown as { __games__: { finishActivity: () => void } }).__games__.finishActivity())
  await advance(b, 3000)
  await b.evaluate(() => (window as unknown as { __games__: { finishActivity: () => void } }).__games__.finishActivity())
  await settle([a, b], 800)
  const pa = (await lobbyHud(a)).placings, pb = (await lobbyHud(b)).placings
  expect(pa?.rows).toHaveLength(2)
  expect(pb?.rows).toHaveLength(2)
  expect(pa!.rows[0].name).toBe('Cora')
  expect(pa!.rows[0].place).toBe(1)
  expect(pb!.rows[1].name).toBe('Roland')
  expect(pb!.rows[1].me).toBe(true)
  await expect(a.locator('.lobby-placings')).toBeVisible()
  await a.screenshot({ path: 'test-results/mp-placings.png' })
  await a.context().close()
  await b.context().close()
})

test('a race course for two: one ATV, so the second racer runs on foot from the next grid slot', async ({ browser }) => {
  test.setTimeout(480_000)
  // Hay Field Dash's ring (-88, -383), 8 m behind the start line.
  const a = await openTogether(browser, '-88,-383,-50', 'cora')
  const b = await openTogether(browser, '-87,-384,-50', 'roland')
  await settle([a, b])
  // Both pick the ATV tab and start.
  for (const p of [a, b]) {
    await p.keyboard.press('KeyE')
    await advance(p, 200)
    await p.keyboard.press('ArrowRight')
    await advance(p, 100)
    await p.keyboard.press('KeyE')
    await settle([a, b])
    await settle([a, b])
  }
  const lobbies = (await mp(a) as unknown as { lobbies: { racers: { ride: string; slot: number }[] }[] }).lobbies
  expect(lobbies[0].racers.map((r) => r.ride)).toEqual(['race-dash-atv', 'race-dash-foot'])

  await a.waitForTimeout(10_500)
  await advance(a, 300)
  await advance(b, 300)
  expect((await games(a)).running?.id).toBe('race-dash-atv')
  expect((await games(b)).running?.id).toBe('race-dash-foot')
  // A is in the ATV on the line; B stands on the next slot, ~3.6 m to the side.
  const aDrive = ((await state(a)).player as { driving: string | null }).driving
  expect(aDrive).toBe('atv')
  const bPos = ((await state(b)).player as { position: [number, number, number] }).position
  expect(Math.hypot(bPos[0] + 82, bPos[2] + 388)).toBeGreaterThan(2.5)
  expect(Math.hypot(bPos[0] + 82, bPos[2] + 388)).toBeLessThan(5)
  await settle([a, b])
  expect((await mp(b)).remoteVehicles.map((v) => v.kind)).toContain('atv')

  // Both quit: the lobby ends with nobody finishing.
  await a.keyboard.press('KeyR')
  await advance(a, 200)
  await b.keyboard.press('KeyR')
  await advance(b, 200)
  await settle([a, b], 800)
  const rows = (await lobbyHud(a)).placings?.rows ?? []
  expect(rows).toHaveLength(2)
  expect(rows.every((r) => r.place === null)).toBe(true)
  await a.context().close()
  await b.context().close()
})
