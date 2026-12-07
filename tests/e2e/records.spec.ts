import { test, expect } from '@playwright/test'
import { openAt, advance, state } from './game'

/** Family score boards: names on the start card, the rank on the results card, the Records room (K). */
interface Res { player: string; rank: number | null; record: boolean; level: string | null }

test('family boards: start card names the record holder, a run takes 1st, K opens the Records room', async ({ page }) => {
  test.setTimeout(240_000)
  // Seed the Flip challenge's Normal board, as if Roland and Haw had played.
  await page.goto('about:blank')
  await openAt(page, -106, -521.5, 90)
  await page.evaluate(() => {
    localStorage.setItem('farm-adventure:trampoline:assist', 'normal')
    localStorage.setItem('farm-adventure:scores:flip-challenge@normal', JSON.stringify([
      { name: 'Roland', value: 40, at: Date.now() - 86_400_000 }, { name: 'Haw', value: 25, at: Date.now() },
    ]))
    localStorage.setItem('farm-adventure:best:flip-challenge@normal', '40')
    localStorage.setItem('farm-adventure:best:flip-challenge@pro', '15') // an old nameless best
  })
  await page.goto('about:blank')
  await openAt(page, -106, -521.5, 90)
  await advance(page, 400)

  // The card: Normal's row names Roland, and opens up with Haw in 2nd; Pro shows the old record.
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const rows = page.locator('.minigame-board-row')
  await expect(rows.nth(1)).toContainText('Roland')
  await expect(page.locator('.minigame-board-level-wrap.is-on .minigame-place')).toContainText(/Haw/)
  await expect(rows.nth(2)).toContainText('Old record')

  // Play it and score 60: a new farm record, 1st over Roland.
  await page.keyboard.press('KeyE')
  await advance(page, 3300)
  const chase = page.locator('.minigame-chase')
  await expect(chase).toHaveText('40 pts to beat Roland')
  type Hooks = { __games__: { addPoints: (n: number) => void; finishActivity: () => void } }
  await page.evaluate(() => (window as unknown as Hooks).__games__.addPoints(41))
  await advance(page, 100)
  await expect(chase).toHaveText('New record!')
  await expect(chase).toHaveClass(/is-won/)
  await page.evaluate(() => { const k = (window as unknown as Hooks).__games__; k.addPoints(19); k.finishActivity() })
  await advance(page, 300)
  const res = ((await state(page)).games as { lastResult: Res }).lastResult
  expect(res.rank).toBe(1)
  expect(res.record).toBe(true)
  expect(res.level).toBe('normal')
  const card = page.locator('.minigame-result')
  await expect(card).toContainText(/New farm record on Normal/)
  await expect(card.locator('.minigame-place.is-you')).toContainText(res.player)
  await expect(card.locator('.minigame-place').nth(1)).toContainText('Roland')
  await expect(card.locator('.minigame-unlock').first()).toContainText(/Unlocked!/)
  await expect(page.locator('.minigame-confetti i').first()).toBeAttached()
  await page.waitForTimeout(900)
  await page.screenshot({ path: 'test-results/records-result.png' })
  await advance(page, 11500) // the card leaves on its own (11 s with an unlock)
  await expect(card).toHaveCount(0)

  // K: the Records room opens on the game just played, on Normal.
  await page.keyboard.press('KeyK')
  await advance(page, 200)
  const room = page.locator('.records')
  await expect(room).toBeVisible()
  await expect(room.locator('.records-game.is-on')).toContainText('Flip challenge')
  await expect(room.locator('.records-levels .is-on')).toHaveText('Normal')
  await expect(room.locator('.records-places .minigame-place').first()).toContainText(res.player)
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'test-results/records-room.png' })
  // Right: Pro, with the old record. Down: the next game.
  await page.keyboard.press('ArrowRight')
  await advance(page, 100)
  await expect(room.locator('.records-levels .is-on')).toHaveText('Pro')
  await expect(room.locator('.records-places')).toContainText('Old record')
  await page.keyboard.press('ArrowDown')
  await advance(page, 100)
  await expect(room.locator('.records-game.is-on')).not.toContainText('Flip challenge')
  // Esc closes it and the game carries on.
  await expect(room.locator('.records-unlock.is-got').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await advance(page, 100)
  await expect(room).toHaveCount(0)
})
