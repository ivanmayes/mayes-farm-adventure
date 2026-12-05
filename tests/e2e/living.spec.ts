import { test, expect } from '@playwright/test'
import { openGame, openAt, advance, state } from './game'

interface AnimalState {
  kind: string
  state: string
  x: number
  z: number
}

test('livestock and deer are placed and wander over time', async ({ page }) => {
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

test('deer bolt when you walk up to them', async ({ page }) => {
  // The first deer starts here (placement is seeded, so it's the same every run).
  await openAt(page, 242, 362)
  await advance(page, 500)
  const states = ((await state(page)).animals as AnimalState[]).filter((a) => a.kind === 'Deer').map((a) => a.state)
  expect(states).toContain('flee')
})
