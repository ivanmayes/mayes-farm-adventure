import { test, expect } from '@playwright/test'
import { openAt, advance } from './game'

/** Games you can play with others (ActivitySpec.multiplayer) are badged on the map and the start card. */
test('Play together: map rows, map card and start card show which games are multiplayer', async ({ page }) => {
  test.setTimeout(180_000)
  await openAt(page, 95, -449, 180)
  await advance(page, 400)
  // Start card at the creek drone ring: a multiplayer time trial.
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await expect(page.locator('.minigame-card')).toBeVisible()
  await expect(page.locator('.minigame-card-together')).toContainText('Play together')
  await page.locator('.minigame-card').evaluate((el) => { el.scrollTop = 0 })
  await page.screenshot({ path: 'test-results/together-card.png' })
  await page.keyboard.press('Escape')
  await advance(page, 200)
  // The map: the drone pad row says "together"; single player places (fishing) don't.
  await page.keyboard.press('Tab')
  await expect(page.locator('.map-screen')).toBeVisible()
  await expect(page.locator('.map-row[data-id="drone"] .map-row-tag--together')).toBeVisible()
  await expect(page.locator('.map-row[data-id="fishing"] .map-row-tag--together')).toHaveCount(0)
  await page.locator('.map-row[data-id="drone"]').click()
  await expect(page.locator('.map-card-games .map-together-chip').first()).toBeVisible()
  await page.screenshot({ path: 'test-results/together-map.png' })
})
