import { test, expect, type Page } from '@playwright/test'
import { openGame, openAt, advance, hold, state } from './game'

interface RippleState {
  steps: number
  drops: number
  centre: [number, number]
  /** Tallest wave in the patch, metres. */
  peak: number
}

const ripples = async (page: Page) => (await state(page)).ripples as RippleState

test('a splash rings out on the water and dies away', async ({ page }) => {
  // Free camera over the creek by the stepping stones.
  await openGame(page, [-186, 3, -296, 180, -35])
  await advance(page, 1000)
  const calm = await ripples(page)
  expect(calm.steps).toBeGreaterThan(20)
  expect(calm.peak).toBeLessThan(0.005)

  await page.evaluate(() =>
    (window as unknown as { __water: { splash: (x: number, y: number, z: number, size: number) => void } }).__water.splash(-182, 0, -290, 0.6),
  )
  await advance(page, 200)
  const ringing = await ripples(page)
  expect(ringing.drops).toBe(calm.drops + 1)
  expect(ringing.peak).toBeGreaterThan(0.02)

  await advance(page, 5000)
  expect((await ripples(page)).peak).toBeLessThan(ringing.peak / 5)
})

test('swimming leaves rings behind you', async ({ page }) => {
  // East edge of the house pond, facing west into it (the same spot as the swim test).
  await openAt(page, -276, -628, 90)
  await advance(page, 300)
  const before = await ripples(page)
  await hold(page, 'KeyW', 4000)
  const after = await ripples(page)
  expect(after.drops - before.drops).toBeGreaterThan(4)
  expect(after.peak).toBeGreaterThan(0.01)
  expect(Math.hypot(after.centre[0] + 276, after.centre[1] + 628)).toBeLessThan(30)
})
