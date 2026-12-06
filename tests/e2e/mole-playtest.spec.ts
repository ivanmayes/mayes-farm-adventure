import { test, type Page } from '@playwright/test'
import { openAt, advance, hold, playerState, state } from './game'
const mole = async (page: Page) => (await state(page)).mole as Record<string, unknown> & { mode: string; x: number; z: number; message: string; nearestWorm: { dx: number; dz: number; d: number } | null }
const shot = (page: Page, n: string) => page.screenshot({ path: `test-results/pt-${n}.png` })
const log = async (page: Page, label: string) => { const m = await mole(page); const w = (await state(page)) as Record<string, unknown>; console.log(label, JSON.stringify(m), 'prompt', JSON.stringify((w.games as Record<string, unknown>)?.running)) }

test('playtest: road, gravel, hawk on gravel, deep dig, leave from deep', async ({ page }) => {
  test.setTimeout(600_000)
  await openAt(page, 40, -438.5, 0)
  await advance(page, 400)
  await page.keyboard.press('KeyE'); await advance(page, 200)
  await page.keyboard.down('ShiftLeft'); await hold(page, 'KeyW', 14000); await page.keyboard.up('ShiftLeft')
  await log(page, 'AT-ROAD'); await shot(page, 'road')
  await page.keyboard.press('Space'); await advance(page, 300)
  await hold(page, 'KeyW', 2500)
  await page.keyboard.press('Space'); await advance(page, 300)
  await log(page, 'NO-DIVE'); await shot(page, 'nodive')
  for (let i = 0; i < 14; i++) await advance(page, 1000)
  await log(page, 'HAWK-ON-GRAVEL'); await shot(page, 'hawk-gravel')
  await hold(page, 'KeyS', 4000)
  await page.keyboard.press('Space'); await advance(page, 300)
  await page.keyboard.press('KeyC'); await advance(page, 300)
  await log(page, 'DEEP')
  for (let i = 0; i < 6; i++) { await hold(page, 'KeyS', 400); await hold(page, i % 2 ? 'KeyA' : 'KeyD', 800) }
  await log(page, 'DEEP-DUG'); await shot(page, 'deep-dug')
  await page.keyboard.press('KeyE'); await advance(page, 500)
  await log(page, 'LEFT-FROM-DEEP'); console.log('PLAYER', JSON.stringify(await playerState(page)).slice(0, 200)); await shot(page, 'left-from-deep')
})

test('playtest: full Worm Hunt chasing worms', async ({ page }) => {
  test.setTimeout(900_000)
  await openAt(page, 46, -446, 0)
  await advance(page, 400)
  await page.keyboard.press('KeyE'); await advance(page, 200)
  await page.keyboard.press('KeyE'); await advance(page, 3300)
  let shots = 0
  for (let t = 0; t < 95; t += 0.25) {
    const m = await mole(page)
    if (m.mode === '') break
    const w = m.nearestWorm
    const keys: string[] = []
    if (w) { if (w.dx > 0.3) keys.push('KeyD'); if (w.dx < -0.3) keys.push('KeyA'); if (w.dz > 0.3) keys.push('KeyS'); if (w.dz < -0.3) keys.push('KeyW') }
    for (const k of keys) await page.keyboard.down(k)
    await advance(page, 250)
    for (const k of keys) await page.keyboard.up(k)
    if (t > 20 && shots === 0) { await page.keyboard.press('KeyQ'); await advance(page, 200); await shot(page, 'hunt-mid'); await page.keyboard.press('Space'); await advance(page, 300); await shot(page, 'hunt-up'); await page.keyboard.press('Space'); await advance(page, 200); shots++ }
  }
  await advance(page, 1000)
  const s = await state(page)
  console.log('HUNT-END', JSON.stringify(s.games), JSON.stringify(s.mole))
  await shot(page, 'hunt-end')
})
