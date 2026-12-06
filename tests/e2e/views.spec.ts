import { test, expect } from '@playwright/test'
import { openGame, advance } from './game'

/**
 * Fixed camera views of the places that matter most. A change that moves the
 * terrain, creeks, bluffs or buildings shows up as a screenshot difference.
 * If the change was intended, accept it with `npm run test:e2e:update`.
 */
const VIEWS: Record<string, [number, number, number, number, number]> = {
  farmstead: [30, 45, -420, 50, -10],
  creek: [-300, 70, 600, 0, -30],
  'west-bluff': [-60, 50, 330, 95, -12],
}

for (const [name, cam] of Object.entries(VIEWS)) {
  test(`view: ${name}`, async ({ page }) => {
    await openGame(page, cam)
    // Let the water settle into the same phase every run.
    await advance(page, 500)
    // Screenshot the 3D view only, so HUD changes don't break the baselines.
    await page.addStyleTag({ content: '#root > :not(:first-child) { visibility: hidden !important; }' })
    await expect(page.locator('canvas[data-ready="1"]')).toHaveScreenshot(`${name}.png`)
  })
}
