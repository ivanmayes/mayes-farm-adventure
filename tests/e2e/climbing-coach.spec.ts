import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state } from './game'

/**
 * The climbing coach (src/games/climbing/coach.ts, Ivan 2026-12-13): a player's first climb stops
 * after Go and shows each thing to do, waits for it, then lets go; tips come up once each.
 */
interface Coach { on: boolean; step: string | null; left: number; learned: boolean; tips: string[] }
const read = async (page: Page) => {
  const s = await state(page)
  const g = s.climbingGame as { coach: Coach; routes: { id: string; start: { x: number; z: number } }[] }
  return { coach: g.coach, routes: g.routes, games: s.games as { running: { elapsed: number } | null }, c: (s.player as { climbing: { on: boolean; hands: [number, number] | null } }).climbing }
}

test('first climb: the lesson walks through it with the clock stopped, then a rest-ledge tip', async ({ page }) => {
  test.setTimeout(400_000)
  await openAt(page, 506, 47, 290)
  await advance(page, 300)
  const start = (await read(page)).routes.find((r) => r.id === 'notch')!.start
  await openAt(page, start.x, start.z, 110)
  await page.reload()
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 500)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await expect(page.locator('.minigame-card')).toContainText(/3 stars/)
  await page.keyboard.press('KeyE')
  await advance(page, 3600)

  const card = page.locator('.climb-coach')
  // The wall (and its HUD) comes in behind a fade as the countdown ends.
  await advance(page, 200)
  await expect(card).toContainText('Lesson 1 of 6')
  await expect(card).toContainText(/Climb up!/)
  await expect(page.locator('.climb-stars')).toContainText(/No falls/)
  await expect(page.locator('.climb-tag')).toHaveCSS('opacity', '1')
  // Waiting: the clock stands still.
  await advance(page, 2000)
  expect((await read(page)).games.running?.elapsed).toBe(0)

  await page.keyboard.press('Space')
  await advance(page, 600)
  await expect(card).toContainText('Lesson 2 of 6')
  await page.keyboard.down('KeyA')
  await advance(page, 300)
  await page.keyboard.press('Space')
  await advance(page, 300)
  await page.keyboard.up('KeyA')
  await advance(page, 300)
  await expect(card).toContainText('Lesson 3 of 6')
  for (const n of [4, 5, 6]) {
    await page.keyboard.press('Space')
    await advance(page, 500)
    await expect(card).toContainText(`Lesson ${n} of 6`)
  }
  await page.screenshot({ path: 'test-results/climbing-coach-stars.png' })
  await page.keyboard.press('Space')
  await advance(page, 1000)
  let s = await read(page)
  expect(s.coach.step).toBeNull()
  expect(s.coach.left).toBe(0)
  expect(s.games.running!.elapsed).toBeGreaterThan(0.5)

  // Climb on with Space until the first rest ledge: its tip puts the ring on the other half, Space rests.
  for (let i = 0; i < 20 && (await read(page)).coach.step !== 'rest'; i++) { await page.keyboard.press('Space'); await advance(page, 650) }
  await expect(card).toContainText(/A rest ledge!/)
  await page.screenshot({ path: 'test-results/climbing-coach-rest.png' })
  await page.keyboard.press('Space')
  await advance(page, 800)
  s = await read(page)
  expect(s.coach.step).toBeNull()
  expect(s.coach.tips).toContain('rest')
  await expect(page.locator('.climb-grip-word')).toHaveText('Rest')
})
