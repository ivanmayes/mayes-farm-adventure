import { test, expect, type Browser, type Page } from '@playwright/test'
import { advance, state } from './game'

/**
 * Cross the Creek side by side (src/games/creek, src/net/lobby.ts): two pages in one room start
 * the crossing together; each gets a lane of stones of their own and one Go, then placings.
 */
interface Crossing { on: boolean; lane?: number; phase?: string; body?: { x: number; y: number; z: number } }
const mp = async (page: Page) => (await state(page)).mp as { connected: boolean; lobbyHud: { waiting: { racers: string[] } | null; placings: { rows: { name: string; place: number | null; me: boolean }[] } | null } }
const crossing = async (page: Page) => ((await state(page)).creek as { crossing: Crossing }).crossing
const games = async (page: Page) => (await state(page)).games as { running: { id: string; phase: string } | null }

async function openTogether(browser: Browser, at: string, char: string) {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage()
  await page.goto(`/?test&mp#at=${at}&char=${char}`)
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 90_000 })
  await expect.poll(async () => (await mp(page)).connected, { timeout: 20_000 }).toBe(true)
  return page
}
async function settle(pages: Page[], ms = 400) {
  await pages[0].waitForTimeout(ms)
  for (const p of pages) await advance(p, 100)
}

test('Cross the Creek side by side: one lobby, a lane each, one Go, placings', async ({ browser }) => {
  test.setTimeout(480_000)
  const a = await openTogether(browser, '-411.6,-448.4,135', 'cora')
  const b = await openTogether(browser, '-411,-449,135', 'roland')
  await settle([a, b])
  // A starts the crossing: a lobby opens; B joins at the same ring.
  for (const p of [a, b]) {
    await p.keyboard.press('KeyE')
    await advance(p, 200)
    await p.keyboard.press('KeyE')
    await settle([a, b])
  }
  await settle([a, b])
  expect((await mp(a)).lobbyHud.waiting?.racers).toHaveLength(2)
  // The window closes: both on Launch Rock, in their own lanes.
  await a.waitForTimeout(10_500)
  await advance(a, 100)
  await advance(b, 100)
  expect((await games(a)).running?.id).toBe('creek-cross')
  expect((await games(b)).running?.id, JSON.stringify({ b: await games(b), mp: (await state(b)).mp, c: await crossing(b) })).toBe('creek-cross')
  const ca = await crossing(a), cb = await crossing(b)
  expect(ca.lane).toBe(0)
  expect(cb.lane).toBe(1)
  const apart = Math.hypot(ca.body!.x - cb.body!.x, ca.body!.z - cb.body!.z)
  expect(apart).toBeGreaterThan(3)
  await advance(a, 3300)
  await advance(b, 3300)
  await settle([a, b], 600)
  await a.screenshot({ path: 'test-results/creek-mp-lanes.png' })
  // A finishes first, B second: both see A in 1st place.
  await a.evaluate(() => (window as unknown as { __games__: { finishActivity: () => void } }).__games__.finishActivity())
  await advance(b, 2000)
  await b.evaluate(() => (window as unknown as { __games__: { finishActivity: () => void } }).__games__.finishActivity())
  await settle([a, b], 800)
  const pb = (await mp(b)).lobbyHud.placings
  expect(pb?.rows).toHaveLength(2)
  expect(pb!.rows[0].name).toBe('Cora')
  expect(pb!.rows[1].me).toBe(true)
  await a.context().close()
  await b.context().close()
})
