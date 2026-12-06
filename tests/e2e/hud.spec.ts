import { test, expect } from '@playwright/test'
import { openAt, advance, state, playerState } from './game'

interface HudState {
  mapOpen: boolean
  dev: boolean
  bearing: number
  found: string[]
  goalStep: number
  tracked: { kind: string; id?: string } | null
  trackedDistance: number | null
  area: string
}
const hudState = async (page: import('@playwright/test').Page) => (await state(page)).hud as HudState

test('HUD: compass and minimap follow the camera, builder tools toggle with F3', async ({ page }) => {
  // Spawn by the house looking west.
  await openAt(page, -137, -534, 90)
  await advance(page, 300)
  let h = await hudState(page)
  expect(h.bearing).toBeGreaterThan(260)
  expect(h.bearing).toBeLessThan(280)
  await expect(page.locator('.minimap')).toBeVisible()
  await expect(page.locator('.compass')).toBeVisible()
  // ?test starts with the builder tools on; F3 hides them for the kids' view.
  await expect(page.locator('.hud-top')).toBeVisible()
  await page.keyboard.press('F3')
  await expect(page.locator('.hud-top')).toHaveCount(0)
  h = await hudState(page)
  expect(h.dev).toBe(false)
  // The starter goal points at the trampoline.
  expect(h.tracked?.kind).toBe('goal')
  expect(h.trackedDistance).toBeGreaterThan(5)
  await expect(page.locator('.goal')).toContainText('trampoline')
})

test('HUD: finding places, finishing goal steps', async ({ page }) => {
  await openAt(page, -111, -527, 0)
  await advance(page, 600)
  const h = await hudState(page)
  expect(h.found).toContain('trampoline')
  expect(h.goalStep).toBe(1)
  await expect(page.locator('.toast').first()).toBeVisible()
  await expect(page.locator('.goal')).toContainText('barn')
})

test('HUD: map opens with Tab and fast travels to a found place', async ({ page }) => {
  await openAt(page, -137, -534, 90)
  await advance(page, 300)
  await page.keyboard.press('Tab')
  await expect(page.locator('.map-screen')).toBeVisible()
  expect((await hudState(page)).mapOpen).toBe(true)
  // Movement keys don't reach the character while the map is open.
  const before = (await playerState(page)).position
  await page.keyboard.down('KeyW')
  await advance(page, 400)
  await page.keyboard.up('KeyW')
  const after = (await playerState(page)).position
  expect(Math.hypot(after[0] - before[0], after[2] - before[2])).toBeLessThan(0.3)

  // Not found yet: can't travel.
  await page.locator('.map-row', { hasText: 'East pond' }).click()
  await expect(page.locator('.map-card .primary')).toBeDisabled()

  // Unlock everything (builder tool), then travel to the east pond.
  await page.getByRole('button', { name: 'Builder: unlock every place' }).click()
  await expect(page.locator('.map-card h3')).toHaveText('East pond')
  await expect(page.locator('.map-card .primary')).toBeEnabled()
  await page.locator('.map-card .primary').click()
  await expect(page.locator('.map-screen')).toHaveCount(0)
  await advance(page, 500)
  const p = await playerState(page)
  expect(Math.hypot(p.position[0] - 365, p.position[2] - 164)).toBeLessThan(40)
  expect(p.swimming).toBe(false)
  expect((await hudState(page)).mapOpen).toBe(false)
})
