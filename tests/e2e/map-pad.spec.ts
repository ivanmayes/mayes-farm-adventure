import { test, expect, type Page } from '@playwright/test'
import { advance, playerState, state } from './game'

/**
 * The full map with a controller. A fake standard-mapping gamepad is put in
 * place of navigator.getGamepads before the game loads; buttons are pressed by
 * setting it from the test. The map reads the pad on its own animation loop
 * (real time), so presses are held for a few frames.
 */
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, SELECT: 8 }

async function installPad(page: Page) {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    const pad = { id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons }
    ;(window as unknown as { __pad: typeof pad }).__pad = pad
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null] })
  })
}

/**
 * Holds a button until `done` holds, then lets go. The map polls the pad once per animation
 * frame, and on a slow machine its first frames (painting the map) can outlast a short tap.
 */
async function pressUntil(page: Page, button: number, done: () => Promise<void>) {
  const set = (on: boolean) => page.evaluate(([b, v]) => {
    const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad
    p.buttons[b as number].pressed = !!v
    p.buttons[b as number].value = v ? 1 : 0
  }, [button, on ? 1 : 0])
  await set(true)
  try { await done() } finally { await set(false) }
}

async function tap(page: Page, button: number, gameMs = 0) {
  await page.evaluate((b) => { const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad; p.buttons[b].pressed = true; p.buttons[b].value = 1 }, button)
  if (gameMs) await advance(page, gameMs)
  await page.waitForTimeout(120)
  await page.evaluate((b) => { const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad; p.buttons[b].pressed = false; p.buttons[b].value = 0 }, button)
  if (gameMs) await advance(page, gameMs)
  await page.waitForTimeout(120)
}

test('map with a controller: Select opens, bumpers step through places, A picks then travels, B backs out', async ({ page }) => {
  await installPad(page)
  await page.goto('/?test#at=-137,-534,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 300)

  // Select opens the map (read by the game loop, so advance game time while held).
  await tap(page, BTN.SELECT, 50)
  await expect(page.locator('.map-screen')).toBeVisible()
  // Pad hints, not mouse hints.
  await expect(page.locator('.map-keys--pad')).toBeVisible()

  // Unlock everything so travel is allowed anywhere.
  await page.getByRole('button', { name: 'Builder: unlock every place' }).click()

  // RB: first place in the list; RB again: the next one.
  await tap(page, BTN.RB)
  const first = await page.locator('.map-card h3').textContent()
  await tap(page, BTN.RB)
  await expect(page.locator('.map-card h3')).not.toHaveText(first ?? '')
  // LB: back to the first.
  await tap(page, BTN.LB)
  await expect(page.locator('.map-card h3')).toHaveText(first ?? '')

  // X marks it on the compass.
  await tap(page, BTN.X)
  expect(((await state(page)).hud as { tracked: { kind: string } }).tracked.kind).toBe('place')

  // B closes the card, not the map.
  await tap(page, BTN.B)
  await expect(page.locator('.map-card')).toHaveCount(0)
  await expect(page.locator('.map-screen')).toBeVisible()

  // Y drops a pin under the crosshair.
  await tap(page, BTN.Y)
  expect(((await state(page)).hud as { tracked: { kind: string } }).tracked.kind).toBe('pin')

  // Step to the big pond, A on the card fast travels.
  for (let i = 0; i < 80; i++) {
    const card = page.locator('.map-card h3')
    if ((await card.count()) && (await card.innerText()) === 'Big pond') break
    await tap(page, BTN.RB)
  }
  await expect(page.locator('.map-card h3')).toHaveText('Big pond')
  await tap(page, BTN.A)
  await expect(page.locator('.map-screen')).toHaveCount(0)
  await advance(page, 500)
  const p = await playerState(page)
  expect(Math.hypot(p.position[0] - 346, p.position[2] - 482)).toBeLessThan(40)
})

test('map with a controller: B on the bare map closes it', async ({ page }) => {
  await installPad(page)
  await page.goto('/?test#at=-137,-534,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 300)
  await tap(page, BTN.SELECT, 50)
  await expect(page.locator('.map-screen')).toBeVisible()
  await pressUntil(page, BTN.B, () => expect(page.locator('.map-screen')).toHaveCount(0))
  expect(((await state(page)).hud as { mapOpen: boolean }).mapOpen).toBe(false)
})
