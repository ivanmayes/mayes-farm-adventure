import { test, expect } from '@playwright/test'
import { openAt, advance, state } from './game'

/** The mini-game layer (src/games): start spots, countdown, HUD panel, quitting. */
interface Run { id: string; phase: string; elapsed: number; score: number }
interface GamesState { running: Run | null; registered: string[] }
const games = async (page: import('@playwright/test').Page) => (await state(page)).games as GamesState

test('start the flip challenge with E, see the panel, quit with R', async ({ page }) => {
  test.setTimeout(180_000)
  // The flip challenge's start ring is 5 m east, 3.5 m south of the trampoline (-111, -525).
  await openAt(page, -106, -521.5, 90)
  await advance(page, 400)
  let g = await games(page)
  expect(g.registered).toContain('flip-challenge')
  expect(g.running).toBeNull()
  await expect(page.locator('.prompt')).toContainText(/flip challenge/i)

  await page.keyboard.press('KeyE')
  await advance(page, 300)
  g = await games(page)
  expect(g.running?.id).toBe('flip-challenge')
  expect(g.running?.phase).toBe('countdown')
  await expect(page.locator('.minigame-countdown')).toBeVisible()

  await advance(page, 3200)
  g = await games(page)
  expect(g.running?.phase).toBe('running')
  await expect(page.locator('.minigame')).toContainText(/flip challenge/i)
  await page.screenshot({ path: 'test-results/games-panel.png' })

  await page.keyboard.press('KeyR')
  await advance(page, 300)
  g = await games(page)
  expect(g.running).toBeNull()
  await expect(page.locator('.minigame')).toHaveCount(0)
})
