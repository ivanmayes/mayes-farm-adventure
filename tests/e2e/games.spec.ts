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

test('the start card keeps a best per level: X and the arrow keys switch, the run saves on its level', async ({ page }) => {
  test.setTimeout(180_000)
  // A saved Pro best and an old best from before the split (it goes on the level the trampoline is on: Normal).
  await page.goto('about:blank')
  await openAt(page, -106, -521.5, 90)
  await page.evaluate(() => {
    localStorage.setItem('farm-adventure:best:flip-challenge@pro', '4')
    localStorage.setItem('farm-adventure:trampoline:assist', 'normal')
  })
  await page.goto('about:blank')
  await openAt(page, -106, -521.5, 90)
  await advance(page, 400)
  await expect(page.locator('.prompt')).toContainText(/Normal/i)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const rows = page.locator('.minigame-board-row')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText(/Little bouncer/)
  await expect(rows.nth(1)).toHaveClass(/is-on/)
  await expect(rows.nth(2)).toContainText('4 pts')
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'test-results/games-level-board.png' })

  // X: Normal -> Pro. Down arrow at the hardest stays. Up arrow: back to Normal, then Little.
  await page.keyboard.press('KeyX')
  await advance(page, 100)
  await expect(rows.nth(2)).toHaveClass(/is-on/)
  await page.keyboard.press('ArrowDown')
  await advance(page, 100)
  await expect(rows.nth(2)).toHaveClass(/is-on/)
  await page.keyboard.press('ArrowUp')
  await advance(page, 100)
  await expect(rows.nth(1)).toHaveClass(/is-on/)
  await page.keyboard.press('ArrowUp')
  await advance(page, 100)
  await expect(rows.nth(0)).toHaveClass(/is-on/)
  expect(await page.evaluate(() => localStorage.getItem('farm-adventure:trampoline:assist'))).toBe('little')

  // Start on Little: the panel says which level's best it's chasing.
  await page.keyboard.press('KeyE')
  await advance(page, 3500)
  const g = (await state(page)).games as { running: { id: string; level: string } | null }
  expect(g.running?.level).toBe('little')
  await expect(page.locator('.minigame')).toContainText(/Little bouncer best/)
  await page.keyboard.press('KeyR')
  await advance(page, 300)
})
