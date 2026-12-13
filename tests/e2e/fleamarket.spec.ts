import { test, expect, type Page } from '@playwright/test'
import { openAt, advance, state } from './game'

/** Moomoo's Flea Market, the furniture puzzle on the workshop floor (src/games/fleamarket). */
interface Flea {
  level: string; order: number; W: number; H: number; par: number; moves: number; sold: boolean
  moo: { x: number; y: number; fx: number; fy: number }; grab: number; hands: boolean
  pieces: { s: string; n: string; x: number; y: number; gone: boolean }[]
  hint: { piece: number; dx: number; dy: number; stand: { x: number; y: number }; how: string } | null
}
interface Games { running: { id: string; phase: string; score: number; level: string | null } | null }
const read = async (page: Page) => {
  const s = await state(page)
  return { games: s.games as Games, flea: s.flea as Flea | null, player: s.player as { position: [number, number, number] } }
}
const RING = { x: -84.6, z: -535.9 }
const KEY: Record<string, string> = { '1,0': 'KeyD', '-1,0': 'KeyA', '0,1': 'KeyS', '0,-1': 'KeyW' }

/** One grid step: hold the key for a frame or two, then let go. */
async function stepKey(page: Page, dx: number, dy: number) {
  const k = KEY[`${dx},${dy}`]
  await page.keyboard.down(k)
  await advance(page, 50)
  await page.keyboard.up(k)
  await advance(page, 120)
}

/** The squares covered by each piece, for finding a walk round them. */
const SHAPES: Record<string, [number, number][]> = {
  box: [[0, 0]], bench: [[0, 0], [1, 0]], dresser: [[0, 0], [0, 1]], couch: [[0, 0], [1, 0], [2, 0]], shelf: [[0, 0], [0, 1], [0, 2]],
  table: [[0, 0], [1, 0], [0, 1], [1, 1]], sofaL: [[0, 0], [0, 1], [1, 1]], sofaJ: [[1, 0], [0, 1], [1, 1]], piano: [[0, 0], [1, 0], [2, 0], [1, 1]],
}
function pieceAt(f: Flea, x: number, y: number) {
  return f.pieces.findIndex((p) => !p.gone && SHAPES[p.s].some(([a, b]) => p.x + a === x && p.y + b === y))
}
function path(f: Flea, tx: number, ty: number): [number, number][] {
  const key = (x: number, y: number) => y * f.W + x
  const prev = new Map<number, number>([[key(f.moo.x, f.moo.y), -1]])
  const q = [[f.moo.x, f.moo.y]]
  while (q.length) {
    const [x, y] = q.shift()!
    if (x === tx && y === ty) break
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= f.W || ny >= f.H || prev.has(key(nx, ny)) || pieceAt(f, nx, ny) >= 0) continue
      prev.set(key(nx, ny), key(x, y)); q.push([nx, ny])
    }
  }
  const out: [number, number][] = []
  for (let c = key(tx, ty); prev.get(c) !== -1; c = prev.get(c)!) { const p = prev.get(c)!; out.unshift([(c % f.W) - (p % f.W), Math.floor(c / f.W) - Math.floor(p / f.W)]) }
  return out
}

test("Moomoo's Flea Market: card with three levels, a hinted slide, undo, quit by the ring", async ({ page }) => {
  test.setTimeout(300_000)
  // Standing in the ring on the gravel outside the workshop's roll-up door, facing the door.
  await openAt(page, RING.x, RING.z, 270)
  await advance(page, 500)
  await expect(page.locator('.prompt')).toContainText(/flea market/i)

  await page.keyboard.press('KeyE')
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toContainText(/treasure/i)
  for (const name of ['Little', 'Normal', 'Pro']) await expect(card.locator('[role=radio]', { hasText: name })).toBeVisible()
  await card.locator('[role=radio]', { hasText: 'Little' }).click()
  await advance(page, 100)
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/flea-card.png' })
  await page.keyboard.press('KeyE')
  await advance(page, 3500)
  let s = await read(page)
  expect(s.games.running?.id).toBe('flea-market')
  expect(s.games.running?.phase).toBe('running')
  expect(s.flea?.level).toBe('little')
  expect(s.flea?.moves).toBe(0)
  await expect(page.locator('.minigame-keys')).toContainText(/grab/i)
  await advance(page, 600)
  await page.screenshot({ path: 'test-results/flea-board.png' })

  // F shows the hint: where to stand and which way to go. Walk there with WASD and make the move.
  // (Moomoo thinks in a worker, on real time: wait for her answer.)
  await page.keyboard.press('KeyF')
  for (let i = 0; i < 50 && !s.flea?.hint; i++) { await advance(page, 100); await page.waitForTimeout(100); s = await read(page) }
  const h = s.flea!.hint!
  expect(h).toBeTruthy()
  await page.screenshot({ path: 'test-results/flea-hint.png' })
  for (const [dx, dy] of path(s.flea!, h.stand.x, h.stand.y)) await stepKey(page, dx, dy)
  s = await read(page)
  expect([s.flea!.moo.x, s.flea!.moo.y]).toEqual([h.stand.x, h.stand.y])
  const before = s.flea!.pieces[h.piece]
  if (h.how !== 'push') {
    // Grab (Space), reach toward the piece if she faces something else, then walk with it.
    await page.keyboard.press('Space')
    await advance(page, 150)
    s = await read(page)
    if (s.flea!.grab !== h.piece) {
      const to = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => pieceAt(s.flea!, s.flea!.moo.x + dx, s.flea!.moo.y + dy) === h.piece)!
      await stepKey(page, to[0], to[1])
    }
    s = await read(page)
    expect(s.flea!.grab).toBe(h.piece)
  }
  await stepKey(page, h.dx, h.dy)
  await advance(page, 300)
  s = await read(page)
  expect(s.flea!.moves).toBe(1)
  const after = s.flea!.pieces[h.piece]
  expect([after.x - before.x, after.y - before.y]).toEqual([h.dx, h.dy])
  await page.screenshot({ path: 'test-results/flea-slide.png' })

  // Z undoes it for free.
  await page.keyboard.press('KeyZ')
  await advance(page, 300)
  s = await read(page)
  expect(s.flea!.moves).toBe(0)
  expect([s.flea!.pieces[h.piece].x, s.flea!.pieces[h.piece].y]).toEqual([before.x, before.y])

  // R quits: the board goes, the character is back just outside the ring.
  await page.keyboard.press('KeyR')
  await advance(page, 500)
  s = await read(page)
  expect(s.games.running).toBeNull()
  expect(s.flea).toBeNull()
  const d = Math.hypot(s.player.position[0] - RING.x, s.player.position[2] - RING.z)
  expect(d).toBeGreaterThan(1.6)
  expect(d).toBeLessThan(5)
})

/** A fake standard-mapping controller in place of navigator.getGamepads (as in pause.spec.ts). */
const BTN = { A: 0, B: 1, X: 2, Y: 3, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 }
async function installPad(page: Page) {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
    const pad = { id: 'Test pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons }
    ;(window as unknown as { __pad: typeof pad }).__pad = pad
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad, null, null, null] })
  })
}
async function tap(page: Page, button: number) {
  const set = (on: boolean) => page.evaluate(([b, v]) => {
    const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad
    p.buttons[b as number].pressed = !!v
    p.buttons[b as number].value = v ? 1 : 0
  }, [button, on ? 1 : 0])
  await set(true)
  await advance(page, 60)
  await set(false)
  await advance(page, 120)
}
const DPAD: Record<string, number> = { '1,0': BTN.RIGHT, '-1,0': BTN.LEFT, '0,1': BTN.DOWN, '0,-1': BTN.UP }

test("Moomoo's Flea Market on a controller: A starts, D-pad walks, A grabs, X undoes, Y hints, hold B restarts", async ({ page }) => {
  test.setTimeout(300_000)
  await installPad(page)
  await openAt(page, RING.x, RING.z, 270)
  await advance(page, 500)
  await tap(page, BTN.Y) // Y is interact (E) on a pad: opens the card
  await advance(page, 200)
  const card = page.locator('.minigame-card')
  await expect(card).toBeVisible()
  await card.locator('[role=radio]', { hasText: 'Little' }).click()
  await advance(page, 100)
  await tap(page, BTN.A)
  await advance(page, 3500)
  let s = await read(page)
  expect(s.games.running?.id).toBe('flea-market')
  await expect(page.locator('.minigame-keys')).toContainText(/D-pad/)

  // Y: the hint. Walk there with the D-pad and make the move.
  await tap(page, BTN.Y)
  for (let i = 0; i < 50 && !s.flea?.hint; i++) { await advance(page, 100); await page.waitForTimeout(100); s = await read(page) }
  const h = s.flea!.hint!
  expect(h).toBeTruthy()
  for (const [dx, dy] of path(s.flea!, h.stand.x, h.stand.y)) await tap(page, DPAD[`${dx},${dy}`])
  s = await read(page)
  expect([s.flea!.moo.x, s.flea!.moo.y]).toEqual([h.stand.x, h.stand.y])
  if (h.how !== 'push') {
    await tap(page, BTN.A)
    s = await read(page)
    if (s.flea!.grab !== h.piece) {
      const to = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => pieceAt(s.flea!, s.flea!.moo.x + dx, s.flea!.moo.y + dy) === h.piece)!
      await tap(page, DPAD[`${to[0]},${to[1]}`])
    }
    s = await read(page)
    expect(s.flea!.grab).toBe(h.piece)
  }
  await tap(page, DPAD[`${h.dx},${h.dy}`])
  s = await read(page)
  expect(s.flea!.moves).toBe(1)
  expect(s.games.running).not.toBeNull()

  await tap(page, BTN.X)
  s = await read(page)
  expect(s.flea!.moves).toBe(0)

  // Make the move again, then B starts the order over.
  await tap(page, DPAD[`${h.dx},${h.dy}`])
  await page.evaluate((b) => { const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad; p.buttons[b].pressed = true; p.buttons[b].value = 1 }, BTN.B)
  await advance(page, 1200)
  await page.evaluate((b) => { const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[] } }).__pad; p.buttons[b].pressed = false; p.buttons[b].value = 0 }, BTN.B)
  await advance(page, 200)
  s = await read(page)
  expect(s.flea!.moves).toBe(0)
  expect(s.games.running?.id).toBe('flea-market')
})
