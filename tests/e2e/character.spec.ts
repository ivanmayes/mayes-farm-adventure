import { test, expect, type Page } from '@playwright/test'
import { openGame, openAt, advance, hold, playerState, state } from './game'
import { readFileSync } from 'node:fs'
import { HAY_BARN } from '../../src/world/bigBuildings'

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
  // The big hay barn, from the layout and its real size: start 15 m out from its closed east
  // core wall (local +x), through the open lean-to between its posts, and run straight at it.
  // (layout.ts pulls in JSON the test runner can't load, so read the barn's entry from its text.)
  const m = readFileSync('src/world/layout.ts', 'utf8').match(/id: 'barn',[^}]*position: \[([-\d.]+), ([-\d.]+)\], rotation: ([-\d.]+)/)!
  const [bx, bz, t] = m.slice(1, 4).map(Number)
  const wallOut = HAY_BARN.core / 2 + 0.12 // outer face of the wall collider (0.12 m half thickness)
  const toWorld = (lx: number, lz: number) => [bx + lx * Math.cos(t) + lz * Math.sin(t), bz - lx * Math.sin(t) + lz * Math.cos(t)]
  const toLocal = (x: number, z: number) => { const dx = x - bx, dz = z - bz; return [dx * Math.cos(t) - dz * Math.sin(t), dx * Math.sin(t) + dz * Math.cos(t)] }
  const [sx, sz] = toWorld(wallOut + 15, 0)
  // #at yaw: 0 faces north (-z), 90 faces west (-x); face the barn's local -x.
  const [fx, fz] = toWorld(-1, 0).map((v, i) => v - [bx, bz][i])
  const yaw = (Math.atan2(-fx, -fz) * 180) / Math.PI
  await openAt(page, sx, sz, yaw)
  await advance(page, 300)
  await hold(page, 'KeyW', 6000)
  const p = await playerState(page)
  const [lx, lz] = toLocal(p.position[0], p.position[2])
  // Stopped against the outside of the wall, where the capsule (0.3 m radius) touches it.
  expect(lx).toBeGreaterThan(wallOut + 0.3 - 0.5)
  expect(lx).toBeLessThan(wallOut + 0.3 + 0.5)
  expect(Math.abs(lz)).toBeLessThan(HAY_BARN.length / 2) // ran into it head on, didn't slide off the end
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
  // Going in throws up a splash (characterJuice.ts).
  expect(inPond.juice.splashes).toBeGreaterThanOrEqual(1)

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
  await page.keyboard.down('Space')
  await advance(page, 200)
  expect((await playerState(page)).flying).toBe(true)

  // It's a toggle, not hold-to-fly: keep climbing while Space is held, then still be
  // flying (hovering) 2 s after letting go.
  await advance(page, 1000)
  await page.keyboard.up('Space')
  await advance(page, 2000)
  const hovering = await playerState(page)
  expect(hovering.flying).toBe(true)
  expect(hovering.aboveGround).toBeGreaterThan(4)

  // Another double-tap turns flight off, and you drop back to the ground.
  await page.keyboard.press('Space')
  await page.keyboard.press('Space')
  await advance(page, 3000)
  const down = await playerState(page)
  expect(down.flying).toBe(false)
  expect(down.grounded).toBe(true)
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

/** Moves the character straight up by `dy` metres (the motor keeps its clock and when it was last on the ground). */
async function lift(page: Page, dy: number) {
  await page.evaluate((d) => {
    const m = (window as unknown as { __player: { motor: { pos: { x: number; y: number; z: number; clone(): { setY(y: number): unknown } }; teleport(p: unknown): void } } }).__player.motor
    m.teleport(m.pos.clone().setY(m.pos.y + d))
  }, dy)
}
const jumps = async (page: Page) => (await playerState(page)).juice.jumps

test('coyote time: a jump just after leaving the ground still works, a late one does not', async ({ page }) => {
  await openAt(page, -137, -534, 120)
  await advance(page, 500)
  const before = await jumps(page)
  // Just off the edge: 60 ms later, still allowed.
  await lift(page, 1.5)
  await advance(page, 60)
  await page.keyboard.press('Space')
  await advance(page, 100)
  expect(await jumps(page)).toBe(before + 1)
  expect((await playerState(page)).velocity[1]).toBeGreaterThan(3)

  await advance(page, 2000)
  const grounded = await jumps(page)
  // A quarter of a second off the edge: too late.
  await lift(page, 3)
  await advance(page, 250)
  await page.keyboard.press('Space')
  await advance(page, 100)
  expect(await jumps(page)).toBe(grounded)
})

test('jump buffer: a press just before landing jumps on touchdown, an early one does not', async ({ page }) => {
  await openAt(page, -137, -534, 120)
  await advance(page, 500)
  const before = await jumps(page)
  // Falling from 1.5 m: press when the feet are about 0.3 m up (well under 0.14 s to go).
  await lift(page, 1.5)
  for (let i = 0; i < 40 && (await playerState(page)).aboveGround > 0.35; i++) await advance(page, 16)
  await page.keyboard.press('Space')
  await advance(page, 250)
  expect(await jumps(page)).toBe(before + 1)
  expect((await playerState(page)).aboveGround).toBeGreaterThan(0.3)

  await advance(page, 2000)
  const settled = await jumps(page)
  // Falling from 3 m: a press 0.1 s into the fall is far too early, so landing doesn't jump.
  await lift(page, 3)
  await advance(page, 100)
  await page.keyboard.press('Space')
  await advance(page, 900)
  expect(await jumps(page)).toBe(settled)
})

test('letting go of jump early makes a shorter hop', async ({ page }) => {
  await openAt(page, -137, -534, 120)
  await advance(page, 500)
  // A lower peak lands slower, so compare landing speeds (a 66% hop lands at about sqrt(0.66) = 0.81).
  const landSpeed = async () => (await playerState(page)).juice.lastLandSpeed
  await page.keyboard.down('Space')
  await advance(page, 1200)
  await page.keyboard.up('Space')
  const full = await landSpeed()
  await advance(page, 500)
  await page.keyboard.press('Space')
  await advance(page, 1200)
  const hop = await landSpeed()
  expect(full).toBeGreaterThan(5)
  expect(hop / full).toBeGreaterThan(0.72)
  expect(hop / full).toBeLessThan(0.93)
})

test('game feel: footsteps and a squashing hard landing are counted', async ({ page }) => {
  await openAt(page, -137, -534, 120)
  await advance(page, 500)
  const juiceOf = async () => (await playerState(page)).juice
  const a = await juiceOf()
  await hold(page, 'KeyW', 2000)
  const b = await juiceOf()
  expect(b.steps).toBeGreaterThan(a.steps + 3)

  // A long fall: a hard landing squashes the body, then it springs back.
  await lift(page, 14)
  await advance(page, 3000)
  const c = await juiceOf()
  expect(c.hardLandings).toBe(b.hardLandings + 1)
  expect(c.lastKick).toBeLessThan(0.9)
  expect(Math.abs(c.squash - 1)).toBeLessThan(0.03)
})
