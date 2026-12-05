import { test, expect } from '@playwright/test'
import { advance, hold, playerState } from './game'

/** Family character skins: picking one, switching in game, and moving with the shared rig. */

const open = async (page: import('@playwright/test').Page, hash: string) => {
  await page.goto(`/?test${hash}`)
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
}

test('#char=cora starts as Cora, and she runs on the mannequin animations', async ({ page }) => {
  await open(page, '#char=cora&at=-230,-600,90')
  await advance(page, 500)
  const a = (await playerState(page)) as unknown as { character: string; position: number[] }
  expect(a.character).toBe('cora')
  await hold(page, 'KeyW', 1500)
  const b = await playerState(page)
  expect(b.animation).toBe('Jog_Fwd_Loop')
  expect(a.position[0] - b.position[0]).toBeGreaterThan(3) // ran west
})

test('P and the Player menu switch characters, and the choice is remembered', async ({ page }) => {
  await open(page, '')
  await advance(page, 300)
  const char = async () => ((await playerState(page)) as unknown as { character: string }).character
  expect(await char()).toBe('explorer')
  await page.keyboard.press('KeyP')
  await advance(page, 300)
  expect(await char()).toBe('cora')
  // Still in control after the swap.
  await hold(page, 'KeyW', 800)
  expect((await playerState(page)).speed).toBeGreaterThan(2)

  await page.getByLabel('Character').selectOption('explorer')
  await advance(page, 300)
  expect(await char()).toBe('explorer')
  await page.getByLabel('Character').selectOption('cora')
  await page.reload()
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 300)
  expect(await char()).toBe('cora')
})
