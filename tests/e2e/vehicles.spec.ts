import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, hold, playerState, state } from './game'

/**
 * Rideable vehicles: getting in, driving, the dashboard and getting out.
 * The physics itself (top speeds, bluffs, ponds, flips, recovery) is checked
 * headless and much faster by `npm run check:vehicles`.
 */

interface VehicleState {
  kind: 'atv' | 'truck' | 'tractor'
  position: [number, number, number]
  speed: number
  heading: number
  upright: number
  wheelsOnGround: number
  surface: string
  fourWD: boolean
  lowRange: boolean
  flooded: boolean
  stuck: string
}

async function vehicles(page: Page) {
  const v = (await state(page)).vehicles as { driving: string | null; list: VehicleState[] }
  const find = (k: string) => v.list.find((x) => x.kind === k)!
  return { driving: v.driving, find }
}

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[2] - b[2])

test('get on the four-wheeler, ride it across the yard and get off', async ({ page }) => {
  // Standing next to the four-wheeler, west of the house.
  await openAt(page, -234, -586, -60)
  await advance(page, 500)
  await expect(page.locator('.prompt')).toContainText('four-wheeler')
  const parked = (await vehicles(page)).find('atv')
  expect(parked.upright).toBeGreaterThan(0.95)
  expect(parked.wheelsOnGround).toBe(4)

  await page.keyboard.press('KeyE')
  await advance(page, 300)
  expect((await vehicles(page)).driving).toBe('atv')
  expect((await playerState(page)).animation).toBe('Driving_Loop')

  await hold(page, 'KeyW', 3000)
  const moving = (await vehicles(page)).find('atv')
  expect(moving.speed).toBeGreaterThan(12)
  expect(dist(moving.position, parked.position)).toBeGreaterThan(25)
  await expect(page.locator('.dash-speed')).not.toHaveText('0')

  // Brake to a stop (S brakes, then reverses once stopped, so let go when it's slow), then get off.
  await page.keyboard.down('KeyS')
  for (let i = 0; i < 25 && (await vehicles(page)).find('atv').speed > 1; i++) await advance(page, 200)
  await page.keyboard.up('KeyS')
  await advance(page, 500)
  expect(Math.abs((await vehicles(page)).find('atv').speed)).toBeLessThan(1)
  await page.keyboard.press('KeyE')
  await advance(page, 600)
  const after = await vehicles(page)
  const p = await playerState(page)
  expect(after.driving).toBeNull()
  expect(p.grounded).toBe(true)
  const d = dist(p.position, after.find('atv').position)
  expect(d).toBeGreaterThan(0.9) // beside it, not inside it
  expect(d).toBeLessThan(4)
})

test('the tractor is slow, and slower again in low range', async ({ page }) => {
  await openAt(page, 101, -558, -90)
  await advance(page, 500)
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  expect((await vehicles(page)).driving).toBe('tractor')

  await hold(page, 'KeyW', 4000)
  const high = (await vehicles(page)).find('tractor')
  expect(high.speed).toBeGreaterThan(7)
  expect(high.speed).toBeLessThan(11.5)

  await hold(page, 'KeyS', 2500)
  await page.keyboard.press('KeyZ') // low range
  await page.keyboard.press('KeyX') // front-wheel assist (4WD)
  await advance(page, 300) // the dashboard refreshes a few times a second
  await expect(page.locator('.dash')).toContainText('LOW')
  await expect(page.locator('.dash')).toContainText('4WD')
  await hold(page, 'KeyW', 3000)
  const low = (await vehicles(page)).find('tractor')
  expect(low.lowRange).toBe(true)
  expect(low.fourWD).toBe(true)
  expect(low.speed).toBeGreaterThan(2)
  expect(low.speed).toBeLessThan(4.2)
})
