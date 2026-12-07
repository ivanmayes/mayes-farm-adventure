import { test, expect, type Page } from '@playwright/test'
import { advance, state } from './game'

/** The clock and the weather (src/world/sky.ts). ?test keeps both still unless the URL asks. */
interface Weather {
  kind: string
  hour: number
  season: string
  rainDrops: number
  snowFlakes: number
  wet: number
  snowCover: number
  overcast: number
  fog: number
  lift: number
  sunIntensity: number
  hemiIntensity: number
}
const weather = async (page: Page) => (await state(page)).weather as Weather
const games = async (page: Page) => (await state(page)).games as { running: { id: string; phase: string } | null }

let loads = 0
/** A fresh load each time (a hash-only change wouldn't reload the page, and the sky reads its hash once). */
async function open(page: Page, hash: string) {
  await page.goto(`/?test&load=${++loads}#${hash}`)
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
}

test('sky: the clock runs when asked, nights go by faster, ?test keeps it still', async ({ page }) => {
  await open(page, 'at=-137,-534,90&time=10')
  await advance(page, 3000)
  expect((await weather(page)).hour).toBe(10)

  // 24-minute days: 1 game hour a minute by day; 10 s of play = 10 game minutes.
  await open(page, 'at=-137,-534,90&time=10&clock=on')
  await advance(page, 10_000)
  const day = (await weather(page)).hour - 10
  expect(day).toBeGreaterThan(0.12)
  expect(day).toBeLessThan(0.2)
  await expect(page.locator('.clock')).toContainText('10:')

  await open(page, 'at=-137,-534,90&time=1&clock=on')
  await advance(page, 10_000)
  const night = (await weather(page)).hour - 1
  expect(night).toBeGreaterThan(day * 2.5)
})

test('sky: rain wets the ground, U cycles the weather, snow settles in winter', async ({ page }) => {
  await open(page, 'cam=-140,2.5,-560,90,-8&time=11&weather=rain')
  await advance(page, 500)
  let w = await weather(page)
  expect(w.kind).toBe('rain')
  expect(w.rainDrops).toBeGreaterThan(1000)
  expect(w.wet).toBeGreaterThan(0.9)
  expect(w.overcast).toBeGreaterThan(0.8)
  await expect(page.locator('.clock')).toContainText('rain')

  await open(page, 'cam=-140,2.5,-560,90,-8&time=11')
  await advance(page, 300)
  expect((await weather(page)).kind).toBe('clear')
  await page.keyboard.press('KeyU')
  await advance(page, 300)
  expect((await weather(page)).kind).toBe('cloudy')

  await open(page, 'cam=-140,2.5,-560,90,-8&time=11&weather=snow&season=winter')
  await advance(page, 500)
  w = await weather(page)
  expect(w.snowFlakes).toBeGreaterThan(1000)
  expect(w.snowCover).toBeGreaterThan(0.5)
  expect(w.season).toBe('winter')
})

test('sky: a mini game at night stops the clock and lifts the dark', async ({ page }) => {
  test.setTimeout(180_000)
  // The flip challenge's start ring, 5 m east and 3.5 m south of the trampoline, at 11 PM.
  await open(page, 'at=-106,-521.5,90&time=23&clock=on')
  await advance(page, 500)
  const before = await weather(page)
  expect(before.lift).toBeLessThan(0.05)
  await page.keyboard.press('KeyE')
  await advance(page, 200)
  await page.keyboard.press('KeyE')
  await advance(page, 4000)
  expect((await games(page)).running?.id).toBe('flip-challenge')
  const during = await weather(page)
  expect(during.lift).toBeGreaterThan(0.9)
  expect(during.hemiIntensity).toBeGreaterThan(before.hemiIntensity * 1.5)
  await advance(page, 5000)
  expect((await weather(page)).hour).toBeCloseTo(during.hour, 3)
  await page.keyboard.press('KeyR')
  await advance(page, 4000)
  expect((await weather(page)).lift).toBeLessThan(0.05)
})
