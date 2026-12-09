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
