import { test, expect } from '@playwright/test'
import { openAt, advance, state } from './game'

/** Garden Guard, the whack-a-mole bed on the north hay field (src/games/whack). */
interface Whack { level: string; carrots: number; bonks: number; swings: number; swinging: boolean; rush: boolean; mission: { text: string; done: number; total: number } | null; ladder: number; shown: { clods: number; popups: number; rings: number; tugs: number }; holes: { x: number; z: number; up: boolean; kind: string }[] }
interface Games { running: { id: string; phase: string; score: number; level: string | null } | null; lastResult: { value: number; level: string | null } | null }
const read = async (page: import('@playwright/test').Page) => {
  const s = await state(page)
  return { games: s.games as Games, whack: s.whack as Whack | null }
}

test('Garden Guard: card with a board per level, swing the mallet, bonk a mole, quit by the ring', async ({ page }) => {
  test.setTimeout(300_000)
  // Just north of the start ring (-310, -451.6), facing south over the bed.
  await openAt(page, -310, -452.4, 180)
  await advance(page, 500)
  await expect(page.locator('.prompt')).toContainText(/garden guard/i)

  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/carrots/i)
  await expect(card).toContainText(/Garden guard/)
  await expect(card).toContainText(/Little farmer/)
  await expect(card).toContainText(/Mole storm/)
  // ↑ steps to the easier level: Little farmer (the moles don't steal, the swing helps most).
  await page.keyboard.press('ArrowUp')
  await advance(page, 200)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/whack-card.png' })
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  let s = await read(page)
  expect(s.games.running?.id).toBe('garden-guard')
  expect(s.games.running?.level).toBe('little')
  expect(s.whack?.carrots).toBe(6)

  await advance(page, 3200)
  s = await read(page)
  expect(s.games.running?.phase).toBe('running')
  await expect(page.locator('.minigame-keys')).toContainText(/swing the mallet/i)

  // Walk into the middle of the bed (hole 4) and swing at whatever pops up next to you.
  await page.keyboard.down('KeyW')
  for (let i = 0; i < 60; i++) {
    await advance(page, 100)
    const pz = ((await state(page)).player as { position: [number, number, number] }).position[2]
    if (pz > -445.5) break
  }
  await page.keyboard.up('KeyW')
  await advance(page, 400)
  const p0 = (await state(page)).player as { position: [number, number, number] }
  expect(Math.hypot(p0.position[0] + 310, p0.position[2] + 445)).toBeLessThan(2.5)
  let swings = 0
  for (let i = 0; i < 40 && (s.whack?.bonks ?? 0) === 0; i++) {
    const up = s.whack!.holes.find((h) => h.up && h.kind !== 'cat' && Math.hypot(h.x - p0.position[0], h.z - p0.position[2]) < 2.55)
    if (up) { await page.keyboard.press('KeyE'); swings++ }
    await advance(page, 400)
    s = await read(page)
    if (i === 6) await page.screenshot({ path: 'test-results/whack-play.png' })
  }
  // The bonk lands: dirt flies, a ring spreads, "+10" floats up.
  await advance(page, 60)
  await page.screenshot({ path: 'test-results/whack-bonk.png' })
  s = await read(page)
  expect(s.whack!.shown.popups).toBeGreaterThan(0)
  // The bonk squeak climbed a note, the round has a mission, and the HUD shows it and the Frenzy meter.
  expect(s.whack!.ladder).toBeGreaterThan(0)
  expect(s.whack!.mission?.text).toBe('Bonk 10 moles')
  expect(s.whack!.mission?.done).toBeGreaterThan(0)
  await expect(page.locator('.minigame-mission')).toContainText('Bonk 10 moles')
  await expect(page.locator('.minigame-meter')).toBeVisible()
  await expect(page.locator('.juice-praise')).toHaveText(/bonk|in a row|saved|gold/i)
  expect(s.whack!.shown.rings).toBeGreaterThan(0)
  expect(s.whack!.shown.clods).toBeGreaterThan(0)
  expect(s.whack!.swings).toBeGreaterThan(0)
  expect(swings).toBeGreaterThan(0)
  expect(s.whack!.bonks).toBeGreaterThan(0)
  expect(s.games.running!.score).toBeGreaterThan(0)
  expect(s.whack!.carrots).toBe(6) // Little farmer: no carrot thieves

  // R quits: nothing saved, standing just outside the ring.
  await page.keyboard.press('KeyR')
  await advance(page, 500)
  s = await read(page)
  expect(s.games.running).toBeNull()
  expect(s.whack).toBeNull()
  const p = (await state(page)).player as { position: [number, number, number] }
  const d = Math.hypot(p.position[0] + 310, p.position[2] + 451.6)
  expect(d).toBeGreaterThan(1.6)
  expect(d).toBeLessThan(5)
})

test('Garden Guard: an unguarded garden loses carrots to tugging moles, then the mole rush', async ({ page }) => {
  test.setTimeout(300_000)
  await openAt(page, -310, -452.4, 180)
  await advance(page, 500)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  // The card remembers the last level (Little farmer from the other test, or Garden guard): pick Garden guard.
  const card = page.locator('.minigame-card')
  await card.locator('[role=radio]', { hasText: 'Garden guard' }).click()
  await advance(page, 100)
  await page.keyboard.press('KeyE')
  await advance(page, 3500)
  let s = await read(page)
  expect(s.games.running?.id).toBe('garden-guard')
  expect(s.games.running?.level).toBe('guard')
  // Stand still for most of the round: moles get away with carrots.
  for (let i = 0; i < 30 && s.whack && s.whack.shown.tugs === 0; i++) { await advance(page, 500); s = await read(page) }
  expect(s.whack!.shown.tugs).toBeGreaterThan(0)
  expect(s.whack!.carrots).toBeLessThan(6)
  await advance(page, 300)
  await page.screenshot({ path: 'test-results/whack-tug.png' })
  for (let i = 0; i < 90 && s.whack && !s.whack.rush; i++) { await advance(page, 500); s = await read(page) }
  expect(s.whack === null || s.whack.rush).toBe(true)
  if (s.whack) await page.screenshot({ path: 'test-results/whack-rush.png' })
})
