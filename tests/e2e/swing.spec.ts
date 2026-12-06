import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, playerState, state } from './game'

/** The tree swing on the porch-side broadleaf (src/world/swings.ts, src/games/swing/). */
interface SwingState {
  seated: boolean; inFlight: boolean; mode: string; level: string; theta: number; omega: number
  amplitudeDeg: number; releaseWindow: boolean; lastPump: string; lastDistance: number | null
}
const swing = async (page: Page) => ((await state(page)).player as { swing: SwingState }).swing
const games = async (page: Page) => (await state(page)).games as { running: { id: string; phase: string; score: number } | null; lastResult: { value: number; completed: boolean } | null }
const cardTitle = (page: Page) => page.locator('#minigame-card-title')

/** The start ring, 3 m north-east of the seat, looking back at the swing. */
const RING: [number, number, number] = [-97.46, -521.5, 140]

/**
 * Pump until the swing is this high. Software rendering draws a frame per advance, so
 * press every 0.35 s instead of timing each turnaround: Easy counts any press in the
 * outer half of a swing, one per half swing.
 */
async function pumpTo(page: Page, deg: number) {
  for (let i = 0; i < 80; i++) {
    const s = await swing(page)
    if (s.amplitudeDeg >= deg) return s
    await page.keyboard.press('Space')
    await advance(page, 350)
  }
  throw new Error('never got high enough')
}

async function waitFor(page: Page, ok: (s: SwingState) => boolean, step = 100, ms = 6000) {
  for (let i = 0; i < ms / step; i++) {
    const s = await swing(page)
    if (ok(s)) return s
    await advance(page, step)
  }
  throw new Error('timed out')
}

/** On the way forward, past the bottom. */
const goingForward = (s: SwingState) => s.omega > 0 && s.theta > 12 && s.theta < 45

test('one ring, tabbed card: Swing Jump pump, let go, land, quit beside the ring', async ({ page }) => {
  test.setTimeout(600_000)
  await openAt(page, ...RING)
  await advance(page, 400)
  await expect(page.locator('.prompt')).toContainText('start Tree swing')
  await page.keyboard.press('KeyE')
  await advance(page, 100)
  await expect(cardTitle(page)).toHaveText('Free swing')
  await expect(page.getByRole('tab')).toHaveCount(3)
  await page.keyboard.press('ArrowRight')
  await advance(page, 100)
  await expect(cardTitle(page)).toHaveText('Swing Jump')
  await expect(page.getByRole('tab', { selected: true })).toHaveText('Swing Jump')
  await expect(page.locator('.minigame-board-row.is-on')).toContainText('Easy')
  await page.keyboard.press('KeyX')
  await advance(page, 100)
  await expect(page.locator('.minigame-board-row.is-on')).toContainText('Pro')
  await page.keyboard.press('KeyX')
  await advance(page, 100)
  await expect(page.locator('.minigame-board-row.is-on')).toContainText('Easy')
  await page.screenshot({ path: 'test-results/swing-card.png' })

  await page.keyboard.press('KeyE')
  await advance(page, 3300)
  expect((await games(page)).running?.id).toBe('swing-jump')
  let s = await swing(page)
  expect(s.seated).toBe(true)
  expect(s.level).toBe('easy')

  s = await pumpTo(page, 55)
  expect(s.amplitudeDeg).toBeLessThanOrEqual(75.5) // Easy cap
  await page.screenshot({ path: 'test-results/swing-seated.png' })
  await waitFor(page, goingForward, 50)
  await page.keyboard.press('Enter')
  await advance(page, 200)
  s = await swing(page)
  expect(s.inFlight).toBe(true)
  await page.screenshot({ path: 'test-results/swing-flight.png' })
  s = await waitFor(page, (x) => !x.inFlight, 200)
  expect(s.lastDistance).toBeGreaterThan(2)
  const p = await playerState(page)
  expect(p.flying).toBe(false)
  await advance(page, 400)
  await page.screenshot({ path: 'test-results/swing-landed.png' })

  // Back on the seat for jump 2, then R quits beside the ring.
  await waitFor(page, (x) => x.seated, 400, 3000)
  await page.keyboard.press('KeyR')
  await advance(page, 300)
  expect((await games(page)).running).toBeNull()
  expect((await swing(page)).seated).toBe(false)
  const q = await playerState(page)
  const d = Math.hypot(q.position[0] - RING[0], q.position[2] - RING[1])
  expect(d).toBeGreaterThan(1.4)
  expect(d).toBeLessThan(4)
})

test('Shoe Kick: bale out on the lawn, kick a boot, still seated', async ({ page }) => {
  test.setTimeout(600_000)
  await openAt(page, ...RING)
  await advance(page, 400)
  await page.keyboard.press('KeyE')
  await advance(page, 100)
  await page.keyboard.press('ArrowLeft')
  await advance(page, 100)
  await expect(cardTitle(page)).toHaveText('Shoe Kick')
  await page.keyboard.press('Enter')
  await advance(page, 3300)
  expect((await games(page)).running?.id).toBe('swing-shoe-kick')
  await pumpTo(page, 50)
  await page.screenshot({ path: 'test-results/swing-shoe-kick.png' })
  await waitFor(page, goingForward, 50)
  await page.keyboard.press('Enter')
  await advance(page, 2500)
  const s = await swing(page)
  expect(s.seated).toBe(true)
  expect(s.inFlight).toBe(false)
  await expect(page.locator('.minigame-status')).toContainText('Boot 2 of 5')
})
