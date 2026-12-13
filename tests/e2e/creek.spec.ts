import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state } from './game'

/** Cross the Creek (src/games/creek): start card, on Launch Rock, hops with balance taps, a fall and the swim back, the far bank. */
interface Crossing { on: boolean; level?: string; mode?: string; points?: number; crawdadsOut?: number[]; dir?: number; phase?: string; at?: number; lean?: number; falls?: number; hops?: number; checkpoint?: number; last?: number; aimed?: number; locked?: boolean }
interface Games { running: { id: string; phase: string; level: string | null } | null; lastResult: { name: string; value: number; completed: boolean; level: string | null } | null }
const read = async (page: Page) => {
  const s = await state(page)
  return { c: (s.creek as { crossing: Crossing; level: string }).crossing, level: (s.creek as { level: string }).level, games: s.games as Games }
}

/** Tap the bumper against the lean for a moment, like a kid would. */
async function balance(page: Page, ms: number) {
  for (let t = 0; t < ms; t += 100) {
    const { c } = await read(page)
    const lean = c.lean ?? 0
    const key = lean > 0.15 ? 'KeyQ' : lean < -0.15 ? 'KeyE' : null
    if (key) await page.keyboard.down(key)
    await advance(page, 100)
    if (key) await page.keyboard.up(key)
  }
}

test('Cross the Creek: card, Launch Rock, hop and balance, fall in and swim back, reach the far bank', async ({ page }) => {
  test.setTimeout(600_000)
  await openAt(page, -411.6, -448.4, 135)
  await advance(page, 600)
  await expect(page.locator('.prompt')).toContainText(/Cross the Creek/)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/Little Splasher/)
  await expect(card).toContainText(/Shale Master/)
  await page.screenshot({ path: 'test-results/creek-card.png' })
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  let s = await read(page)
  expect(s.games.running?.id).toBe('creek-cross')
  expect(s.c.on).toBe(true)
  expect(s.c.locked).toBe(true)
  await advance(page, 3300)
  s = await read(page)
  expect(s.games.running?.phase).toBe('running')
  expect(s.c.aimed).toBeGreaterThanOrEqual(0)
  await expect(page.locator('.creek-meter')).toBeVisible()
  await expect(page.locator('.minigame-keys')).toContainText(/lean left/i)

  // A few hops, keeping steady.
  for (let i = 0; i < 4; i++) {
    await balance(page, 500)
    await page.keyboard.press('Space')
    await advance(page, 500)
  }
  s = await read(page)
  expect(s.c.hops).toBeGreaterThanOrEqual(3)
  await page.screenshot({ path: 'test-results/creek-stones.png' })

  // Lean right and keep leaning: windmill, then in you go, and swim back to the last big rock.
  await page.keyboard.down('KeyE')
  for (let i = 0; i < 30 && (await read(page)).c.phase !== 'topple'; i++) await advance(page, 100)
  await page.keyboard.up('KeyE')
  await advance(page, 400)
  await page.screenshot({ path: 'test-results/creek-splash.png' })
  s = await read(page)
  expect(s.c.falls).toBe(1)
  for (let i = 0; i < 60 && (await read(page)).c.phase !== 'stand'; i++) await advance(page, 100)
  s = await read(page)
  expect(s.c.phase).toBe('stand')
  expect(s.c.at).toBe(s.c.checkpoint)

  // On to the far bank.
  for (let i = 0; i < 60; i++) {
    s = await read(page)
    if (!s.c.on || s.c.phase === 'done') break
    await balance(page, 400)
    await page.keyboard.press('Space')
    await advance(page, 450)
  }
  await advance(page, 1500)
  s = await read(page)
  expect(s.games.lastResult?.name).toBe('Cross the Creek')
  expect(s.games.lastResult?.completed).toBe(true)
  expect(s.c.on).toBe(false)
  await page.screenshot({ path: 'test-results/creek-result.png' })
  // A finished crossing leaves a ghost for next time.
  expect(await page.evaluate(() => !!localStorage.getItem('farm-adventure:creek-ghost:little'))).toBe(true)
})

test('Crawdad Catch: the second tab, crawdads out, S turns round, a minute for points', async ({ page }) => {
  test.setTimeout(600_000)
  await openAt(page, -411.6, -448.4, 135)
  await advance(page, 600)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await page.keyboard.press('ArrowRight')
  await advance(page, 200)
  await expect(page.locator('.minigame-card')).toContainText(/Crawdad Catch/)
  await page.keyboard.press('KeyE')
  await advance(page, 3600)
  let s = await read(page)
  expect(s.games.running?.id).toBe('creek-catch')
  expect(s.c.mode).toBe('catch')
  expect(s.c.crawdadsOut?.length).toBe(3)
  await expect(page.locator('.minigame-keys')).toContainText(/turn round/i)
  // Hop out, then hold S: you turn to face the bank.
  await balance(page, 400)
  await page.keyboard.press('Space')
  await advance(page, 900)
  await balance(page, 300)
  await page.keyboard.down('KeyS')
  await advance(page, 100)
  await page.keyboard.up('KeyS')
  await advance(page, 600)
  s = await read(page)
  expect(s.c.dir).toBe(-1)
  // Wait out the minute: a points result.
  for (let i = 0; i < 20 && (await read(page)).c.on; i++) await advance(page, 4000)
  await advance(page, 1000)
  s = await read(page)
  expect(s.games.lastResult?.name).toBe('Crawdad Catch')
  expect(s.games.lastResult?.completed).toBe(true)
})

test('Cross the Creek: the stones from the bank, outside the game', async ({ page }) => {
  test.setTimeout(180_000)
  await openAt(page, -409, -451, 135)
  await advance(page, 1500)
  await page.screenshot({ path: 'test-results/creek-bank.png' })
  const s = await read(page)
  expect(s.c.on).toBe(false)
})
