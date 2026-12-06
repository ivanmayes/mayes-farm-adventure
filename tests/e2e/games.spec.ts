import { test, expect } from '@playwright/test'
import { openAt, advance, state } from './game'

/** The mini-game layer (src/games): start spots, countdown, HUD panel, quitting. */
interface Run { id: string; phase: string; elapsed: number; score: number }
interface GamesState { running: Run | null; registered: string[] }
const games = async (page: import('@playwright/test').Page) => (await state(page)).games as GamesState

test('E opens the start card, Start begins the flip challenge, R quits beside the ring', async ({ page }) => {
  test.setTimeout(180_000)
  // The flip challenge's start ring is 5 m east, 3.5 m south of the trampoline (-111, -525).
  await openAt(page, -106, -521.5, 90)
  await advance(page, 400)
  let g = await games(page)
  expect(g.registered).toContain('flip-challenge')
  expect(g.running).toBeNull()
  await expect(page.locator('.prompt')).toContainText(/flip challenge/i)

  // E opens the start card; Esc cancels it without starting anything.
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/how to win/i)
  await expect(card).toContainText(/quit game/i)
  expect((await games(page)).running).toBeNull()
  await page.waitForTimeout(500) // let the card's fade-in finish (CSS runs on real time)
  await page.screenshot({ path: 'test-results/games-start-card.png' })
  await page.keyboard.press('Escape')
  await advance(page, 200)
  await expect(card).toHaveCount(0)
  expect((await games(page)).running).toBeNull()

  // E again, then E on the card starts it.
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await expect(card).toBeVisible()
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  await expect(card).toHaveCount(0)
  g = await games(page)
  expect(g.running?.id).toBe('flip-challenge')
  expect(g.running?.phase).toBe('countdown')
  await expect(page.locator('.minigame-countdown')).toBeVisible()

  await advance(page, 3200)
  g = await games(page)
  expect(g.running?.phase).toBe('running')
  await expect(page.locator('.minigame')).toContainText(/flip challenge/i)
  await expect(page.locator('.minigame-keys')).toContainText(/quit game/i)
  await page.screenshot({ path: 'test-results/games-panel.png' })

  // Walk a few metres off, then R: the game ends and you stand just outside its ring, not at the respawn point.
  await page.keyboard.down('KeyW')
  await advance(page, 1200)
  await page.keyboard.up('KeyW')
  await page.keyboard.press('KeyR')
  await advance(page, 500)
  g = await games(page)
  expect(g.running).toBeNull()
  await expect(page.locator('.minigame')).toHaveCount(0)
  const s = await state(page)
  const [px, , pz] = (s.player as { position: [number, number, number] }).position
  const d = Math.hypot(px - -106, pz - -521.5)
  expect(d).toBeGreaterThan(1.6)
  expect(d).toBeLessThan(4.5)
})
