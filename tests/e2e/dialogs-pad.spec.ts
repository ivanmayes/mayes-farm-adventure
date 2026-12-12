import { test, expect, type Page } from '@playwright/test'
import { advance, state } from './game'

/**
 * Every dialog with a controller: the start card, the results card, the pause menu and the
 * dressing room show controller buttons and answer them. A fake standard-mapping gamepad
 * stands in for navigator.getGamepads (as in map-pad.spec.ts).
 */
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, SELECT: 8, START: 9 }
type PadWin = { __pad: { buttons: { pressed: boolean; value: number }[] } }
type Hooks = { __games__: { addPoints: (n: number) => void; finishActivity: () => void } }

async function installPad(page: Page) {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    const pad = { id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons }
    ;(window as unknown as { __pad: typeof pad }).__pad = pad
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null] })
  })
}

/** Press and let go. Game-loop readers need game time to pass; menus poll on real frames. */
async function tap(page: Page, button: number) {
  const set = (on: boolean) => page.evaluate(([b, v]) => {
    const p = (window as unknown as PadWin).__pad
    p.buttons[b].pressed = !!v
    p.buttons[b].value = v
  }, [button, on ? 1 : 0])
  await set(true)
  await advance(page, 50)
  await page.waitForTimeout(120)
  await set(false)
  await advance(page, 50)
  await page.waitForTimeout(120)
}

/** Opens the trampoline's Flip challenge card with pad Y, starts it with A and finishes it. */
async function playFlipChallenge(page: Page) {
  await tap(page, BTN.Y)
  await expect(page.locator('.minigame-card')).toBeVisible()
  await tap(page, BTN.A)
  await expect(page.locator('.minigame-card')).toHaveCount(0)
  await advance(page, 3300)
  await page.evaluate(() => { const k = (window as unknown as Hooks).__games__; k.addPoints(12); k.finishActivity() })
  await advance(page, 300)
  await expect(page.locator('.minigame-result')).toBeVisible()
}

test('dialogs with a controller: start and results cards show pad buttons, B closes, Y goes again', async ({ page }) => {
  test.setTimeout(240_000)
  await installPad(page)
  await page.goto('/?test#at=-106,-521.5,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 800) // the HUD notices the pad within half a second of game time

  // Start card: coloured A / B buttons, not E / Esc.
  await tap(page, BTN.Y)
  const card = page.locator('.minigame-card')
  await expect(card).toBeVisible()
  await expect(card.locator('.minigame-card-start .pad-a')).toBeVisible()
  await expect(card.locator('.minigame-card-cancel .pad-b')).toBeVisible()
  await page.screenshot({ path: 'test-results/dialogs-pad-start-card.png' })
  // B cancels it.
  await tap(page, BTN.B)
  await expect(card).toHaveCount(0)

  // Results card: Y Go again, B Done.
  await playFlipChallenge(page)
  const result = page.locator('.minigame-result')
  await expect(result.locator('.minigame-again .pad-y')).toBeVisible()
  await expect(result.locator('.minigame-done .pad-b')).toBeVisible()
  await page.waitForTimeout(900)
  await page.screenshot({ path: 'test-results/dialogs-pad-result.png' })
  await tap(page, BTN.B)
  await expect(result).toHaveCount(0)

  // Again, and this time Y: the game's start card comes back (no surprise restart), B backs out of it.
  await playFlipChallenge(page)
  await tap(page, BTN.Y)
  await expect(result).toHaveCount(0)
  await expect(card).toBeVisible()
  expect(((await state(page)).games as { running: unknown }).running).toBeNull()
  await tap(page, BTN.B)
  await expect(card).toHaveCount(0)
})

test('dialogs with a controller: Start opens the menu, which has the dressing room with pad hints', async ({ page }) => {
  test.setTimeout(180_000)
  await installPad(page)
  await page.goto('/?test#at=-137,-534,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 800)

  await tap(page, BTN.START)
  const menu = page.locator('.pause')
  await expect(menu).toBeVisible()
  await expect(menu.locator('.pad-start')).toBeVisible()
  // Down to "Dressing room" and A.
  const items = menu.locator('.pause-menu [data-nav]')
  const names = await items.allTextContents()
  const at = names.findIndex((n) => n.includes('Dressing room'))
  expect(at).toBeGreaterThan(0)
  for (let i = 0; i < at; i++) await tap(page, 13) // d-pad down
  await expect(items.nth(at)).toBeFocused()
  await tap(page, BTN.A)
  const room = page.locator('.wardrobe')
  await expect(room).toBeVisible()
  await expect(room.locator('.records-keys .pad-b')).toBeVisible()
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'test-results/dialogs-pad-wardrobe.png' })
  await tap(page, BTN.B)
  await expect(room).toHaveCount(0)
})

test('results card with the keyboard: E and Esc are shown, Esc closes it without opening the menu', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/?test#at=-106,-521.5,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await advance(page, 400)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await page.keyboard.press('KeyE')
  await advance(page, 3300)
  await page.evaluate(() => { const k = (window as unknown as Hooks).__games__; k.addPoints(5); k.finishActivity() })
  await advance(page, 300)
  const result = page.locator('.minigame-result')
  await expect(result.locator('.minigame-again .keycap')).toHaveText('E')
  await expect(result.locator('.minigame-done .keycap')).toHaveText('Esc')
  await page.keyboard.press('Escape')
  await advance(page, 100)
  await expect(result).toHaveCount(0)
  await expect(page.locator('.pause')).toHaveCount(0)
})
