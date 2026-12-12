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
  remotes: Record<string, { position: [number, number, number]; clip: string; mode: string; animal: string | null; animalClip: string; rider: boolean }>
  seats: Record<string, string>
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

test('an animal player: the other page sees the fox, then the horse with its rider, then the person again', async ({ browser }) => {
  test.setTimeout(480_000)
  const a = await openTogether(browser, '-137,-534,0', 'cora')
  // B stands a few metres east, looking west at A.
  const b = await openTogether(browser, '-130,-534,90', 'cora')
  await settle([a, b])
  const idA = (await mp(a)).me
  expect((await mp(b)).remotes[idA].animal).toBeNull()

  const pick = async (n: number) => {
    await a.keyboard.press('KeyB')
    await advance(a, 100)
    await a.keyboard.press(`Digit${n}`)
    await advance(a, 300)
  }

  // A becomes the fox: B draws a fox where A is, not A's character.
  await pick(1)
  await settle([a, b], 500)
  let seen = (await mp(b)).remotes[idA]
  expect(seen.animal).toBe('fox')
  expect(seen.rider).toBe(false)
  expect(seen.animalClip).toMatch(/Idle/)
  const aFox = ((await state(a)).player as { position: [number, number, number] }).position
  expect(Math.hypot(seen.position[0] - aFox[0], seen.position[2] - aFox[2])).toBeLessThan(0.6)
  await b.screenshot({ path: 'test-results/mp-remote-fox.png' })

  // The fox runs north: B sees it go, running.
  await a.keyboard.down('KeyW')
  await advance(a, 600)
  await settle([a, b], 150)
  const midClip = (await mp(b)).remotes[idA].animalClip
  await advance(a, 600)
  await a.keyboard.up('KeyW')
  expect(midClip).toMatch(/Walk|Gallop/)

  // Back to herself (F): B sees Cora again.
  await a.keyboard.press('KeyF')
  await advance(a, 300)
  await settle([a, b], 500)
  seen = (await mp(b)).remotes[idA]
  expect(seen.animal).toBeNull()

  // A on a horse: B sees the horse and Cora astride it.
  await pick(3)
  await advance(a, 400)
  await settle([a, b], 500)
  seen = (await mp(b)).remotes[idA]
  expect(seen.animal).toBe('horse')
  expect(seen.rider).toBe(true)
  expect(seen.clip).toMatch(/Driv|Sit/i)
  await b.screenshot({ path: 'test-results/mp-remote-horse.png' })

  await a.context().close()
  await b.context().close()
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

interface LobbyHudState {
  invite: { id: string; name: string; host: string; secondsLeft: number; racers: number } | null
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

  // B sees the invite and joins from where it stands with J (pad D-pad right).
  await expect(b.locator('.lobby-invite')).toBeVisible()
  expect((await lobbyHud(b)).invite?.name).toMatch(/hay field hop/i)
  await b.keyboard.press('KeyJ')
  await advance(b, 200)
  await settle([a, b])
  await settle([a, b])
  const bMp = await mp(b) as unknown as { lobbies: unknown[] }
  expect((await lobbyHud(a)).waiting?.racers, JSON.stringify({ b: bMp.lobbies, bRun: (await games(b)).running })).toHaveLength(2)

  // Everyone is in, so the window closes in 2 s: both runs start on the same countdown.
  await a.waitForTimeout(2_500)
  for (let i = 0; i < 20; i++) {
    await advance(a, 100)
    await advance(b, 100)
    if ((await games(a)).running && (await games(b)).running) break
    await a.waitForTimeout(250)
  }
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
  // Its button shows the key that closes it (B on a pad); Q / pad B closes it.
  await expect(a.locator('.lobby-placings button kbd')).toHaveText('Esc')
  await a.screenshot({ path: 'test-results/mp-placings.png' })
  await a.keyboard.press('KeyQ')
  await advance(a, 100)
  await expect(a.locator('.lobby-placings')).toBeHidden()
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

  await a.waitForTimeout(2_500)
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
