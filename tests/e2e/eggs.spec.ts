import { test, expect } from '@playwright/test'
import { openAt, advance, state } from './game'

/** Egg Raid, the snake game at the rocks by the red hen house (src/games/eggs). */
interface Eggs {
  level: string; belly: number; banked: number; score: number; pecks: number; length: number
  eggs: { x: number; z: number; kind: string; alive: boolean; box: boolean }[]
  chickens: { kind: string; x: number; z: number; mode: string }[]
  den: { x: number; z: number; r: number }
}
interface Games { running: { id: string; phase: string; score: number; level: string | null } | null }
interface P { position: [number, number, number]; speed: number; animal: { id: string } | null }
const read = async (page: import('@playwright/test').Page) => {
  const s = await state(page)
  return { games: s.games as Games, eggs: s.eggs as Eggs | null, player: s.player as P }
}
const COOP = { x: -191.7, z: -548.7 }

test('Egg Raid: card with three snakes, start as the snake, hens and eggs out, slither to the hen house, R quits', async ({ page }) => {
  test.setTimeout(300_000)
  // Just north of the start ring (-204.4, -573), looking south-east at the hen house.
  await openAt(page, -204.4, -574.2, 208)
  await advance(page, 500)
  await expect(page.locator('.prompt')).toContainText(/egg raid/i)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/eggs-coop.png' })

  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/eggs/i)
  await expect(card).toContainText(/Hatchling/)
  await expect(card).toContainText(/Rat snake/)
  await expect(card).toContainText(/King of the coop/)
  // ↑ to the easiest snake: Hatchling (no pecking, the way to the eggs shows).
  await page.keyboard.press('ArrowUp')
  await advance(page, 200)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/eggs-card.png' })
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  let s = await read(page)
  expect(s.games.running?.id).toBe('egg-raid')
  expect(s.games.running?.level).toBe('hatchling')
  expect(s.player.animal?.id).toBe('snake')
  expect(s.eggs!.chickens.filter((c) => c.kind === 'hen')).toHaveLength(1)
  expect(s.eggs!.eggs.filter((e) => e.alive && e.box).length).toBeGreaterThanOrEqual(3)
  expect(s.eggs!.eggs.filter((e) => e.alive && !e.box).length).toBe(6)

  await advance(page, 3200)
  s = await read(page)
  expect(s.games.running?.phase).toBe('running')
  await expect(page.locator('.minigame-keys')).toContainText(/strike/i)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/eggs-start.png' })

  // W slithers towards the hen house (the round points the camera at it).
  const d0 = Math.hypot(s.player.position[0] - COOP.x, s.player.position[2] - COOP.z)
  await page.keyboard.down('KeyW')
  for (let i = 0; i < 30; i++) await advance(page, 100)
  await page.keyboard.up('KeyW')
  await advance(page, 300)
  s = await read(page)
  const d1 = Math.hypot(s.player.position[0] - COOP.x, s.player.position[2] - COOP.z)
  expect(d0 - d1).toBeGreaterThan(4)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/eggs-play.png' })

  // R quits: you're you again, the round's state is gone.
  await page.keyboard.press('KeyR')
  await advance(page, 500)
  s = await read(page)
  expect(s.games.running).toBeNull()
  expect(s.eggs).toBeNull()
  expect(s.player.animal).toBeNull()
})
