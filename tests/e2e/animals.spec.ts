import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state } from './game'

/** Playable animals (src/animals): the picker, each body, riding, and turning back. */
interface AnimalState { id: string; ride: string | null; sensing: boolean; clip: string; body: string; buck: number; wings?: { flaps: number; diving: boolean } }
interface P { position: [number, number, number]; aboveGround: number; speed: number; grounded: boolean; swimming: boolean; flying: boolean; animal: AnimalState | null; picker: number | null; status: string }
const player = async (page: Page) => (await state(page)).player as P

async function pick(page: Page, n: number) {
  await page.keyboard.press('KeyB')
  await advance(page, 100)
  await expect(page.locator('.animal-picker')).toBeVisible()
  await page.keyboard.press(`Digit${n}`)
  await advance(page, 200)
  await expect(page.locator('.animal-picker')).toHaveCount(0)
}

async function run(page: Page, key: string, ms: number) {
  await page.keyboard.down(key)
  await advance(page, ms)
  await page.keyboard.up(key)
}

test('B opens the picker, 1 is the fox, F turns you back without flying', async ({ page }) => {
  test.setTimeout(180_000)
  // Open hay field (the fox den itself is in the woods, where trees slow you down).
  await openAt(page, -408, -538, 300)
  await advance(page, 400)
  expect((await player(page)).animal).toBeNull()

  await page.keyboard.press('KeyB')
  await advance(page, 100)
  const picker = page.locator('.animal-picker')
  await expect(picker).toContainText(/fox/i)
  await expect(picker).toContainText(/snake/i)
  // The picker holds you still: walking does nothing while it's open.
  const before = (await player(page)).position
  await run(page, 'KeyW', 400)
  const still = (await player(page)).position
  expect(Math.hypot(still[0] - before[0], still[2] - before[2])).toBeLessThan(0.2)
  // The stick / A-D steps the bright highlight (one entry lit, easy to see from the couch).
  await expect(page.locator('.animal-picker-item.is-on')).toHaveCount(1)
  await run(page, 'KeyD', 150)
  await expect(page.locator('.animal-picker-item').nth(1)).toHaveClass(/is-on/)
  await page.screenshot({ path: 'test-results/animals-picker.png' })
  await page.keyboard.press('Digit1')
  await advance(page, 300)
  let p = await player(page)
  expect(p.animal?.id).toBe('fox')
  expect(p.animal?.body).toBe('fox')
  await expect(page.locator('.minigame-keys')).toContainText(/pounce/i)

  // The fox runs faster than you jog, and its pounce carries it forward.
  await run(page, 'KeyW', 1500)
  p = await player(page)
  expect(p.speed).toBeGreaterThan(4)
  await page.screenshot({ path: 'test-results/animals-fox.png' })

  // Q: listen. Every animal within earshot pings (a ring and a name), and the sense shows.
  await page.keyboard.press('KeyQ')
  await advance(page, 250)
  expect((await player(page)).animal?.sensing).toBe(true)
  await page.screenshot({ path: 'test-results/animals-fox-listen.png' })

  // A double jump is two pounces, not "turn back and fly".
  await page.keyboard.press('Space')
  await advance(page, 60)
  await page.keyboard.press('Space')
  await advance(page, 900)
  p = await player(page)
  expect(p.animal?.id).toBe('fox')
  expect(p.flying).toBe(false)

  // F: back to you, standing, not flying.
  await page.keyboard.press('KeyF')
  await advance(page, 300)
  p = await player(page)
  expect(p.animal).toBeNull()
  expect(p.flying).toBe(false)
  await expect(page.locator('.minigame-keys')).toHaveCount(0)

  // The strip's buttons work too: "animals" opens the picker, "be you again" turns you back.
  await page.keyboard.press('KeyB')
  await advance(page, 100)
  await page.keyboard.press('Digit1')
  await advance(page, 200)
  await page.getByRole('button', { name: /be you again/i }).click()
  await advance(page, 200)
  expect((await player(page)).animal).toBeNull()
  await page.keyboard.press('KeyB')
  await advance(page, 100)
  await page.keyboard.press('Digit2')
  await advance(page, 200)
  await page.getByRole('button', { name: /animals/i }).click()
  await advance(page, 100)
  await expect(picker).toBeVisible()
  await page.keyboard.press('Digit7')
  await advance(page, 200)
  expect((await player(page)).animal).toBeNull()
})

test('Eagle: flap to climb, glide down and land', async ({ page }) => {
  test.setTimeout(180_000)
  await openAt(page, -255, 34, 270)
  await advance(page, 400)
  await pick(page, 2)
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Space')
    await advance(page, 300)
  }
  let p = await player(page)
  expect(p.flying).toBe(true)
  expect(p.aboveGround).toBeGreaterThan(3)
  expect(p.animal?.wings?.flaps).toBeGreaterThanOrEqual(5)
  await page.screenshot({ path: 'test-results/animals-eagle.png' })
  // Dive (Shift): down fast, and touching down lands you, whatever the speed.
  // Measure height, not height above the ground: the eagle flies out over the valley, where the ground falls away.
  const high = p.position[1]
  await page.keyboard.down('ShiftLeft')
  await advance(page, 1500)
  p = await player(page)
  // Diving or already down.
  expect(p.position[1]).toBeLessThan(high - 2)
  for (let i = 0; i < 20 && p.flying; i++) {
    await advance(page, 1000)
    p = await player(page)
  }
  await page.keyboard.up('ShiftLeft')
  expect(p.flying).toBe(false)
  expect(p.animal?.id).toBe('eagle')
})

test('Each animal moves: bear, snake', async ({ page }) => {
  test.setTimeout(180_000)
  await openAt(page, -112, 440, 210)
  await advance(page, 400)
  await pick(page, 5)
  await run(page, 'KeyW', 1500)
  let p = await player(page)
  expect(p.animal?.id).toBe('bear')
  expect(p.speed).toBeGreaterThan(3)
  await page.screenshot({ path: 'test-results/animals-bear.png' })
  await pick(page, 6)
  await run(page, 'KeyW', 1500)
  p = await player(page)
  expect(p.animal?.id).toBe('snake')
  expect(p.speed).toBeGreaterThan(2)
  await advance(page, 200)
  await page.screenshot({ path: 'test-results/animals-snake.png' })
})

test('E next to a horse rides it; E again gets off and the horse stays there', async ({ page }) => {
  test.setTimeout(180_000)
  await openAt(page, -408, -538, 300)
  await advance(page, 600)
  const herd = (await state(page)).animals as { kind: string; x: number; z: number }[]
  const horse = herd.find((a) => a.kind === 'Horse')!
  await page.goto('about:blank')
  await openAt(page, horse.x + 1.5, horse.z, 90)
  await advance(page, 400)
  await expect(page.locator('.prompt')).toContainText(/ride the horse/i)
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  let p = await player(page)
  expect(p.animal?.id).toBe('horse')
  expect(p.animal?.ride).toBe('Horse')
  await advance(page, 500)
  await page.screenshot({ path: 'test-results/animals-horse-rider.png' })
  // Q: whinny. The horse rears up and the others in the field walk over.
  await page.keyboard.press('KeyQ')
  await advance(page, 350)
  await page.screenshot({ path: 'test-results/animals-horse-whinny.png' })
  await advance(page, 2500)
  expect(((await state(page)).animals as { kind: string; state: string }[]).some((a) => a.kind !== 'Cow' && a.kind !== 'Bull' && a.state === 'walk')).toBe(true)
  await run(page, 'KeyW', 2000)
  await page.keyboard.down('ShiftLeft')
  await run(page, 'KeyW', 1500)
  await page.keyboard.up('ShiftLeft')
  p = await player(page)
  expect(p.speed).toBeGreaterThan(8)
  await page.screenshot({ path: 'test-results/animals-horse.png' })
  await advance(page, 1500)
  const at = (await player(page)).position
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  p = await player(page)
  expect(p.animal).toBeNull()
  const after = (await state(page)).animals as { kind: string; x: number; z: number }[]
  expect(after.some((a) => a.kind === 'Horse' && Math.hypot(a.x - at[0], a.z - at[2]) < 3)).toBe(true)
})

test('Free riding: walk up to any cow, E climbs on, it moves, E climbs down beside it', async ({ page }) => {
  test.setTimeout(180_000)
  // The pen cows by the big barn, near the house.
  await openAt(page, -137, -534, 120)
  await advance(page, 600)
  const herd = (await state(page)).animals as { kind: string; x: number; z: number }[]
  const cow = herd.filter((a) => a.kind === 'Cow').sort((a, b) => Math.hypot(a.x + 137, a.z + 534) - Math.hypot(b.x + 137, b.z + 534))[0]
  await page.goto('about:blank')
  await openAt(page, cow.x + 1.5, cow.z, 270)
  await advance(page, 400)
  await expect(page.locator('.prompt')).toContainText(/ride the cow/i)
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  let p = await player(page)
  expect(p.animal?.id).toBe('bull')
  expect(p.animal?.ride).toBe('Cow')
  await advance(page, 500)
  await page.screenshot({ path: 'test-results/animals-cow-rider.png' })
  const from = p.position
  await run(page, 'KeyW', 1500)
  p = await player(page)
  expect(Math.hypot(p.position[0] - from[0], p.position[2] - from[2])).toBeGreaterThan(1)
  await advance(page, 800)
  const at = (await player(page)).position
  await page.keyboard.press('KeyE')
  await advance(page, 300)
  p = await player(page)
  expect(p.animal).toBeNull()
  // Off beside the cow, not inside it, and the cow is back in the herd where you got off.
  const after = (await state(page)).animals as { kind: string; x: number; z: number }[]
  const left = after.filter((a) => a.kind === 'Cow').sort((a, b) => Math.hypot(a.x - at[0], a.z - at[2]) - Math.hypot(b.x - at[0], b.z - at[2]))[0]
  expect(Math.hypot(left.x - at[0], left.z - at[2])).toBeLessThan(2)
  expect(Math.hypot(p.position[0] - at[0], p.position[2] - at[2])).toBeGreaterThan(0.6)
})

/** Each den's game: E opens the card, E starts it and turns you into the animal, R quits. */
const GAMES: [id: string, x: number, z: number, animal: string][] = [
  ['mouse-hunt', -231, -631, 'fox'],
  ['ridge-rings', -258, 36, 'eagle'],
  ['barrel-race', -408, -538, 'horse'],
  ['rodeo', 129, -137, 'bull'],
  ['honey-hunt', -114, 442, 'bear'],
]
for (const [id, x, z, animal] of GAMES) {
  test(`${id}: E twice starts it as the ${animal}`, async ({ page }) => {
    test.setTimeout(120_000)
    await openAt(page, x, z, 0)
    await advance(page, 400)
    await page.keyboard.press('KeyE')
    await advance(page, 200)
    await expect(page.locator('.minigame-card')).toBeVisible()
    await page.keyboard.press('KeyE')
    await advance(page, 3400)
    const s = await state(page)
    expect((s.games as { running: { id: string; phase: string } | null }).running?.id).toBe(id)
    expect((s.player as P).animal?.id).toBe(animal)
    // A running game owns your body: F and B don't switch you out of it.
    await page.keyboard.press('KeyF')
    await page.keyboard.press('KeyB')
    await advance(page, 200)
    expect(((await state(page)).player as P).animal?.id).toBe(animal)
    await page.waitForTimeout(300)
    await page.screenshot({ path: `test-results/animals-game-${id}.png` })
    await page.keyboard.press('KeyR')
    await advance(page, 300)
    expect(((await state(page)).games as { running: unknown }).running).toBeNull()
    // Quitting is the game ending: you're you again.
    expect(((await state(page)).player as P).animal).toBeNull()
  })
}
