import { test, type Page } from '@playwright/test'
import { openAt, advance, state } from './game'
import { mkdirSync } from 'node:fs'

// Not a test: records the catch, reel-in to holding the fish up, as frames for a video (CAPTURE=1).
const fishing = async (page: Page) => (await state(page)).fishing as { state: string; distance: number }
test('capture catch', async ({ page }) => {
  test.skip(!process.env.CAPTURE)
  test.setTimeout(900_000)
  const out = process.env.CAPTURE_DIR ?? 'test-results/catch-frames'
  mkdirSync(out, { recursive: true })
  await page.addInitScript(() => localStorage.setItem('farm-adventure:fishing:mode', 'helper'))
  await openAt(page, -312.6, -630.4, 270)
  await advance(page, 400)
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  // Walk-free: step onto the dock end and cast from there.
  await page.evaluate(() => window.__fishing!.castAt(-295, -627))
  for (let i = 0; i < 20 && (await fishing(page)).state !== 'floating'; i++) await advance(page, 200)
  await advance(page, 600)
  await page.evaluate(([sp, len]) => window.__fishing!.forceBite(sp, len), [process.env.SPECIES ?? 'bass', Number(process.env.LEN ?? 18)] as const)
  await advance(page, 50)
  const step = 40
  let n = 0
  const snap = async () => { await page.screenshot({ path: `${out}/f${String(n++).padStart(4, '0')}.png` }) }
  // A beat of the bite, then hook and reel.
  for (let i = 0; i < 12; i++) { await advance(page, step); await snap() }
  await page.keyboard.press('Space')
  await page.evaluate(() => window.__fishing!.holdReel(true))
  let f = await fishing(page)
  // The fight: every frame of the last few metres, a skim of the start.
  for (let i = 0; i < 1500 && f.state === 'fight'; i++) {
    await advance(page, step)
    if (f.distance < 7 || i % 3 === 0) await snap()
    f = await fishing(page)
  }
  await page.evaluate(() => window.__fishing!.holdReel(false))
  for (let i = 0; i < 140 && (await fishing(page)).state === 'landed'; i++) { await advance(page, step); await snap() }
  for (let i = 0; i < 10; i++) { await advance(page, step); await snap() }
  console.log('frames', n)
})
