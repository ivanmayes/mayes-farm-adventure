import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, hold, playerState, state } from './game'

/** The playable mole in the middle pasture (src/games/mole/). Den at (30, -190). */
interface MoleState {
  mode: '' | 'under' | 'up' | 'deep'
  x: number; z: number; eaten: number; hills: number; ridge: number; wormsAlive: number
  hawk: string; swoops: number
  deep: { r: number; c: number; eaten: number; found: string | null } | null
}
const moleOf = async (page: Page) => (await state(page)).mole as MoleState
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/mole-${name}.png` })

test('E at the den makes you the mole: burrow, pop up, the hawk, dig deep, and back', async ({ page }) => {
  test.setTimeout(400_000)
  // Just east of the den, looking west at it.
  await openAt(page, 31.5, -190, 90)
  await advance(page, 400)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  let m = await moleOf(page)
  expect(m.mode).toBe('under')
  expect((await state(page)).games).toBeTruthy()

  // Burrow west for 2 s: a ridge appears behind.
  await hold(page, 'KeyW', 2000)
  m = await moleOf(page)
  expect(m.ridge).toBeGreaterThan(10)
  expect(m.x).toBeLessThan(38)
  await page.keyboard.down('KeyD')
  await advance(page, 300)
  await page.keyboard.up('KeyD')
  await advance(page, 200)
  await shot(page, 'burrow')

  // Pop up; stay up and the hawk comes, then swoops you back under.
  await page.keyboard.press('Space')
  await advance(page, 300)
  expect((await moleOf(page)).mode).toBe('up')
  await shot(page, 'up')
  for (let i = 0; i < 16 && (await moleOf(page)).swoops === 0; i++) {
    await advance(page, 1000)
    if ((await moleOf(page)).hawk === 'circling' && i === 7) await shot(page, 'hawk')
  }
  m = await moleOf(page)
  expect(m.swoops).toBeGreaterThan(0)
  expect(m.mode).toBe('under')

  // C: the deep dig; S digs down.
  await page.keyboard.press('KeyC')
  await advance(page, 300)
  m = await moleOf(page)
  expect(m.mode).toBe('deep')
  const r0 = m.deep!.r
  await hold(page, 'KeyS', 700)
  await hold(page, 'KeyD', 700)
  m = await moleOf(page)
  expect(m.deep!.r + m.deep!.c).not.toBe(r0 + 12)
  await shot(page, 'deep')

  // C again: back near the surface. E: yourself again, standing where the mole was.
  await page.keyboard.press('KeyC')
  await advance(page, 300)
  expect((await moleOf(page)).mode).toBe('under')
  await page.keyboard.press('KeyE')
  await advance(page, 400)
  m = await moleOf(page)
  expect(m.mode).toBe('')
  const p = await playerState(page)
  expect(Math.hypot(p.position[0] - m.x, p.position[2] - m.z)).toBeLessThan(1)
  await shot(page, 'after')
})

test('Worm Hunt: E at the ring opens the card, Start makes you the mole, R quits and you stand by the ring', async ({ page }) => {
  test.setTimeout(300_000)
  await openAt(page, 36, -196, 0)
  await advance(page, 400)
  await shot(page, 'hunt-ring')
  await expect(page.locator('.prompt')).toContainText(/worm hunt/i)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await expect(page.locator('.minigame-card')).toContainText(/worm/i)
  await expect(page.locator('.minigame-card')).toContainText(/easy/i)
  await expect(page.locator('.minigame-card')).toContainText(/pro/i)
  await shot(page, 'hunt-card')
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  expect((await moleOf(page)).mode).toBe('under')
  await advance(page, 3200)
  const g = (await state(page)).games as { running: { id: string; phase: string } | null }
  expect(g.running?.id).toBe('worm-hunt')
  expect(g.running?.phase).toBe('running')
  // Worm sense shows the worms around.
  await page.keyboard.press('KeyQ')
  await advance(page, 300)
  await shot(page, 'hunt-sense')
  await page.keyboard.press('KeyR')
  await advance(page, 400)
  expect((await moleOf(page)).mode).toBe('')
  const p = await playerState(page)
  expect(Math.hypot(p.position[0] - 36, p.position[2] + 196)).toBeLessThan(5)
})

test('the treasure shelf by the den shows what the deep dig turned up', async ({ page }) => {
  test.setTimeout(120_000)
  await page.addInitScript(() => localStorage.setItem('farm-adventure:mole-treasures', JSON.stringify(['arrowhead', 'marble', 'horseshoe'])))
  // South of the shelf (den + (1.8, -0.6)), looking north with it to the right of the character.
  await openAt(page, 29.5, -186.5, 0)
  await advance(page, 600)
  await shot(page, 'shelf')
})

test('The animal picker makes you the mole where you stand, and B takes you back to the picker', async ({ page }) => {
  test.setTimeout(240_000)
  // The middle pasture, a little way from the den: grass, so the mole digs in right here.
  await openAt(page, 60, -200, 90)
  await advance(page, 400)
  const start = (await playerState(page)).position as [number, number, number]
  await page.keyboard.press('KeyB')
  await advance(page, 100)
  await expect(page.locator('.animal-picker')).toContainText(/mole/i)
  await page.keyboard.press('Digit7')
  await advance(page, 300)
  await expect(page.locator('.animal-picker')).toHaveCount(0)
  let m = await moleOf(page)
  expect(m.mode).toBe('under')
  expect(Math.hypot(m.x - start[0], m.z - start[2])).toBeLessThan(1)

  // It burrows like the den mole.
  await hold(page, 'KeyW', 1500)
  m = await moleOf(page)
  expect(m.ridge).toBeGreaterThan(5)
  await shot(page, 'picker-burrow')

  // B as the mole: climb out and open the picker on the mole entry; 8 is "Me".
  await page.keyboard.press('KeyB')
  await advance(page, 200)
  expect((await moleOf(page)).mode).toBe('')
  await expect(page.locator('.animal-picker-item').nth(6)).toHaveClass(/is-on/)
  await page.keyboard.press('Digit1')
  await advance(page, 300)
  expect(((await playerState(page)).animal as { id: string } | null)?.id).toBe('fox')

  // Fox -> mole -> back to me straight from the picker.
  await page.keyboard.press('KeyB')
  await advance(page, 100)
  await page.keyboard.press('Digit7')
  await advance(page, 300)
  expect((await moleOf(page)).mode).toBe('under')
  expect((await playerState(page)).animal).toBeNull()
  await page.keyboard.press('KeyB')
  await advance(page, 200)
  await page.keyboard.press('Digit8')
  await advance(page, 300)
  expect((await moleOf(page)).mode).toBe('')
  expect((await playerState(page)).animal).toBeNull()

})
