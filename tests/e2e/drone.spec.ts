import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state } from './game'

/** Haw's drone (src/games/drone): start card, take-off, cameras, quitting, and seeing it in the woods. */
interface DroneState {
  piloting: boolean; position: [number, number, number]; aboveGround: number; camera: string; assist: string; cutout: number; seeThroughPrograms: number; nextRing: number | null; inLeaves: boolean
  tilt: [number, number]; boosting: boolean; boosts: number[][]; fov: number; aim: { inside: boolean; off: number; ahead: number } | null
}
interface Run { id: string; phase: string }
const drone = async (page: Page) => (await state(page)).drone as DroneState
const games = async (page: Page) => (await state(page)).games as { running: Run | null; registered: string[] }
const player = async (page: Page) => (await state(page)).player as { position: [number, number, number] }

/** Starts a drone game from its start ring (E for the card, E to start) and waits out the countdown. */
async function startAt(page: Page, ring: [number, number], id: string) {
  await page.goto('about:blank') // a hash change alone doesn't reload
  await openAt(page, ring[0], ring[1], 180)
  await advance(page, 400)
  expect((await games(page)).registered).toContain(id)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await expect(page.locator('.minigame-card')).toBeVisible()
  await page.keyboard.press('KeyE')
  await advance(page, 3300)
  const g = await games(page)
  expect(g.running?.id).toBe(id)
  expect(g.running?.phase).toBe('running')
}

test('Hay Field Hop: take off, fly at ring 1, switch cameras, R quits back by the pad', async ({ page }) => {
  test.setTimeout(240_000)
  // Hay Field Hop's start ring is 6 m north of the pad (95, -455).
  await openAt(page, 95, -461, 180)
  await advance(page, 400)
  await expect(page.locator('.prompt')).toContainText(/hay field hop/i)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/land on the orange pad/i)
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'test-results/drone-start-card.png' })
  await page.keyboard.press('KeyE')
  await advance(page, 3300)
  expect((await games(page)).running?.phase).toBe('running')
  const stood = (await player(page)).position
  expect((await drone(page)).piloting).toBe(true)

  // The cockpit HUD replaces the character's status line while flying.
  await expect(page.locator('.drone-hud__cluster')).toBeVisible()
  await expect(page.locator('.hud .status')).toBeHidden()
  // Space lifts the drone; the character stays put.
  await page.keyboard.down('Space')
  await advance(page, 1200)
  await page.keyboard.up('Space')
  let d = await drone(page)
  expect(d.aboveGround).toBeGreaterThan(2)
  const p = (await player(page)).position
  expect(Math.hypot(p[0] - stood[0], p[2] - stood[2])).toBeLessThan(1)

  // W flies toward ring 1 (east-south-east of the pad: the drone faces it at take-off).
  const ring1 = [125, -475]
  const before = Math.hypot(d.position[0] - ring1[0], d.position[2] - ring1[1])
  await page.keyboard.down('KeyW')
  await advance(page, 1500)
  d = await drone(page)
  // Leaning into it, and the flight-path marker is on ring 1.
  expect(d.tilt[0]).toBeLessThan(-0.2)
  expect(d.aim).not.toBeNull()
  expect(d.boosts.length).toBeGreaterThan(0)
  await page.screenshot({ path: 'test-results/drone-chase.png' })
  // Shift: boost, and the view widens.
  const fov0 = d.fov
  await page.keyboard.down('ShiftLeft')
  await advance(page, 600)
  d = await drone(page)
  expect(d.boosting).toBe(true)
  expect(d.fov).toBeGreaterThan(fov0 + 4)
  await page.screenshot({ path: 'test-results/drone-boost.png' })
  await page.keyboard.up('ShiftLeft')
  await page.keyboard.up('KeyW')
  d = await drone(page)
  expect(Math.hypot(d.position[0] - ring1[0], d.position[2] - ring1[1])).toBeLessThan(before - 5)
  expect(d.cutout).toBeGreaterThan(0)

  // F: nose camera and back.
  await page.keyboard.press('KeyF')
  await advance(page, 100)
  expect((await drone(page)).camera).toBe('fpv')
  await page.screenshot({ path: 'test-results/drone-fpv.png' })
  await page.keyboard.press('KeyF')
  await advance(page, 100)
  expect((await drone(page)).camera).toBe('chase')

  // E is the drone's climb key: it must not switch Easy/Pro or poke anything at the pad.
  // Put something usable right under the character: E still mustn't reach it.
  const at = (await player(page)).position
  await page.evaluate(([x, z]) => (window as unknown as { __drone: { bait: (x: number, z: number) => void } }).__drone.bait(x, z), [at[0], at[2]])
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  expect(await page.evaluate(() => (window as unknown as { __drone: { baitUses: () => number } }).__drone.baitUses())).toBe(0)
  expect((await drone(page)).assist).toBe('easy')
  expect((await games(page)).running?.id).toBe('drone-hay')

  // R: game over, drone back on the pad, you stand just outside the start ring.
  await page.keyboard.press('KeyR')
  await advance(page, 600)
  expect((await games(page)).running).toBeNull()
  d = await drone(page)
  expect(d.piloting).toBe(false)
  expect(Math.hypot(d.position[0] - 95, d.position[2] + 455)).toBeLessThan(0.5)
  await expect(page.locator('.drone-hud__cluster')).toBeHidden()
  const after = (await player(page)).position
  const fromRing = Math.hypot(after[0] - 95, after[2] + 461)
  expect(fromRing).toBeGreaterThan(1.6)
  expect(fromRing).toBeLessThan(5)
})

test('in the creek and bluff woods the drone and the next ring stay in view', async ({ page }) => {
  test.setTimeout(300_000)
  for (const [id, ringStart, ring] of [['drone-creek', [95, -449], 3], ['drone-creek', [95, -449], 7], ['drone-bluff', [89, -455], 6], ['drone-bluff', [89, -455], 10]] as const) {
    await startAt(page, ringStart as unknown as [number, number], id)
    const placed = await page.evaluate((i) => (window as unknown as { __drone: { toRing: (i: number) => boolean } }).__drone.toRing(i), ring)
    expect(placed).toBe(true)
    await advance(page, 700)
    const d = await drone(page)
    expect(d.piloting).toBe(true)
    expect(d.cutout).toBeGreaterThan(0)
    // The hole is really in the tree shaders, not just a number we set.
    expect(d.seeThroughPrograms).toBeGreaterThan(0)
    expect(d.nextRing).toBe(ring)
    await page.screenshot({ path: `test-results/drone-${id.replace('drone-', '')}-ring${ring + 1}.png` })
    await page.keyboard.press('KeyR')
    await advance(page, 400)
  }
})

test('with a controller: Y card, A start, A climbs, left stick flies, Y camera, Start quits', async ({ page }) => {
  test.setTimeout(240_000)
  // A fake standard-mapping pad in place of navigator.getGamepads, as in map-pad.spec.ts.
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    const pad = { id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons }
    ;(window as unknown as { __pad: typeof pad }).__pad = pad
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null] })
  })
  const BTN = { A: 0, Y: 3, START: 9 }
  const set = (b: number, on: boolean) => page.evaluate(([b, on]) => {
    const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad
    p.buttons[b as number].pressed = on as boolean; p.buttons[b as number].value = on ? 1 : 0
  }, [b, on] as const)
  const stick = (ly: number) => page.evaluate((ly) => { (window as unknown as { __pad: { axes: number[] } }).__pad.axes[1] = ly }, ly)
  const tap = async (b: number) => { await set(b, true); await advance(page, 100); await set(b, false); await advance(page, 100) }

  await openAt(page, 95, -461, 180)
  await advance(page, 400)
  await tap(BTN.Y)
  await expect(page.locator('.minigame-card')).toBeVisible()
  await tap(BTN.A)
  await advance(page, 3300)
  expect((await games(page)).running?.phase).toBe('running')
  expect((await drone(page)).piloting).toBe(true)

  // Hold A: the drone climbs.
  await set(BTN.A, true)
  await advance(page, 1200)
  await set(BTN.A, false)
  let d = await drone(page)
  expect(d.aboveGround).toBeGreaterThan(2)

  // Left stick forward: toward ring 1.
  const ring1 = [125, -475]
  const before = Math.hypot(d.position[0] - ring1[0], d.position[2] - ring1[1])
  await stick(-1)
  await advance(page, 1500)
  await stick(0)
  d = await drone(page)
  expect(Math.hypot(d.position[0] - ring1[0], d.position[2] - ring1[1])).toBeLessThan(before - 5)

  // Y: nose camera.
  await tap(BTN.Y)
  expect((await drone(page)).camera).toBe('fpv')
  await tap(BTN.Y)
  expect((await drone(page)).camera).toBe('chase')

  // Start quits the game.
  await tap(BTN.START)
  await advance(page, 600)
  expect((await games(page)).running).toBeNull()
  expect((await drone(page)).piloting).toBe(false)
})
