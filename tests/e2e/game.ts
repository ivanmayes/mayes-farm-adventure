import { expect, type Page } from '@playwright/test'

/** What window.render_game_to_text() returns. Systems may add more keys (player, vehicle…). */
export interface GameState {
  time: number
  frames: number
  mode: 'walk' | 'free' | 'tour'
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

/** Opens the game with the character at x, z, the camera looking along yawDeg (0 = north, 90 = west). */
export async function openAt(page: Page, x: number, z: number, yawDeg = 0) {
  await page.goto(`/?test#at=${x},${z},${yawDeg}`)
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
}

/** The character's section of render_game_to_text(), registered by src/player/Player.tsx. */
export interface PlayerState {
  position: [number, number, number]
  aboveGround: number
  /** Motor velocity, m/s (x, y, z). */
  velocity: [number, number, number]
  /** Game feel totals (src/player/characterJuice.ts). */
  juice: { steps: number; landings: number; hardLandings: number; splashes: number; takeoffs: number; boosts: number; squash: number; lastKick: number; praise: string[]; jumps: number; lastLandSpeed: number }
  speed: number
  grounded: boolean
  swimming: boolean
  flying: boolean
  crouching: boolean
  onSteep: boolean
  waterDepth: number
  status: string
  animation: string
  flyPose: { weight: number; pitch: number; roll: number; forward: number; up: number; down: number; side: number }
}

export async function playerState(page: Page): Promise<PlayerState> {
  return (await state(page)).player as PlayerState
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
