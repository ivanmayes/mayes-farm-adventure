import { test, expect } from '@playwright/test'
import { openAt, advance, state } from './game'

/** The results card's Go again: at the start ring it restarts the same game at once; Done closes the card. */
type Hooks = { __games__: { addPoints: (n: number) => void; finishActivity: () => void } }

test('results card: Go again restarts the game at its ring, Done closes it', async ({ page }) => {
  test.setTimeout(180_000)
  await openAt(page, -106, -521.5, 90)
  await advance(page, 400)
  await page.keyboard.press('KeyE') // start card
  await advance(page, 200)
  await page.keyboard.press('KeyE') // go
  await advance(page, 3300)
  await page.evaluate(() => { const k = (window as unknown as Hooks).__games__; k.addPoints(5); k.finishActivity() })
  await advance(page, 300)
  const card = page.locator('.minigame-result')
  const again = card.getByRole('button', { name: /Go again/ })
  await expect(again).toBeVisible()
  type G = { running: { id: string } | null }
  expect(((await state(page)).games as G).running).toBeNull()

  // Still on the trampoline, so the same game starts straight away.
  await again.click()
  await advance(page, 100)
  await expect(card).toHaveCount(0)
  await expect(page.locator('.minigame-card')).toHaveCount(0)
  expect(((await state(page)).games as G).running?.id).toBe('flip-challenge')

  // Finish again; Done closes the card without starting anything.
  await advance(page, 3300)
  await page.evaluate(() => (window as unknown as Hooks).__games__.finishActivity())
  await advance(page, 300)
  await card.getByRole('button', { name: 'Done' }).click()
  await expect(card).toHaveCount(0)
  expect(((await state(page)).games as G).running).toBeNull()
})
