import { test, expect } from '@playwright/test'
import { openGame, openAt, advance, hold, playerState, state } from './game'

/**
 * The playable character: spawning, running, walls, bluffs, swimming and flight.
 * Positions are game metres (x east, z south). See src/player/motor.ts for the tuning.
 */

test('spawns on the ground by the farmhouse, in control', async ({ page }) => {
  await openGame(page)
  await advance(page, 1000)
  const s = await state(page)
  const p = await playerState(page)
  expect(s.mode).toBe('walk')
  expect(p.grounded).toBe(true)
  expect(p.aboveGround).toBeLessThan(0.3)
  expect(p.animation).toBe('Idle_Loop')
})

test('runs forward at jogging speed and sprints faster', async ({ page }) => {
  // Facing west (yaw 90) across the yard toward the house pond.
  await openAt(page, -230, -600, 90)
  await advance(page, 500)
  const a = await playerState(page)
  await hold(page, 'KeyW', 2000)
  const b = await playerState(page)
  const jog = (a.position[0] - b.position[0]) / 2
  expect(jog).toBeGreaterThan(3.2) // moved west
  expect(jog).toBeLessThan(4.6)
  expect(b.animation).toBe('Jog_Fwd_Loop')

  await page.keyboard.down('ShiftLeft')
  await hold(page, 'KeyW', 1000)
  await page.keyboard.up('ShiftLeft')
  const c = await playerState(page)
  expect(c.speed).toBeGreaterThan(6)
})

test('a building wall stops you', async ({ page }) => {
  // 30 m east of the barn, running west into it.
  await openAt(page, 171, -576, 90)
  await advance(page, 300)
  await hold(page, 'KeyW', 10_000)
  const p = await playerState(page)
  // The barn is about 26 m long across this side; we stop at its wall, not inside.
  // Ran west and stopped at the barn's east wall (centre x = 141, half length 13, capsule 0.3).
  expect(p.position[0]).toBeGreaterThan(141 + 12)
  expect(p.position[0]).toBeLessThan(141 + 16)
  expect(p.grounded).toBe(true)
})

test('a bluff face stops you, even jumping', async ({ page }) => {
  // Foot of the west bluff line, facing straight uphill at a ~14 m face.
  await openAt(page, -157.2, 148.8, 117.2)
  await advance(page, 300)
  const start = await playerState(page)
  await page.keyboard.down('KeyW')
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Space')
    await advance(page, 400)
  }
  await page.keyboard.up('KeyW')
  const end = await playerState(page)
  // It did run up to the face (uphill is roughly south-west here)...
  const moved = Math.hypot(end.position[0] - start.position[0], end.position[2] - start.position[2])
  expect(moved).toBeGreaterThan(8)
  expect(end.position[0]).toBeLessThan(start.position[0])
  // ...but got nowhere near the 14 m top.
  expect(end.position[1] - start.position[1]).toBeLessThan(8)
})

test('deep water makes you swim, and you can swim back out', async ({ page }) => {
  // East edge of the house pond, facing west into it.
  await openAt(page, -276, -628, 90)
  await advance(page, 300)
  await hold(page, 'KeyW', 4000)
  const inPond = await playerState(page)
  expect(inPond.swimming).toBe(true)
  expect(inPond.waterDepth).toBeGreaterThan(1)
  expect(inPond.animation).toMatch(/^Swim_/)

  // Turn around (S moves toward the camera, back east) and climb out.
  await hold(page, 'KeyS', 7000)
  const out = await playerState(page)
  expect(out.swimming).toBe(false)
  expect(out.grounded).toBe(true)
})

test('F toggles Minecraft-style flight, and flying down lands you', async ({ page }) => {
  await openAt(page, -230, -600, 90)
  await advance(page, 500)
  await page.keyboard.press('KeyF')
  await hold(page, 'Space', 2000)
  const up = await playerState(page)
  expect(up.flying).toBe(true)
  expect(up.aboveGround).toBeGreaterThan(8)

  await hold(page, 'KeyQ', 6000)
  const landed = await playerState(page)
  expect(landed.flying).toBe(false)
  expect(landed.aboveGround).toBeLessThan(0.5)
})

test('double-tapping Space toggles flight too', async ({ page }) => {
  await openAt(page, -230, -600, 90)
  await advance(page, 500)
  // Two taps within 300 ms of real time: the double-tap window is wall-clock based.
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await advance(page, 200)
  expect((await playerState(page)).flying).toBe(true)
})
