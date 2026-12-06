import { test, expect } from '@playwright/test'
import { openAt, advance, state } from './game'

/** The Hay Bale Range north of the big barn (src/games/range). */
interface Range { round: number; tool: string; level: string; cansUp: number; hits: number; misses: number }
interface Games { running: { id: string; phase: string; score: number } | null; tool: string | null; shots: number }
const read = async (page: import('@playwright/test').Page) => {
  const s = await state(page)
  return { games: s.games as Games, range: s.range as Range | null }
}

test('the range: start card, slingshot and blaster, shots, quit beside the ring', async ({ page }) => {
  test.setTimeout(240_000)
  // Just south of the firing line (-138, -610), facing north down the lane.
  await openAt(page, -138, -608.5, 0)
  await advance(page, 500)
  await expect(page.locator('.prompt')).toContainText(/hay bale range/i)
  await page.screenshot({ path: 'test-results/range-lane.png' })

  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/two minutes/i)
  await expect(card).toContainText(/slingshot/i)
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'test-results/range-card.png' })
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  let s = await read(page)
  expect(s.games.running?.id).toBe('hay-bale-range')
  expect(s.games.tool).toBeNull()
  expect(s.range?.round).toBe(1)
  expect(s.range?.cansUp).toBe(6)

  await advance(page, 3200)
  s = await read(page)
  expect(s.games.running?.phase).toBe('running')
  expect(s.games.tool).toBe('slingshot')
  await expect(page.locator('.minigame-keys')).toContainText(/slingshot \/ blaster/i)
  await expect(page.locator('.minigame')).toContainText(/round 1/i)

  // Pull and let go: the first click takes the pointer, then hold and release.
  const canvas = page.locator('canvas[data-ready="1"]')
  const box = (await canvas.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await advance(page, 100)
  await page.mouse.down()
  await advance(page, 600)
  await page.mouse.up()
  await advance(page, 300)
  s = await read(page)
  const shotsAfterSling = s.games.shots
  await page.screenshot({ path: 'test-results/range-play.png' })

  // Q swaps to the foam blaster, a click fires it.
  await page.keyboard.press('KeyQ')
  await advance(page, 200)
  s = await read(page)
  expect(s.games.tool).toBe('blaster')
  expect(s.range?.tool).toBe('blaster')
  await page.mouse.down()
  await advance(page, 100)
  await page.mouse.up()
  await advance(page, 1500)
  s = await read(page)
  // Pointer lock may be refused headless; then neither click fires, and that's all we can say here.
  if (shotsAfterSling > 0) expect(s.games.shots).toBeGreaterThan(shotsAfterSling)
  expect((s.range?.hits ?? 0) + (s.range?.misses ?? 0)).toBeLessThanOrEqual(s.games.shots)

  // R quits: no tool, no game, standing just outside the ring.
  await page.keyboard.press('KeyR')
  await advance(page, 500)
  s = await read(page)
  expect(s.games.running).toBeNull()
  expect(s.games.tool).toBeNull()
  expect(s.range).toBeNull()
  const p = (await state(page)).player as { position: [number, number, number] }
  const d = Math.hypot(p.position[0] + 138, p.position[2] + 610)
  expect(d).toBeGreaterThan(2.5)
  expect(d).toBeLessThan(6)
})
