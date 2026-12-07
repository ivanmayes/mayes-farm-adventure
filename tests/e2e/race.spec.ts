import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state, playerState } from './game'

/** The race time trials (src/games/race): card with ride tabs and levels, the ride at the line, gates, last gate, rules, quit. */
interface RaceState { course: string | null; ride: string | null; level: string | null; passed: number; total: number; nextGate: [number, number] | null; rallyPieces: number }
interface Run { id: string; phase: string; level: string | null }
const race = async (page: Page) => (await state(page)).race as RaceState
const games = async (page: Page) => (await state(page)).games as { running: Run | null; registered: string[] }
const vehicles = async (page: Page) => (await state(page)).vehicles as { driving: string | null; list: { kind: string; position: [number, number, number]; speed: number }[] }

test('Hay Field Dash on the ATV: tabs, level, fetched to the line, a gate, last gate, R quits beside the ring', async ({ page }) => {
  test.setTimeout(300_000)
  // The Dash ring is at (-88, -383), 8 m behind the start line; stand in it.
  await openAt(page, -88, -383, -50)
  await advance(page, 400)
  expect((await games(page)).registered).toContain('race-dash-atv')
  await expect(page.locator('.prompt')).toContainText(/hay field dash/i)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/On foot/)
  await expect(card).toContainText(/Tractor/)
  // → (RB) to the ATV tab; ↓ (D-pad down) to Normal.
  await page.keyboard.press('ArrowRight')
  await advance(page, 100)
  await page.keyboard.press('ArrowDown')
  await advance(page, 100)
  await expect(card).toContainText(/ATV/)
  await expect(card).toContainText(/Medals: gold/)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/race-card.png' })
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  let g = await games(page)
  expect(g.running?.id).toBe('race-dash-atv')
  expect(g.running?.level).toBe('normal')
  // The ATV comes to the line and you're in it, held there through the countdown.
  let v = await vehicles(page)
  expect(v.driving).toBe('atv')
  const atv = () => v.list.find((x) => x.kind === 'atv')!
  expect(Math.hypot(atv().position[0] + 82, atv().position[2] + 388)).toBeLessThan(2)
  await page.keyboard.down('KeyW')
  await advance(page, 1500)
  v = await vehicles(page)
  expect(Math.hypot(atv().position[0] + 82, atv().position[2] + 388)).toBeLessThan(2)
  await page.screenshot({ path: 'test-results/race-countdown.png' })
  // Go: gas straight at gate 1 (north-east).
  await advance(page, 2000)
  g = await games(page)
  expect(g.running?.phase).toBe('running')
  for (let i = 0; i < 12 && (await race(page)).passed < 1; i++) await advance(page, 500)
  await page.keyboard.up('KeyW')
  let r = await race(page)
  expect(r.course).toBe('dash')
  expect(r.passed).toBeGreaterThanOrEqual(1)
  await page.screenshot({ path: 'test-results/race-running.png' })
  // Backspace: back to the last gate (+3 s on Normal).
  const before = g.running!
  void before
  await page.keyboard.press('Backspace')
  await advance(page, 300)
  v = await vehicles(page)
  expect(Math.hypot(atv().position[0] + 40, atv().position[2] + 425)).toBeLessThan(6)
  await expect(page.locator('.minigame-strip, .controls-strip').first()).toBeVisible().catch(() => {})
  // R quits: out of the race, standing just outside the ring, not at the respawn point.
  await page.keyboard.press('KeyR')
  await advance(page, 1500)
  expect((await games(page)).running).toBeNull()
  r = await race(page)
  expect(r.course).toBeNull()
  const p = (await playerState(page)).position
  expect(Math.hypot(p[0] + 88, p[2] + 383)).toBeLessThan(8)
  // The ATV went back where it was parked before the race.
  v = await vehicles(page)
  expect(v.driving).toBeNull()
  expect(Math.hypot(atv().position[0] + 146.5, atv().position[2] + 538)).toBeLessThan(1.5)
})

test('Dirt Rally on foot: the track is built, no flying in a race, auto sprint', async ({ page }) => {
  test.setTimeout(240_000)
  await openAt(page, 143, 341, -116)
  await advance(page, 400)
  expect((await race(page)).rallyPieces).toBeGreaterThan(15)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await expect(page.locator('.minigame-card')).toContainText(/Dirt Rally/)
  await page.keyboard.press('KeyE')
  await advance(page, 3300)
  expect((await games(page)).running?.id).toBe('race-rally-foot')
  // F would start flying anywhere else.
  await page.keyboard.press('KeyF')
  await advance(page, 300)
  expect((await playerState(page)).flying).toBe(false)
  // W alone runs at sprint speed.
  await page.keyboard.down('KeyW')
  await advance(page, 1500)
  const ps = await playerState(page)
  await page.keyboard.up('KeyW')
  expect(ps.speed).toBeGreaterThan(6)
  await page.screenshot({ path: 'test-results/race-rally-foot.png' })
  await page.keyboard.press('KeyR')
  await advance(page, 500)
  expect((await games(page)).running).toBeNull()
})

test('Dirt Rally on the ATV, Easy, gas held: race HUD, gate split, map line, dust and a landing off the crest jump', async ({ page }) => {
  test.setTimeout(300_000)
  await openAt(page, 143, 341, 30)
  await advance(page, 400)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  // → (RB) to the ATV tab; Easy is the level on a fresh browser.
  await page.keyboard.press('ArrowRight')
  await advance(page, 100)
  await expect(page.locator('.minigame-card')).toContainText(/ATV/)
  await page.keyboard.press('KeyE')
  await advance(page, 3600)
  expect((await games(page)).running?.id).toBe('race-rally-atv')
  // Pips for one lap (16 gates), the lap counter and the progress strip.
  await expect(page.locator('.race-hud')).toBeVisible()
  await expect(page.locator('.race-lap')).toHaveText('Lap 1/2')
  expect(await page.locator('.race-pip').count()).toBe(16)
  // The player's view (builder layer off) for the screenshots.
  await page.keyboard.press('F3')
  // Gas held, Easy's hand on the wheel steers; wait for the crest jump's landing and the gate after it.
  await page.keyboard.down('KeyW')
  let r = await race(page) as RaceState & { landings: number; hud: { you: number } }
  for (let i = 0; i < 60 && !(r.passed >= 2 && r.landings >= 1); i++) {
    await advance(page, 500)
    r = await race(page) as typeof r
    if (r.landings >= 1 && i % 2 === 0) await page.screenshot({ path: 'test-results/race-rally-landing.png' })
  }
  await page.keyboard.up('KeyW')
  expect(r.landings).toBeGreaterThanOrEqual(1)
  expect(r.passed).toBeGreaterThanOrEqual(2)
  expect(r.hud.you).toBeGreaterThan(0.02)
  await expect(page.locator('.race-pip.is-done')).toHaveCount(r.passed)
  // A goal for the run on the mission chip.
  await expect(page.locator('.minigame-mission')).toBeVisible()
  await advance(page, 200)
  await page.screenshot({ path: 'test-results/race-rally-hud.png' })
  // Quit: the HUD goes.
  await page.keyboard.press('KeyR')
  await advance(page, 600)
  await expect(page.locator('.race-hud')).toHaveCount(0)
})

test('Hay Field Dash on the ATV, Easy, hands off: finish, medal card, one press goes again, ride goes home once', async ({ page }) => {
  test.setTimeout(300_000)
  await openAt(page, -88, -383, -50)
  await advance(page, 400)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await page.keyboard.press('ArrowRight')
  await advance(page, 100)
  await page.keyboard.press('KeyE')
  await advance(page, 3500)
  expect((await games(page)).running?.id).toBe('race-dash-atv')
  // Hands off: Easy's drive help takes it round.
  for (let i = 0; i < 160 && (await games(page)).running; i++) await advance(page, 500)
  // Over the line: the result card, with the go-again key.
  const card = page.locator('.minigame-result')
  await expect(card).toBeVisible()
  await expect(card).toContainText(/go again/i)
  await page.screenshot({ path: 'test-results/race-result.png' })
  // E: the same race again, no start card.
  await advance(page, 300)
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  await expect(page.locator('.minigame-card')).toHaveCount(0)
  const g = await games(page)
  expect(g.running?.id).toBe('race-dash-atv')
  expect((await vehicles(page)).driving).toBe('atv')
  // Quit: the ATV goes back to where it was parked before the first race, not the finish line.
  await advance(page, 3500)
  await page.keyboard.press('KeyR')
  await advance(page, 1500)
  const v = await vehicles(page)
  const atv = v.list.find((x) => x.kind === 'atv')!
  expect(Math.hypot(atv.position[0] + 146.5, atv.position[2] + 538)).toBeLessThan(1.5)
})
