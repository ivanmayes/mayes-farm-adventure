import { test, expect } from '@playwright/test'
import { advance, openAt, state } from './game'

/** Music and the sound mix (src/audio): what plays where, and the pause menu's sound sliders. */

interface SoundState { music: { track: string | null; reason: string; area: string; loop: boolean }; mix: { menu: boolean; duck: { music: number } } }
const sound = async (page: Parameters<typeof state>[0]) => (await state(page)).sound as SoundState

test('music: farmstead piece at the house, menus pull it down, sound sliders', async ({ page }) => {
  await openAt(page, -137, -534, 120)
  await advance(page, 1500)
  let s = await sound(page)
  expect(s.music.area).toBe('home')
  expect(['carefree', 'figleaf']).toContain(s.music.track)

  // Pause menu: music sits lower while it's open, and the sound sliders are there.
  await page.keyboard.press('Escape')
  await advance(page, 600)
  s = await sound(page)
  expect(s.mix.menu).toBe(true)
  expect(s.mix.duck.music).toBeLessThan(1)
  await page.getByRole('button', { name: 'Settings' }).click()
  for (const name of ['Volume', 'Music', 'Outdoors', 'Game sounds', 'Engines', 'Animals']) {
    await expect(page.getByRole('slider', { name, exact: true })).toBeVisible()
  }
  const music = page.getByRole('slider', { name: 'Music', exact: true })
  const before = Number(await music.getAttribute('aria-valuenow'))
  await music.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(music).toHaveAttribute('aria-valuenow', String(before - 1))
})
