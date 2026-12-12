import { test, expect } from '@playwright/test'
import { openAt, advance, state } from './game'

/** Egg Raid, the snake game at the rocks by the red hen house (src/games/eggs). */
interface Eggs {
  level: string; belly: number; banked: number; score: number; pecks: number; length: number
  eggs: { x: number; z: number; kind: string; alive: boolean; box: boolean }[]
  chickens: { kind: string; x: number; z: number; mode: string }[]
  den: { x: number; z: number; r: number }
  mission: { have: number; done: boolean }
  juice: Record<string, number>
}
interface Games { running: { id: string; phase: string; score: number; level: string | null } | null }
interface P { position: [number, number, number]; speed: number; animal: { id: string } | null }
const read = async (page: import('@playwright/test').Page) => {
  const s = await state(page)
  return { games: s.games as Games, eggs: s.eggs as Eggs | null, player: s.player as P }
}
const COOP = { x: -168.2, z: -535.2 }

test('Egg Raid: card with three snakes, start as the snake, hens and eggs out, slither to the hen house, R quits', async ({ page }) => {
  test.setTimeout(300_000)
  // Just north of the start ring (-174.6, -560.6), looking south at the chicken coop.
  await openAt(page, -174.6, -561.8, 198)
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
  expect(s.eggs!.eggs.filter((e) => e.alive && e.box).length).toBeGreaterThanOrEqual(2)
  // The round's hen is one of the farm flock, taken over for the game.
  expect(((await state(page)).chickens as { claimed: number }).claimed).toBe(1)
  expect(s.eggs!.eggs.filter((e) => e.alive && !e.box).length).toBe(11) // 8 yard nests, two of them clutches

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

  await expect(page.locator('.minigame-mission')).toContainText(/3 eggs/i)
  expect(s.eggs!.juice.clod).toBeGreaterThan(0) // grass flicks up as you slither

  // Steer to the nearest egg on the ground with the keys (camera-relative), and swallow it.
  const keysFor = (fx: number, fz: number, wx: number, wz: number) => {
    const rx = -fz, rz = fx
    const f = fx * wx + fz * wz, r = rx * wx + rz * wz, n = Math.hypot(f, r) || 1
    const k: string[] = []
    if (f / n > 0.38) k.push('KeyW'); else if (f / n < -0.38) k.push('KeyS')
    if (r / n > 0.38) k.push('KeyD'); else if (r / n < -0.38) k.push('KeyA')
    return k
  }
  let held: string[] = []
  const gulpsBefore = s.eggs!.juice.clod
  let belly = 0
  for (let i = 0; i < 160 && belly === 0; i++) {
    const st = await state(page)
    const e = st.eggs as Eggs, p = (st.player as P).position, cam = st.camera.position
    belly = e.belly
    const egg = e.eggs.filter((x) => x.alive && !x.box && x.kind !== 'rotten').sort((a, b) => Math.hypot(a.x - p[0], a.z - p[2]) - Math.hypot(b.x - p[0], b.z - p[2]))[0]
    if (!egg) break
    const fx = p[0] - cam[0], fz = p[2] - cam[2], fl = Math.hypot(fx, fz) || 1
    const want = keysFor(fx / fl, fz / fl, egg.x - p[0], egg.z - p[2])
    for (const k of held) if (!want.includes(k)) await page.keyboard.up(k)
    for (const k of want) if (!held.includes(k)) await page.keyboard.down(k)
    held = want
    await advance(page, 120)
  }
  for (const k of held) await page.keyboard.up(k)
  await advance(page, 200)
  s = await read(page)
  expect(s.eggs!.belly).toBeGreaterThan(0)
  expect(s.eggs!.juice.clod).toBeGreaterThan(gulpsBefore) // shell bits
  expect(s.eggs!.juice.ring).toBeGreaterThan(0)
  expect(s.eggs!.juice.popup).toBeGreaterThan(0)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/eggs-gulp.png' })

  // R quits: you're you again, the round's state is gone.
  await page.keyboard.press('KeyR')
  await advance(page, 500)
  s = await read(page)
  expect(s.games.running).toBeNull()
  expect(s.eggs).toBeNull()
  expect(s.player.animal).toBeNull()
  expect(((await state(page)).chickens as { claimed: number }).claimed).toBe(0)
})
