import { test, expect, type Page } from '@playwright/test'
import { advance, openAt, playerState, state } from './game'

/** The pause menu (Esc / pad Start), its settings, and the game-aware map card. */

const BTN = { A: 0, B: 1, LB: 4, RB: 5, START: 9, DOWN: 13, RIGHT: 15 }

async function installPad(page: Page) {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    const pad = { id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons }
    ;(window as unknown as { __pad: typeof pad }).__pad = pad
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null] })
  })
}

async function tap(page: Page, button: number, gameMs = 0) {
  const set = (on: boolean) => page.evaluate(([b, v]) => {
    const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad
    p.buttons[b as number].pressed = !!v
    p.buttons[b as number].value = v ? 1 : 0
  }, [button, on ? 1 : 0])
  await set(true)
  if (gameMs) await advance(page, gameMs)
  await page.waitForTimeout(120)
  await set(false)
  if (gameMs) await advance(page, gameMs)
  await page.waitForTimeout(120)
}

const focusedText = (page: Page) => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')

test('pause menu: Esc opens it, settings apply, Back to the house respawns', async ({ page }) => {
  await openAt(page, 369, 505, 0)
  await advance(page, 300)

  await page.keyboard.press('Escape')
  const menu = page.locator('.pause')
  await expect(menu).toBeVisible()
  await expect(page.getByRole('button', { name: 'Keep playing' })).toBeFocused()

  // Change player: right arrow swaps to the next player.
  await page.getByRole('button', { name: 'Change player' }).click()
  const picker = page.getByRole('radiogroup', { name: 'Player' })
  await expect(picker).toBeFocused()
  const before = await picker.locator('[aria-checked="true"]').innerText()
  await page.keyboard.press('ArrowRight')
  await expect(picker.locator('[aria-checked="true"]')).not.toHaveText(before)

  // Controls page lists both keyboard and controller.
  await page.getByRole('button', { name: 'Controls' }).click()
  await expect(page.locator('.pause-keylist h3')).toHaveText(['Keyboard and mouse', 'Controller'])

  // Settings: HUD size by click, compass off by keys.
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('radiogroup', { name: 'HUD size' }).getByRole('radio', { name: 'Big' }).click()
  await expect(page.locator('.hud')).toHaveAttribute('style', /--hud-scale:\s*1\.15/)
  const compass = page.getByRole('radiogroup', { name: 'Compass' })
  await compass.focus()
  await page.keyboard.press('ArrowRight')
  await expect(compass.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true')
  const vol = page.getByRole('slider', { name: 'Volume' })
  await vol.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(vol).toHaveAttribute('aria-valuenow', '7')

  // Esc backs out of the page, then closes the menu; the compass stays hidden.
  await page.keyboard.press('Escape')
  await expect(page.locator('.pause-page')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(page.locator('.compass')).toHaveCount(0)

  // Back to the house.
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Back to the house' }).click()
  await expect(menu).toHaveCount(0)
  await advance(page, 500)
  const p = await playerState(page)
  expect(Math.hypot(p.position[0] + 129, p.position[2] + 521)).toBeLessThan(120)
})

test('pause menu with a controller: Start opens, d-pad moves, A picks, B backs, Start resumes', async ({ page }) => {
  await installPad(page)
  await openAt(page, -137, -534, 90)
  await advance(page, 300)

  await tap(page, BTN.START, 50)
  await expect(page.locator('.pause')).toBeVisible()
  expect((await state(page)).hud).toBeTruthy()
  await expect(page.locator('.pause-keys')).toContainText('resume')

  // Keep playing, Change player, Map, Controls, Settings.
  for (let i = 0; i < 4; i++) await tap(page, BTN.DOWN)
  expect(await focusedText(page)).toBe('Settings')
  await tap(page, BTN.A)
  await expect(page.locator('.pause-page[aria-label="Settings"]')).toBeVisible()
  // First row is HUD size (Normal); d-pad right makes it Big.
  await tap(page, BTN.RIGHT)
  await expect(page.locator('.hud')).toHaveAttribute('style', /--hud-scale:\s*1\.15/)

  await tap(page, BTN.B)
  await expect(page.locator('.pause-page')).toHaveCount(0)
  await tap(page, BTN.START)
  await expect(page.locator('.pause')).toHaveCount(0)
})

test('map card for a game: lists its games and bests, Play travels and opens the start card', async ({ page }) => {
  await openAt(page, -137, -534, 90)
  await advance(page, 300)
  await page.keyboard.press('Tab')
  await expect(page.locator('.map-screen')).toBeVisible()
  await page.getByRole('button', { name: 'Builder: unlock every place' }).click()
  await page.locator('.map-row[data-id="drone"]').click()
  const card = page.locator('.map-card')
  await expect(card.locator('.map-card-games li').first()).toBeVisible()
  await card.getByRole('button', { name: 'Play' }).click()
  await expect(page.locator('.map-screen')).toHaveCount(0)
  await advance(page, 300)
  await expect(page.locator('.minigame-card')).toBeVisible()
})

test('route line: a tracked place far away gets a planned route', async ({ page }) => {
  await openAt(page, -137, -534, 90)
  await advance(page, 300)
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: 'Builder: unlock every place' }).click()
  await page.locator('.map-row[data-id="drone"]').click()
  await page.locator('.map-card').getByRole('button', { name: 'Mark on compass' }).click()
  await page.keyboard.press('Tab')
  await advance(page, 300)
  const route = (await state(page)).route as { points: number; length: number } | undefined
  expect(route?.points ?? 0).toBeGreaterThan(5)
  expect(route!.length).toBeGreaterThan(50)
})

test('start screen: Play is focused, arrows pick the player, Enter plays; ?play skips it', async ({ page }) => {
  await page.goto('/?test&title#at=-137,-534,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  const title = page.locator('.start-screen')
  await expect(title).toBeVisible()
  await expect(page.locator('.minimap')).toHaveCount(0)
  await expect(title.getByRole('button', { name: 'Play' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  const picker = title.getByRole('radiogroup', { name: 'Player' })
  await expect(picker).toBeFocused()
  await picker.getByRole('radio', { name: /Cora/ }).click()
  await expect(picker.getByRole('radio', { name: /Cora/ })).toHaveAttribute('aria-checked', 'true')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(title).toHaveCount(0)
  await expect(page.locator('.minimap')).toBeVisible()
  expect(((await state(page)).hud as unknown) !== undefined).toBe(true)

  await page.goto('/?test&title&play#at=-137,-534,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('.start-screen')).toHaveCount(0)
})

test('start screen with a controller: pad hints, RB picks the next player, A plays', async ({ page }) => {
  await installPad(page)
  await page.goto('/?test&title#at=-137,-534,90')
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  const screen = page.locator('.start-screen')
  await expect(screen).toBeVisible()
  // A pad is plugged in, so its buttons are shown before it's even used.
  await expect(screen.locator('.pause-keys')).toContainText('play')
  await expect(screen.locator('.pause-keys .pad-glyph').first()).toBeVisible()
  const picker = screen.getByRole('radiogroup', { name: 'Player' })
  const first = await picker.locator('[aria-checked="true"] .player-name').innerText()
  await tap(page, BTN.RB)
  await expect(picker.locator('[aria-checked="true"] .player-name')).not.toHaveText(first)
  await tap(page, BTN.LB)
  await expect(picker.locator('[aria-checked="true"] .player-name')).toHaveText(first)
  await tap(page, BTN.A) // Play has focus
  await expect(screen).toHaveCount(0)
  await expect(page.locator('.minimap')).toBeVisible()
})
