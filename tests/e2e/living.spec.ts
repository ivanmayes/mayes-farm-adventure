import { test, expect } from '@playwright/test'
import { openGame, advance, state } from './game'

interface AnimalState {
  kind: string
  state: string
  x: number
  z: number
}

test('livestock is placed and wanders over time', async ({ page }) => {
  await openGame(page, [130, 30, -30, 0, -35])
  const before = (await state(page)).animals as AnimalState[]
  expect(before.length).toBeGreaterThan(20)
  expect(before.filter((a) => a.kind === 'Cow').length).toBeGreaterThan(10)
  // A minute of game time: some animals finish grazing and walk somewhere else.
  for (let i = 0; i < 6; i++) await advance(page, 10_000)
  const after = (await state(page)).animals as AnimalState[]
  const moved = after.filter((a, i) => Math.hypot(a.x - before[i].x, a.z - before[i].z) > 1)
  expect(moved.length).toBeGreaterThan(0)
})
