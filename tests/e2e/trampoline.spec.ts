import { test, expect } from '@playwright/test'
import { openAt, advance, hold, playerState, state } from './game'

/** Amirah's trampoline on the lawn west of the farmhouse (src/world/trampolines.ts). */
interface TrampolineState { bouncing: boolean; bounces: number; height: number; best: number; flipping: boolean; flips: number }
const tramp = async (page: import('@playwright/test').Page) => ((await state(page)).player as { trampoline: TrampolineState }).trampoline

test('jump on, bounce higher by jumping, flip, and stop with C', async ({ page }) => {
  test.setTimeout(300_000) // software rendering: ~15 s of game time
  // 4.5 m east of the trampoline (centre -150, -516), facing west at it.
  await openAt(page, -145.5, -516, 90)
  await advance(page, 300)
  await page.keyboard.down('KeyW')
  await advance(page, 250)
  await page.keyboard.press('Space')
  await advance(page, 500)
  await page.keyboard.up('KeyW')
  await advance(page, 1500)
  let t = await tramp(page)
  expect(t.bouncing).toBe(true)
  expect(t.bounces).toBeGreaterThan(1)

  // Mash jump: presses near landing pump you higher, presses going up flip you,
  // and the double taps don't switch on flying.
  for (let i = 0; i < 50; i++) {
    await page.keyboard.press('Space')
    await advance(page, 100)
  }
  t = await tramp(page)
  const p = await playerState(page)
  expect(p.flying).toBe(false)
  expect(t.best).toBeGreaterThan(2.5)
  expect(t.flips).toBeGreaterThan(0)
  expect(Math.hypot(p.position[0] + 150, p.position[2] + 516)).toBeLessThan(2.2) // still over the mat

  // C: stop on the next landing.
  await page.keyboard.press('KeyC')
  await advance(page, 3000)
  t = await tramp(page)
  const q = await playerState(page)
  expect(t.bouncing).toBe(false)
  expect(q.grounded).toBe(true)
  expect(q.crouching).toBe(false)

  // Walk off the edge and you're back on the lawn.
  await hold(page, 'KeyW', 1500)
  await advance(page, 800)
  const r = await playerState(page)
  expect(r.aboveGround).toBeLessThan(0.3)
  expect((await tramp(page)).bouncing).toBe(false)
})
