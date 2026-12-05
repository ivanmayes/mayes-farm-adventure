import { test, expect } from '@playwright/test'
import { openGame, advance, state, hold } from './game'

test('world loads and reports its state', async ({ page }) => {
  await openGame(page, [30, 45, -420, 50, -10])
  const s = await state(page)
  expect(s.mode).toBe('free')
  expect(s.camera.aboveGround).toBeGreaterThan(40)
  // The farm sits roughly 300-450 m above sea level in the Ozarks.
  expect(s.camera.groundElevation).toBeGreaterThan(250)
  expect(s.camera.groundElevation).toBeLessThan(500)
})

test('time only moves when the test advances it', async ({ page }) => {
  await openGame(page)
  const a = await state(page)
  await page.waitForTimeout(500)
  const b = await state(page)
  expect(b.time).toBe(a.time)
  await advance(page, 1000)
  const c = await state(page)
  expect(c.time).toBeCloseTo(a.time + 1, 1)
})

test('flying forward moves the camera north when facing north', async ({ page }) => {
  await openGame(page, [0, 60, 0, 0, 0])
  const before = await state(page)
  await hold(page, 'KeyW', 2000)
  const after = await state(page)
  // North is -z.
  expect(after.camera.position[2]).toBeLessThan(before.camera.position[2] - 10)
  expect(Math.abs(after.camera.position[0] - before.camera.position[0])).toBeLessThan(1)
})

test('flying down never goes below the ground', async ({ page }) => {
  await openGame(page, [0, 15, 0, 0, 0])
  await hold(page, 'KeyQ', 6000)
  const s = await state(page)
  expect(s.camera.aboveGround).toBeGreaterThanOrEqual(1.7)
  expect(s.camera.aboveGround).toBeLessThan(5)
})
