import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state } from './game'

/**
 * Pond fishing (src/games/fishing): take the rod at the house pond rack, cast,
 * hook a bite, reel it in, see it in the journal; and the 3 minute derby.
 * Headless Chromium has no pointer lock, so casting and holding the reel go
 * through the ?test hooks (window.__fishing); hooking uses the real Space key.
 */
interface FishingState {
  rod: boolean
  state: string
  mode: string
  bobber: { x: number; z: number } | null
  tension: number
  held: { species: string; length: number } | null
  message: string
  journal: Record<string, number>
}
const fishing = async (page: Page) => (await state(page)).fishing as FishingState
const games = async (page: Page) => (await state(page)).games as { running: { id: string; phase: string; score: number } | null }

/** Steps the game until the fishing state matches, or ms run out. */
async function until(page: Page, ms: number, ok: (f: FishingState) => boolean) {
  for (let t = 0; t < ms; t += 250) {
    const f = await fishing(page)
    if (ok(f)) return f
    await advance(page, 250)
  }
  return fishing(page)
}

async function catchOne(page: Page) {
  await page.evaluate(() => window.__fishing!.castAt(-293, -627))
  let f = await until(page, 4000, (s) => s.state === 'floating')
  expect(f.state).toBe('floating')
  await page.evaluate(() => window.__fishing!.forceBite())
  await advance(page, 50)
  expect((await fishing(page)).state).toBe('bite')
  await page.keyboard.press('Space')
  await advance(page, 100)
  expect((await fishing(page)).state).toBe('fight')
  await page.evaluate(() => window.__fishing!.holdReel(true))
  f = await until(page, 40_000, (s) => s.state !== 'fight')
  await page.evaluate(() => window.__fishing!.holdReel(false))
  return f
}

test('take the rod, cast into the house pond, hook and land a fish', async ({ page }) => {
  test.setTimeout(240_000)
  // Helper never snaps the line, so holding the reel always lands it.
  await page.addInitScript(() => localStorage.setItem('farm-adventure:fishing:mode', 'helper'))
  await openAt(page, -312.6, -630.4, 270)
  await advance(page, 400)
  await expect(page.locator('.prompt')).toContainText(/fishing rod/i)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  let f = await fishing(page)
  expect(f.rod).toBe(true)
  await expect(page.locator('.fishing')).toContainText(/helper/i)
  await expect(page.locator('.minigame-keys')).toContainText(/reel in/i)

  await page.evaluate(() => window.__fishing!.castAt(-293, -627))
  f = await until(page, 4000, (s) => s.state === 'floating')
  expect(f.state).toBe('floating')
  expect(f.bobber!.x).toBeGreaterThan(-300)
  // A double Space while the line is out doesn't take off.
  await page.keyboard.press('Space')
  await advance(page, 60)
  await page.keyboard.press('Space')
  await advance(page, 300)
  expect(((await state(page)).player as { flying: boolean }).flying).toBe(false)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/fishing-floating.png' })

  // Helper hooks by itself after the dunk.
  await page.evaluate(() => window.__fishing!.forceBite())
  f = await until(page, 2000, (s) => s.state === 'fight')
  expect(f.state).toBe('fight')
  await page.evaluate(() => window.__fishing!.holdReel(true))
  await advance(page, 1500)
  await expect(page.locator('.fishing-stage .fishing-tension')).toBeVisible()
  await expect(page.locator('.fishing-stage-say')).toBeVisible()
  await page.screenshot({ path: 'test-results/fishing-fight.png' })
  f = await until(page, 40_000, (s) => s.state !== 'fight')
  await page.evaluate(() => window.__fishing!.holdReel(false))
  expect(f.state).toBe('landed')
  expect(f.held).not.toBeNull()
  expect(f.journal[f.held!.species]).toBe(1)
  await expect(page.locator('.fishing-catch-size')).toContainText(String(f.held!.length))
  await expect(page.locator('.fishing-catch-name')).toBeVisible()
  await advance(page, 1200)
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'test-results/fishing-catch.png' })
  await advance(page, 4500)
  f = await fishing(page)
  expect(f.state).toBe('idle')
  await expect(page.locator('.fishing-journal')).toBeVisible()

  // Put the rod back.
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  expect((await fishing(page)).rod).toBe(false)
  await expect(page.locator('.fishing')).toHaveCount(0)
})

test('the pond derby: start card, a catch scores its inches, R quits', async ({ page }) => {
  test.setTimeout(240_000)
  await page.addInitScript(() => localStorage.setItem('farm-adventure:fishing:mode', 'helper'))
  await openAt(page, -315, -627, 270)
  await advance(page, 400)
  await expect(page.locator('.prompt')).toContainText(/pond derby/i)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await expect(page.locator('.minigame-card')).toContainText(/inches/i)
  await page.keyboard.press('KeyE')
  await advance(page, 3300)
  let g = await games(page)
  expect(g.running?.id).toBe('fishing-derby')
  expect(g.running?.phase).toBe('running')
  expect((await fishing(page)).rod).toBe(true)

  const f = await catchOne(page)
  expect(f.state).toBe('landed')
  g = await games(page)
  const scoresNothing = ['boot', 'turtle'].includes(f.held!.species)
  expect(g.running?.score).toBe(scoresNothing ? 0 : Math.round(f.held!.length))
  await expect(page.locator('.minigame')).toContainText(/pond derby/i)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/fishing-derby.png' })

  await page.keyboard.press('KeyR')
  await advance(page, 400)
  g = await games(page)
  expect(g.running).toBeNull()
  expect((await fishing(page)).rod).toBe(false)
})
