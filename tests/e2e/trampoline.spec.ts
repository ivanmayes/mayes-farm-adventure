import { test, expect } from '@playwright/test'
import { openAt, advance, hold, playerState, state } from './game'

/** Amirah's trampoline on the lawn west of the farmhouse (src/world/trampolines.ts). */
type Page = import('@playwright/test').Page
interface TrampolineState {
  bouncing: boolean; bounces: number; lastBounceSpeed: number; height: number; best: number; flipping: boolean; flips: number
  level: string; spin: number; twist: number; seat: boolean; lastTrick: { name: string; grade: string; points: number }
}
const tramp = async (page: Page) => ((await state(page)).player as { trampoline: TrampolineState }).trampoline

/** Steps the game until the next landing on the mat; returns the state just after it. */
async function nextBounce(page: Page, step = 40) {
  const n = (await tramp(page)).bounces
  for (let i = 0; i < 3000 / step; i++) {
    await advance(page, step)
    const t = await tramp(page)
    if (t.bounces !== n) return t
  }
  throw new Error('no bounce in 3 s')
}

/** Gets on from 4.5 m east of the mat (centre -111, -525). */
async function getOn(page: Page) {
  await openAt(page, -106.5, -525, 90)
  await advance(page, 300)
  await page.keyboard.down('KeyW')
  await advance(page, 250)
  await page.keyboard.press('Space')
  await advance(page, 500)
  await page.keyboard.up('KeyW')
  await advance(page, 1500)
}

test('Little bouncer: jump on, bounce higher by jumping, flip, and stop with C', async ({ page }) => {
  // Software rendering: ~15 s of game time takes 1-2 min alone; a full-suite run on a busy machine can take 3x.
  test.setTimeout(600_000)
  // Little bouncer: flips finish themselves, so mashing jump always lands them.
  await page.addInitScript(() => localStorage.setItem('farm-adventure:trampoline:assist', 'little'))
  await getOn(page)
  let t = await tramp(page)
  expect(t.level).toBe('little')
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
  expect(Math.hypot(p.position[0] + 111, p.position[2] + 525)).toBeLessThan(2.2) // still over the mat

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

test('Normal: hold to tuck lands a clean flip, a late flip flops, Q seat drops, the sign changes level', async ({ page }) => {
  // Software rendering and lots of small steps: ~4-5 min alone, so under full-suite load it
  // ran out of its old 10 min budget (2026-12-07). Game time is stepped, so only wall time varies.
  test.setTimeout(1_200_000)
  await getOn(page)
  expect((await tramp(page)).level).toBe('normal')

  // Pump: press jump 0.12 s before each landing (the window is 0.3 s on Normal).
  for (let i = 0; i < 5; i++) {
    const t = await nextBounce(page)
    await advance(page, Math.max(0, (2 * t.lastBounceSpeed) / 22 - 0.12) * 1000 - 20)
    await page.keyboard.press('Space')
  }
  let t = await nextBounce(page)
  expect(t.lastBounceSpeed).toBeGreaterThan(10)

  // Clean front flip: press on the way up, hold to tuck through most of it, let go to open.
  await advance(page, 60)
  await page.keyboard.down('Space')
  for (let i = 0; i < 40 && (await tramp(page)).spin < 4.2; i++) await advance(page, 20)
  await page.keyboard.up('Space')
  t = await nextBounce(page)
  expect(t.lastTrick).toMatchObject({ name: 'Front flip', grade: 'clean' })
  expect(t.flips).toBe(1)

  // Started near the top and never tucked: only half way round at touchdown, a flop.
  await advance(page, Math.max(0, (t.lastBounceSpeed - 3.5) / 22) * 1000)
  await hold(page, 'Space', 20)
  await advance(page, 20)
  expect((await tramp(page)).flipping).toBe(true)
  t = await nextBounce(page)
  expect(t.lastTrick.grade).toBe('flop')
  expect(t.lastBounceSpeed).toBeLessThan(4.5)

  // Q: seat drop.
  await advance(page, 60)
  await page.keyboard.press('KeyQ')
  t = await nextBounce(page)
  expect(t.lastTrick).toMatchObject({ name: 'Seat drop', grade: 'clean' })

  // Stop, walk to the sign on the west side and press E: Normal -> Pro.
  await page.keyboard.press('KeyC')
  await advance(page, 3000)
  expect((await tramp(page)).bouncing).toBe(false)
  await page.goto('about:blank') // a new #at= alone would only change the hash, not reload
  await openAt(page, -114.6, -523.8, 0)
  await advance(page, 300)
  await page.keyboard.press('KeyE')
  await advance(page, 100)
  expect((await tramp(page)).level).toBe('pro')
  expect(await page.evaluate(() => localStorage.getItem('farm-adventure:trampoline:assist'))).toBe('pro')
})
