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
  // The big barn (layout 'barn', world/bigBuildings.ts HAY_BARN): centre (-165.9, -600.4), turned
  // 0.798 rad, 15.6 m across (local x) by 14.6 m, open only on its southeast (+z) end. Start 20 m
  // out from its closed northeast side wall and run straight at it.
  const cx = -165.9, cz = -600.4, r = 0.798
  const sx = cx + 20 * Math.cos(r), sz = cz - 20 * Math.sin(r)
  // Facing back toward the barn: along local -x, i.e. world (-cos r, +sin r); yaw 0 = north, 90 = west.
  const yaw = (Math.atan2(Math.cos(r), -Math.sin(r)) * 180) / Math.PI
  await openAt(page, sx, sz, yaw)
  await advance(page, 300)
  await hold(page, 'KeyW', 8_000)
  const p = await playerState(page)
  const dx = p.position[0] - cx, dz = p.position[2] - cz
  const lx = dx * Math.cos(r) - dz * Math.sin(r), lz = dx * Math.sin(r) + dz * Math.cos(r)
  expect(lx).toBeGreaterThan(7.8) // still outside the side wall, not through it
  expect(lx).toBeLessThan(10) // stopped against it, not wandered off
  expect(Math.abs(lz)).toBeLessThan(7.3) // along the wall, not slid round the open end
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

test('flying poses: Superman forward, banking sideways, upright climbing', async ({ page }) => {
  await openAt(page, -120, -560, 90)
  await advance(page, 300)
  await page.keyboard.press('KeyF')
  await hold(page, 'Space', 1500)
  const climb = (await playerState(page)).flyPose
  expect(climb.up).toBeGreaterThan(0.8)
  expect(Math.abs(climb.pitch)).toBeLessThan(0.3)

  await page.keyboard.down('KeyW')
  await hold(page, 'ShiftLeft', 2000)
  await page.keyboard.up('KeyW')
  const superman = (await playerState(page)).flyPose
  expect(superman.forward).toBeGreaterThan(0.9)
  expect(superman.pitch).toBeGreaterThan(1.1)

  await hold(page, 'KeyD', 1500)
  const bank = (await playerState(page)).flyPose
  expect(Math.abs(bank.roll)).toBeGreaterThan(0.3)
  expect(bank.pitch).toBeLessThan(0.4)

  // Back on the ground the body is upright again.
  await hold(page, 'KeyQ', 8000)
  await advance(page, 1000)
  const landed = await playerState(page)
  expect(landed.flying).toBe(false)
  expect(Math.abs(landed.flyPose.pitch)).toBeLessThan(0.02)
  expect(Math.abs(landed.flyPose.roll)).toBeLessThan(0.02)
})
