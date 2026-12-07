import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state, playerState } from './game'

/** Rocks at the big pond (src/games/rocks): pick up, aim with the arc, throw, the skip board, a game's start card. */
interface RocksState {
  holding: 'flat' | 'big' | null; inHand: number; tilt: number; assist: string; arc: number; hops: number; thrown: number
  last: { skips: number; far: boolean; release: string } | null
  board: { name: string; throw?: number; skipIt?: number }[]
}
interface GamesState { running: { id: string; phase: string } | null; registered: string[] }
const rocks = async (page: Page) => (await state(page)).rocks as RocksState
const games = async (page: Page) => (await state(page)).games as GamesState

// Layout (src/games/rocks/layout.ts): big pond water from x 349 to 389 at z 505.
const FLAT_PILE: [number, number] = [338.5, 498]
const SKIP_RING: [number, number] = [342, 505] // one ring for all three games (card tabs)
const EAST = 270 // yawDeg: 0 = north, 90 = west
const LT = 6, RT = 7
const trigger = (page: Page, i: number, v: number) => page.evaluate(([i, v]) => {
  const b = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad.buttons[i]
  b.value = v
  b.pressed = v > 0.5
}, [i, v])
const stick = (page: Page, y: number) => page.evaluate((y) => {
  (window as unknown as { __pad: { axes: number[] } }).__pad.axes[3] = y
}, y)

test('pick up flat stones, aim shows the arc, a throw skips and lands on the board under your name', async ({ page }) => {
  test.setTimeout(180_000)
  await page.addInitScript(() => {
    // A stand-in controller: headless Chrome won't lock the pointer, so aim and throw with LT / RT.
    const btn = () => ({ pressed: false, touched: false, value: 0 })
    const pad = { id: 'Test pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn) }
    ;(window as unknown as { __pad: typeof pad }).__pad = pad
    navigator.getGamepads = () => [pad as unknown as Gamepad]
    if (sessionStorage.getItem('rocks-e2e')) return // only the first load starts clean
    sessionStorage.setItem('rocks-e2e', '1')
    localStorage.setItem('farm-adventure:rocks:assist', 'easy')
    localStorage.removeItem('farm-adventure:board:rocks')
  })
  await openAt(page, ...FLAT_PILE, EAST)
  await advance(page, 400)
  await expect(page.locator('.prompt')).toContainText(/pick up flat stones/i)
  await page.keyboard.press('KeyE')
  await advance(page, 900)
  let r = await rocks(page)
  expect(r.holding).toBe('flat')
  expect(r.inHand).toBe(5)
  expect(r.assist).toBe('easy')
  await expect(page.locator('.minigame-keys')).toContainText(/tilt the stone/i)

  // Walk to the water's edge, then aim (LT) and throw (hold RT, let go when full).
  await page.keyboard.down('KeyW')
  await advance(page, 900)
  await page.keyboard.up('KeyW')
  await trigger(page, LT, 1)
  await stick(page, -0.7) // look up a little so the arc reaches the water
  await advance(page, 250)
  await stick(page, 0)
  await advance(page, 100)
  r = await rocks(page)
  expect(r.arc).toBeGreaterThan(3)
  expect(r.hops).toBeGreaterThan(0) // dots on the water where it will skip
  await page.screenshot({ path: 'test-results/rocks-aim.png' })
  await trigger(page, RT, 1)
  await advance(page, 850)
  await trigger(page, RT, 0)
  await advance(page, 100)
  await trigger(page, LT, 0)
  await advance(page, 700)
  await page.screenshot({ path: 'test-results/rocks-skipping.png' })
  await advance(page, 6000)
  r = await rocks(page)
  expect(r.thrown).toBe(1)
  expect(r.inHand).toBe(4)
  expect(r.last).not.toBeNull()
  expect(r.last!.skips).toBeGreaterThan(0)
  expect(r.board[0]?.name).toBe('Explorer')
  expect(r.board[0]?.throw).toBe(r.last!.skips)

  // The board is kept in the browser: still there after a reload, and the stones are not.
  const best = r.board[0].throw
  await page.reload()
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 300)
  r = await rocks(page)
  expect(r.holding).toBeNull()
  expect(r.board[0]?.name).toBe('Explorer')
  expect(r.board[0]?.throw).toBe(best)
})

test('the skip board survives a reload and shows each player', async ({ page }) => {
  test.setTimeout(120_000)
  await openAt(page, 336, 503, EAST)
  await page.evaluate(() => localStorage.setItem('farm-adventure:board:rocks', JSON.stringify({
    v: 1, rows: { Cora: { name: 'Cora', best: { throw: 12, skipIt: 64 }, at: {} }, Roland: { name: 'Roland', best: { throw: 7 }, at: {} } },
  })))
  await page.reload()
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 300)
  const r = await rocks(page)
  expect(r.board.map((b) => b.name)).toEqual(['Cora', 'Roland'])
  expect(r.board[0].skipIt).toBe(64)
  await page.screenshot({ path: 'test-results/rocks-board.png' })
})

test('Skip it: E opens the card, E starts with five stones, R quits beside the ring', async ({ page }) => {
  test.setTimeout(120_000)
  await openAt(page, ...SKIP_RING, EAST)
  await advance(page, 400)
  expect((await games(page)).registered).toEqual(expect.arrayContaining(['skip-it', 'knock-cans', 'big-splash']))
  await expect(page.locator('.prompt')).toContainText(/rock throwing/i)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/every skip on the water is 1 point/i)
  await expect(card).toContainText(/tilt the stone/i)
  await page.screenshot({ path: 'test-results/rocks-card.png' })
  await page.keyboard.press('KeyE')
  await advance(page, 3300)
  const g = await games(page)
  expect(g.running?.id).toBe('skip-it')
  expect(g.running?.phase).toBe('running')
  const r = await rocks(page)
  expect(r.holding).toBe('flat')
  expect(r.inHand).toBe(5)
  await expect(page.locator('.minigame')).toContainText(/stones left: 5/i)
  await page.keyboard.press('KeyR')
  await advance(page, 500)
  expect((await games(page)).running).toBeNull()
  expect((await rocks(page)).holding).toBeNull()
  // Quit leaves you just outside this ring (radius 1.4 + 1.2), not at the respawn point.
  const [x, , z] = (await playerState(page)).position
  const d = Math.hypot(x - SKIP_RING[0], z - SKIP_RING[1])
  expect(d).toBeGreaterThan(1.4)
  expect(d).toBeLessThan(4)
})
