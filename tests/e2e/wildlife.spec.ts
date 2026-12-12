import { test, expect, type Page } from '@playwright/test'
import { advance, hold, state } from './game'

/**
 * Ozark wildlife (src/wildlife/): deer bolt when you walk up and stay calmer when
 * you crouch, night brings out night animals, #wildlife=elk puts the elk herd out.
 * Headless logic checks live in tools/check-wildlife.ts (npm run check:wildlife).
 */

interface Animal { id: number; species: string; state: string; x: number; z: number; meter?: number; verb?: string; dist?: number }
interface Wildlife {
  ready: boolean
  species: string[]
  rare: Record<string, boolean>
  counts: Record<string, number>
  ambient: number
  skinned: number
  instanced: number
  herds: Animal[]
  near: Animal[]
  watching: number[]
  spotted: string[]
  fx: Record<string, number>
}

async function open(page: Page, hash: string) {
  // A fresh load each time (a hash-only change would not reload the game).
  await page.goto('about:blank')
  await page.goto(`/?test#${hash}`)
  await expect(page.locator('canvas[data-ready="1"]')).toBeVisible({ timeout: 60_000 })
  // Models load after the world: step until the wildlife reports in.
  await expect.poll(async () => { await advance(page, 100); return ((await state(page)).wildlife as Wildlife | undefined)?.ready }, { timeout: 60_000 }).toBe(true)
}
const wild = async (page: Page) => (await state(page)).wildlife as Wildlife

// Some tests load the game twice (find a deer, then stand by it); each load is ~50 s in software WebGL.
test.describe.configure({ timeout: 240_000 })

/** A deer at dawn on open-ish ground, and a spot `d` metres east of it. */
async function findDeer(page: Page) {
  await open(page, 'time=7.5')
  const w = await wild(page)
  const deer = w.herds.filter((a) => a.species === 'deer')
  expect(deer.length).toBeGreaterThan(10)
  return deer[0]
}

test('wildlife loads with the built models and draws within its budget', async ({ page }) => {
  await open(page, 'time=7.5&at=-140,-520')
  await advance(page, 2000)
  const w = await wild(page)
  expect(w.species).toEqual(expect.arrayContaining(['deer', 'fox', 'coyote', 'squirrel', 'songbird']))
  expect(w.counts.deer).toBeGreaterThan(10)
  expect(w.ambient).toBeGreaterThan(0)
  expect(w.skinned).toBeLessThanOrEqual(24)
})

test('deer bolt when you walk up to them, kicking up dust, and the herd goes too', async ({ page }) => {
  const deer = await findDeer(page)
  await open(page, `time=7.5&at=${deer.x + 20},${deer.z},90`)
  const puffs = (await wild(page)).fx.puff
  await advance(page, 2000)
  const w = await wild(page)
  const me = w.near.find((a) => a.id === deer.id)!
  expect(['flee', 'hide']).toContain(me.state)
  expect(w.fx.puff).toBeGreaterThan(puffs)
  // Seen up close: the deer is in the collection, with a "Spotted" toast.
  expect(w.spotted).toContain('deer')
  await expect(page.locator('.toast', { hasText: 'Spotted' }).first()).toBeAttached()
})

test('crouching lets you stay close without spooking them', async ({ page }) => {
  const deer = await findDeer(page)
  await open(page, `time=7.5&at=${deer.x + 22},${deer.z},90`)
  await hold(page, 'KeyC', 100)
  await advance(page, 1500)
  const me = (await wild(page)).near.find((a) => a.id === deer.id)!
  expect(['flee', 'hide']).not.toContain(me.state)
})

test('night brings out night animals, and no squirrels', async ({ page }) => {
  await open(page, 'time=22&at=0,400')
  for (let i = 0; i < 4; i++) await advance(page, 1000)
  const w = await wild(page)
  expect(w.counts.squirrel ?? 0).toBe(0)
  expect(w.counts.songbird ?? 0).toBe(0)
  const night = ['frog', 'opossum', 'bat', 'owl', 'skunk', 'coyote'].reduce((n, s) => n + (w.counts[s] ?? 0), 0)
  expect(night).toBeGreaterThan(0)
})

test('#wildlife=elk puts the elk herd out today', async ({ page }) => {
  await open(page, 'time=7.5&wildlife=elk')
  const w = await wild(page)
  expect(w.rare.elk).toBe(true)
  expect(w.herds.filter((a) => a.species === 'elk').length).toBeGreaterThanOrEqual(7)
})

test('#wildlife=goose sends a honking V of geese over you', async ({ page }) => {
  await open(page, 'time=11&season=fall&wildlife=goose&at=108,459,0')
  await advance(page, 4000)
  const w = await wild(page)
  expect(w.counts.goose ?? 0).toBeGreaterThanOrEqual(7)
})
