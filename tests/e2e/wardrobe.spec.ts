import { test, expect } from '@playwright/test'
import { advance, hold, playerState } from './game'

/** Scarves and capes: what each kid starts with, the dressing room, and what the score boards lock. */

const open = async (page: import('@playwright/test').Page, hash: string) => {
  await page.goto(`/?test${hash}`)
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
}
const wearing = async (page: import('@playwright/test').Page) => ((await playerState(page)) as unknown as { wearing: string | null }).wearing

test('Cora starts in her red scarf, and it rides along when she runs', async ({ page }) => {
  await open(page, '#char=cora&at=-230,-600,90')
  await advance(page, 300)
  expect(await wearing(page)).toBe('scarf-red')
  const mesh = await page.evaluate(() => !!(window as unknown as { __wearables?: () => number }).__wearables?.())
  expect(mesh).toBe(true)
  await hold(page, 'KeyW', 1500)
  expect((await playerState(page)).speed).toBeGreaterThan(2)
})

test('the dressing room (O) changes what you wear, keeps it, and locks what is not earned', async ({ page }) => {
  await open(page, '#char=roland')
  await advance(page, 300)
  expect(await wearing(page)).toBe('cape-blue')
  await page.keyboard.press('KeyO')
  const room = page.getByRole('dialog', { name: 'Dressing room' })
  await expect(room).toBeVisible()
  await expect(room.getByText('Roland', { exact: true })).toBeVisible()
  // Not earned yet: greyed out, and it says how to get it.
  const gold = room.getByRole('button', { name: /Gold cape/ })
  await expect(gold).toBeDisabled()
  await expect(gold).toContainText('farm record')
  await room.getByRole('button', { name: /Red scarf/ }).click()
  expect(await wearing(page)).toBe('scarf-red')
  await room.getByRole('button', { name: 'Nothing extra' }).click()
  expect(await wearing(page)).toBe(null)
  // Arrow down skips to the next thing that is unlocked.
  await page.keyboard.press('ArrowDown')
  expect(await wearing(page)).toBe('scarf-red')
  // Outfit colours are earned too; with #wear=all (for trying on) they can be picked.
  await expect(room.getByRole('button', { name: /Night outfit/ })).toBeDisabled()
  await page.keyboard.press('ArrowRight')
  await expect(room.getByText('Amirah', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(room).toBeHidden()

  await page.goto('/?test#char=roland')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 300)
  expect(await wearing(page)).toBe('scarf-red')
})

test('an unlocked outfit recolours the clothes', async ({ page }) => {
  await open(page, '#char=cora&wear=all')
  await advance(page, 300)
  await page.keyboard.press('KeyO')
  const room = page.getByRole('dialog', { name: 'Dressing room' })
  await room.getByRole('button', { name: /Night outfit/ }).click()
  expect(((await playerState(page)) as unknown as { outfit: string | null }).outfit).toBe('outfit-night')
  await room.getByRole('button', { name: /own clothes/ }).click()
  expect(((await playerState(page)) as unknown as { outfit: string | null }).outfit).toBe(null)
})
