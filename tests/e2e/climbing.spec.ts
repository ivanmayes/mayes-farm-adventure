import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state } from './game'

/** Bluff climbing on the bluff in the north woods (src/games/climbing): Phoebe Ledge, start card, climb, a fall, the top. */
interface Climbing { on: boolean; phase: string; route: string | null; level: string | null; grip: number | null; falls: number; height: number | null; dyno: number | null; aim: { l: number; r: number; any: number } }
interface ClimbGame { routes: { id: string; start: { x: number; z: number } }[] }
interface Games { running: { id: string; phase: string; level: string | null } | null; lastResult: { name: string; value: number; completed: boolean; level: string | null } | null }
const read = async (page: Page) => {
  const s = await state(page)
  return { c: (s.player as { climbing: Climbing }).climbing, games: s.games as Games, game: s.climbingGame as ClimbGame }
}

test('Phoebe Ledge: card, on the wall, climb with Space, let go and get lowered, climb again to the top', async ({ page }) => {
  test.setTimeout(600_000)
  // This player has had the lesson and every tip already (the coach has its own test: climbing-coach.spec.ts).
  await page.addInitScript(() => localStorage.setItem('farm-adventure:climbing:coach:Explorer', JSON.stringify({ lesson: true, tips: ['rest', 'chalk', 'jump', 'loose', 'fossil', 'fall'] })))
  await openAt(page, 506, 47, 290)
  await advance(page, 300)
  let s = await read(page)
  const start = s.game.routes.find((r) => r.id === 'phoebe')!.start
  // Only the hash changes, so reload to spawn there.
  await openAt(page, start.x, start.z, 110)
  await page.reload()
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 500)
  await expect(page.locator('.prompt')).toContainText(/Phoebe Ledge/)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/Kid/)
  await expect(card).toContainText(/Climber/)
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  s = await read(page)
  expect(s.games.running?.id).toBe('climb-phoebe')
  expect(s.c.on).toBe(true)
  expect(s.c.route).toBe('phoebe')
  expect(s.c.aim.any).toBe(-1) // locked during the countdown
  await advance(page, 3200)
  s = await read(page)
  expect(s.games.running?.phase).toBe('running')
  expect(s.c.aim.any).toBeGreaterThan(1)
  await expect(page.locator('.minigame-keys')).toContainText(/pick a hold/i)

  // A few moves up, then hold Backspace: the top rope lowers you to the ground and the run ends.
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Space'); await advance(page, 650) }
  s = await read(page)
  expect(s.c.height!).toBeGreaterThan(3)
  await page.screenshot({ path: 'test-results/climbing-wall.png' })
  await page.keyboard.down('Backspace')
  await advance(page, 1100)
  await page.keyboard.up('Backspace')
  for (let i = 0; i < 40 && (await read(page)).c.on; i++) await advance(page, 250)
  s = await read(page)
  expect(s.c.on).toBe(false)
  expect(s.games.lastResult?.completed).toBe(false)

  // Again, all the way: Space only, chalk when low, catching any jump in its window.
  await advance(page, 1500)
  // E: (closes the results card,) opens the start card, starts.
  for (let i = 0; i < 4 && !(await read(page)).games.running; i++) { await page.keyboard.press('KeyE'); await advance(page, 300) }
  s = await read(page)
  expect(s.games.running?.id).toBe('climb-phoebe')
  await advance(page, 3300)
  let shot = false
  for (let i = 0; i < 160; i++) {
    s = await read(page)
    if (!s.c.on) break
    if (s.c.dyno !== null) { if (s.c.dyno > 0.55) await page.keyboard.press('Space'); await advance(page, 60); continue }
    if ((s.c.grip ?? 100) < 22) await page.keyboard.press('KeyC')
    await page.keyboard.press('Space')
    await advance(page, 650)
    if (!shot && (s.c.height ?? 0) > 14) { await page.screenshot({ path: 'test-results/climbing-high.png' }); shot = true }
  }
  await advance(page, 1500)
  s = await read(page)
  expect(s.games.lastResult?.name).toBe('Phoebe Ledge')
  expect(s.games.lastResult?.completed).toBe(true)
  expect(s.c.on).toBe(false)
  // Stood on top of the bluff, well above the foot.
  expect(s.c.phase).toBe('topout')
  const top = (await state(page)).player as { position: [number, number, number] }
  expect(top.position[1]).toBeGreaterThan(95)
  await page.screenshot({ path: 'test-results/climbing-top.png' })
})
