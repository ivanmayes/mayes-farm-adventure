import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state, playerState } from './game'

/** Bale Dash (src/games/haying): the card's per-level board, the tractor fetched to the spur, spearing, stacking, quitting. */
interface Bale { i: number; x: number; z: number; rot: number; carried: boolean; slot: number | null; out: boolean }
interface Hay { running: boolean; level: string; stacked: number; nextSlot: number | null; carrying: number | null; bales: Bale[]; slots: [number, number, number][]; tractor: { x: number; z: number; heading: number; speed: number } | null; colliders: number; combo: number; juice: { clod: number; shake: number; popup: number; ring: number } }
const hay = async (page: Page) => (await state(page)).haying as Hay
const games = async (page: Page) => (await state(page)).games as { running: { id: string; phase: string; level: string | null } | null; registered: string[] }
const vehicles = async (page: Page) => (await state(page)).vehicles as { driving: string | null; list: { kind: string; position: [number, number, number]; upright: number }[] }

/** Puts the tractor `dist` m out from (x, z) along an axis rot, facing away from it, so reversing goes straight in. */
const stage = (page: Page, x: number, z: number, rot: number, dist: number) => {
  const ax = Math.cos(rot), az = -Math.sin(rot)
  return page.evaluate(([px, pz, h]) => window.__haying!.place(px, pz, h), [x + ax * dist, z + az * dist, Math.atan2(-ax, -az)])
}

test('Bale Dash on Helper: card board per level, tractor on the spur, spear a bale, stack it, R quits and the tractor goes home', async ({ page }) => {
  test.setTimeout(300_000)
  // The ring is on the machine shed apron at (128, -566).
  await openAt(page, 128, -566, 200)
  await advance(page, 400)
  expect((await games(page)).registered).toContain('bale-dash')
  // All seven bales lie in the field with colliders before any run.
  let h = await hay(page)
  expect(h.bales.filter((b) => !b.out)).toHaveLength(7)
  expect(h.colliders).toBe(7)
  await expect(page.locator('.prompt')).toContainText(/bale dash/i)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/Helper/)
  await expect(card).toContainText(/Farmer/)
  await expect(card).toContainText(/Pro/)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/haying-card.png' })
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  let g = await games(page)
  expect(g.running?.id).toBe('bale-dash')
  expect(g.running?.level).toBe('helper')
  // Helper plays the three bales nearest the gate; you're in the tractor on the spur.
  h = await hay(page)
  expect(h.bales.filter((b) => !b.out)).toHaveLength(3)
  expect((await vehicles(page)).driving).toBe('tractor')
  expect(Math.hypot(h.tractor!.x - 117, h.tractor!.z + 561)).toBeLessThan(2)
  await advance(page, 3300)
  expect((await games(page)).running?.phase).toBe('running')
  await page.screenshot({ path: 'test-results/haying-start.png' })

  // Back straight into bale 0 from 9 m out.
  const b0 = h.bales[0]
  await stage(page, b0.x, b0.z, b0.rot, 9)
  await advance(page, 300)
  await page.keyboard.down('KeyS')
  for (let i = 0; i < 20 && (await hay(page)).carrying === null; i++) await advance(page, 400)
  await page.keyboard.up('KeyS')
  h = await hay(page)
  expect(h.carrying).toBe(0)
  expect(h.colliders).toBe(2)
  // The spear threw hay and kicked the camera; the mission chip counts the round.
  expect(h.juice.clod).toBeGreaterThan(0)
  expect(h.juice.shake).toBeGreaterThan(0)
  await expect(page.locator('.minigame-mission')).toContainText('Stack 3 bales 0/3')
  await advance(page, 500)
  await page.screenshot({ path: 'test-results/haying-speared.png' })

  // To the row: 12 m out along the open lane, then back in. Helper drops it in by itself.
  const s0 = h.slots[0]
  await stage(page, s0[0], s0[1], s0[2], 12)
  await advance(page, 300)
  await page.keyboard.down('KeyS')
  for (let i = 0; i < 25 && (await hay(page)).stacked < 1; i++) await advance(page, 400)
  await page.keyboard.up('KeyS')
  h = await hay(page)
  expect(h.stacked).toBe(1)
  expect(h.bales[0].slot).toBe(0)
  // The stacked bale gets its collider once the tractor pulls clear (it would fling the tractor otherwise).
  expect(h.colliders).toBe(2)
  await page.keyboard.down('KeyW')
  for (let i = 0; i < 15 && (await hay(page)).colliders < 3; i++) await advance(page, 300)
  await page.keyboard.up('KeyW')
  h = await hay(page)
  expect(h.colliders).toBe(3)
  expect((await vehicles(page)).list.find((x) => x.kind === 'tractor')!.upright).toBeGreaterThan(0.9)
  // The stack chimed, ringed and popped up its count, and the chip moved on.
  expect(h.juice.popup).toBeGreaterThan(0)
  expect(h.juice.ring).toBeGreaterThan(0)
  expect(h.combo).toBe(1)
  await expect(page.locator('.minigame-mission')).toContainText('1/3')
  await advance(page, 600)
  await page.screenshot({ path: 'test-results/haying-stacked.png' })

  // R quits: out of the game beside the ring; the tractor goes back to its spot by the house.
  await page.keyboard.press('KeyR')
  for (let i = 0; i < 5; i++) await advance(page, 300)
  expect((await games(page)).running).toBeNull()
  const p = (await playerState(page)).position
  expect(Math.hypot(p[0] - 128, p[2] + 566)).toBeLessThan(8)
  const v = await vehicles(page)
  expect(v.driving).toBeNull()
  const t = v.list.find((x) => x.kind === 'tractor')!
  expect(Math.hypot(t.position[0] + 174, t.position[2] + 538)).toBeLessThan(2)
  // And the bales are back in the field.
  h = await hay(page)
  expect(h.stacked).toBe(0)
  expect(h.bales.filter((b) => !b.out && b.slot === null)).toHaveLength(7)
})
