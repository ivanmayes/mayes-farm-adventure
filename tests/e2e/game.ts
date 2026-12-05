import { expect, type Page } from '@playwright/test'

/** What window.render_game_to_text() returns. Systems may add more keys (player, vehicle…). */
export interface GameState {
  time: number
  frames: number
  mode: 'fly' | 'tour'
  speed: number
  camera: {
    position: [number, number, number]
    aboveGround: number
    groundElevation: number
    slopeDegrees: number
  }
  [key: string]: unknown
}

/**
 * Opens the game in test mode and waits until the world has loaded and drawn a frame.
 * `cam` is the same as the shareable URL view: x, metres above ground, z, yaw°, pitch°.
 */
export async function openGame(page: Page, cam?: [number, number, number, number, number]) {
  const hash = cam ? `#cam=${cam.join(',')}` : ''
  await page.goto(`/?test${hash}`)
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
}

export async function advance(page: Page, ms: number) {
  await page.evaluate((t) => window.advanceTime!(t), ms)
}

export async function state(page: Page): Promise<GameState> {
  return JSON.parse(await page.evaluate(() => window.render_game_to_text!()))
}

/** Holds a key down for `ms` of game time. */
export async function hold(page: Page, key: string, ms: number) {
  await page.keyboard.down(key)
  await advance(page, ms)
  await page.keyboard.up(key)
}
