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
  // About 10 s of driving; software WebGL steps the busier farmstead at ~6x slower than real time.
  test.setTimeout(150_000)
  // Standing next to the four-wheeler, parked west of the house.
  await openAt(page, -144, -536, 0)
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
  await openAt(page, -185.5, -538, 0) // tractor parks at (-182.5, -540), PARKED in specs.ts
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

test('a four-wheeler sunk in the pond can be towed out from the bank', async ({ page }) => {
  // The four-wheeler in the middle of the house pond; you on the east bank, facing it.
  await page.goto('/?test#at=-279,-628,90&veh=atv,-294,-628,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 2000)
  let atv = (await vehicles(page)).find('atv')
  expect(atv.flooded).toBe(true)
  expect(atv.stuck).toBe('flooded')
  await expect(page.locator('.prompt')).toContainText('tow the four-wheeler out')

  await page.keyboard.press('KeyE')
  await advance(page, 1500)
  atv = (await vehicles(page)).find('atv')
  expect(atv.flooded).toBe(false)
  expect(atv.waterDepth).toBe(0)
  expect(atv.upright).toBeGreaterThan(0.95)
  expect(atv.wheelsOnGround).toBe(4)
  expect(Math.hypot(atv.position[0] + 294, atv.position[2] + 628)).toBeLessThan(40) // the nearest dry bank, not far off
})

test('swimming out to a sunk four-wheeler, you can have it towed out too', async ({ page }) => {
  await page.goto('/?test#at=-289,-628,90&veh=atv,-294,-628,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 2000)
  expect((await playerState(page)).swimming).toBe(true)
  await expect(page.locator('.prompt')).toContainText('tow the four-wheeler out')
  await page.keyboard.press('KeyE')
  await advance(page, 1000)
  expect((await vehicles(page)).find('atv').waterDepth).toBe(0)
})

test('the dirt bike: ride it hard and turn, and it stays on its wheels', async ({ page }) => {
  test.setTimeout(150_000)
  // Beside the dirt bike, parked past the tractor (-205.5, -540, facing north).
  await openAt(page, -206.8, -538.6, 0)
  await advance(page, 500)
  await expect(page.locator('.prompt')).toContainText('dirt bike')
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  expect((await vehicles(page)).driving).toBe('dirtbike')

  await hold(page, 'KeyW', 2500)
  const fast = (await vehicles(page)).find('dirtbike')
  expect(fast.speed).toBeGreaterThan(10)
  expect(fast.upright).toBeGreaterThan(0.9)
  await page.keyboard.down('KeyD')
  await hold(page, 'KeyW', 1200)
  await page.keyboard.up('KeyD')
  const turned = (await vehicles(page)).find('dirtbike')
  expect(turned.upright).toBeGreaterThan(0.85)
  expect(Math.abs(turned.heading - fast.heading)).toBeGreaterThan(10)
})

test('the riding mower: X drops the deck, and it putters along at walking pace', async ({ page }) => {
  test.setTimeout(150_000)
  // Beside the mower, parked by the yard next to the side-by-side (-136.5, -538, facing south).
  await openAt(page, -134.8, -536.8, 180)
  await advance(page, 500)
  await expect(page.locator('.prompt')).toContainText('riding mower')
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  expect((await vehicles(page)).driving).toBe('mower')
  await expect(page.locator('.dash')).toContainText('BLADES UP')
  await page.keyboard.press('KeyX')
  await advance(page, 300)
  await expect(page.locator('.dash')).toContainText('BLADES ON')
  await hold(page, 'KeyW', 2500)
  const m = (await vehicles(page)).find('mower')
  expect(m.speed).toBeGreaterThan(2.5)
  expect(m.speed).toBeLessThan(4.5)
})
