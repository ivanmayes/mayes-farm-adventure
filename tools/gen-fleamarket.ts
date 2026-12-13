/**
 * Makes the rooms for Moomoo's Flea Market (src/games/fleamarket/levels.ts).
 * Random rooms are kept when their par lands in the level's band, scoring each with
 * the same solver the game uses, so every room is winnable with Moomoo's own moves
 * from her start square and its par is the fewest slides she can do it in.
 *   npm run gen:fleamarket -- [level] [count] [seed]      (prints JSON lines)
 *   npm run gen:fleamarket -- write a.jsonl b.jsonl ...  (writes levels.ts from them)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { SHAPES, furthest, mooStart, solve, type LevelId, type PieceDef, type Room, type ShapeId } from '../src/games/fleamarket/rules.ts'

const base: [ShapeId, string][] = [['couch', 'Couch'], ['shelf', 'Bookshelf'], ['table', 'Kitchen table'], ['bench', 'Bench'], ['dresser', 'Dresser'], ['box', 'Crate']]
interface Tier { W: number; H: number; door: [number, number]; free: number; treasure: [ShapeId, string]; pool: [ShapeId, string][]; count: [number, number]; par: [number, number]; iters: number; near: number; cap: number; backward?: boolean }
export const TIERS: Record<LevelId, Tier> = {
  little: { W: 5, H: 5, door: [1, 3], free: 6, treasure: ['box', "Grandpa's radio"], pool: base, count: [4, 6], par: [6, 12], iters: 30, near: 3, cap: 60_000 },
  normal: { W: 6, H: 6, door: [2, 3], free: 7, treasure: ['bench', 'Jukebox'], pool: [...base, ['sofaL', 'Corner sofa'], ['sofaJ', 'Corner sofa']], count: [6, 9], par: [15, 30], iters: 20, near: 4, cap: 150_000 },
  pro: { W: 7, H: 6, door: [2, 3], free: 8, treasure: ['table', 'Rocking horse'], pool: [...base, ['sofaL', 'Corner sofa'], ['sofaJ', 'Corner sofa'], ['piano', 'Piano']], count: [7, 10], par: [30, 60], iters: 0, near: 0, cap: 1_500_000, backward: true },
}

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 } }
const room = (t: Tier, pieces: PieceDef[]): Room => ({ W: t.W, H: t.H, door: t.door, par: 0, pieces })
function valid(t: Tier, ps: PieceDef[]) {
  const taken = new Set<number>()
  for (const p of ps) for (const [a, b] of SHAPES[p.s]) {
    const x = p.x + a, y = p.y + b
    if (x < 0 || y < 0 || x >= t.W || y >= t.H || taken.has(y * t.W + x)) return false
    taken.add(y * t.W + x)
  }
  return t.W * t.H - taken.size >= t.free
}
/** A random room. The treasure starts at the back, or (atDoor) in column 0 in the door rows. */
function randomRoom(t: Tier, r: () => number, atDoor = false): PieceDef[] {
  const [ts, tn] = t.treasure
  const tw = Math.max(...SHAPES[ts].map((c) => c[0])) + 1, th = Math.max(...SHAPES[ts].map((c) => c[1])) + 1
  const ps: PieceDef[] = [atDoor
    ? { s: ts, n: tn, x: 0, y: t.door[0] + Math.floor(r() * (t.door[1] - t.door[0] - th + 2)) }
    : { s: ts, n: tn, x: t.W - tw, y: Math.floor(r() * (t.H - th + 1)) }]
  const n = t.count[0] + Math.floor(r() * (t.count[1] - t.count[0] + 1))
  for (let i = 0; i < n; i++) {
    const [s, nm] = t.pool[Math.floor(r() * t.pool.length)]
    for (let a = 0; a < 60; a++) { const p = { s, n: nm, x: Math.floor(r() * t.W), y: Math.floor(r() * t.H) }; if (valid(t, [...ps, p])) { ps.push(p); break } }
  }
  return ps
}
function mutate(t: Tier, ps: PieceDef[], r: () => number): PieceDef[] | null {
  const n = ps.map((p) => ({ ...p })), k = r(), i = 1 + Math.floor(r() * (n.length - 1))
  if (k < 0.55) { n[i].x += Math.floor(r() * 3) - 1; n[i].y += Math.floor(r() * 3) - 1 }
  else if (k < 0.75) { const [s, nm] = t.pool[Math.floor(r() * t.pool.length)]; n[i].s = s; n[i].n = nm }
  else if (k < 0.88 && n.length <= t.count[1]) { const [s, nm] = t.pool[Math.floor(r() * t.pool.length)]; n.push({ s, n: nm, x: Math.floor(r() * t.W), y: Math.floor(r() * t.H) }) }
  else if (n.length > t.count[0] + 1) n.splice(i, 1)
  else n[0].y += r() < 0.5 ? -1 : 1
  return valid(t, n) ? n : null
}
const parOf = (t: Tier, ps: PieceDef[]) => { const rm = room(t, ps); return solve(rm, ps, mooStart(rm), t.cap)?.par ?? -1 }

/**
 * Random rooms, kept when their par lands in the level's band. A room a few slides short
 * gets a short shake (hill climb: keep a mutation when par doesn't drop) to push it over.
 */
export function* generate(level: LevelId, seed = 1): Generator<Room> {
  const t = TIERS[level]
  if (t.backward) { yield* backward(t, seed); return }
  for (;;) {
    const r = rng(seed++ * 104729 + 7)
    let ps = randomRoom(t, r)
    let best = parOf(t, ps)
    if (best < 0) continue
    for (let it = 0; it < t.iters && best < t.par[0] && best >= t.par[0] - t.near; it++) {
      const m = mutate(t, ps, r)
      if (!m) continue
      const p = parOf(t, m)
      if (p >= best && p <= t.par[1]) { ps = m; best = p }
    }
    if (best >= t.par[0] && best <= t.par[1]) yield { ...room(t, ps), par: best }
  }
}

/**
 * Deep rooms (Pro): random pieces with the treasure already at the door, then every arrangement
 * Moomoo can make from there; one of the furthest with the treasure back at the far end is the
 * puzzle. Random rooms on a 7 x 6 board almost never need 30 slides, these often do.
 */
function* backward(t: Tier, seed: number): Generator<Room> {
  for (;;) {
    const r = rng(seed++ * 104729 + 7)
    const ps = randomRoom(t, r, true)
    const rm = room(t, ps)
    const far = furthest(rm, ps, mooStart(rm), t.cap)
    if (far.depth < t.par[0] - 1) continue
    const back = far.rooms.filter((c) => c.pieces[0].x >= t.W - 3)
    for (let k = 0; k < 4 && back.length; k++) {
      const c = back.splice(Math.floor(r() * back.length), 1)[0]
      const best = parOf(t, c.pieces)
      if (best >= t.par[0] && best <= t.par[1]) { yield { ...room(t, c.pieces), par: best }; break }
    }
  }
}

/** levels.ts from saved JSON lines ({ level, W, H, door, par, pieces }), 8 rooms per level, easiest first. */
export function levelsSource(lines: string[]): string {
  const by: Record<LevelId, Room[]> = { little: [], normal: [], pro: [] }
  for (const l of lines) {
    if (!l.trim()) continue
    const { level, ...rm } = JSON.parse(l) as Room & { level: LevelId }
    if (by[level].length < 8) by[level].push(rm)
  }
  const out = ['/**', " * The rooms for Moomoo's Flea Market, 8 per level, made by tools/gen-fleamarket.ts", ' * (npm run gen:fleamarket). Every par is re-proved by npm run check:fleamarket.', ' */',
    "import type { LevelId, Room } from './rules'", '', 'export const ROOMS: Record<LevelId, Room[]> = {']
  for (const lv of ['little', 'normal', 'pro'] as LevelId[]) {
    by[lv].sort((a, b) => a.par - b.par)
    out.push(`  ${lv}: [`)
    for (const r of by[lv]) {
      const ps = r.pieces.map((p) => `{ s: '${p.s}', n: ${JSON.stringify(p.n)}, x: ${p.x}, y: ${p.y} }`).join(', ')
      out.push(`    { W: ${r.W}, H: ${r.H}, door: [${r.door[0]}, ${r.door[1]}], par: ${r.par}, pieces: [${ps}] },`)
    }
    out.push('  ],')
  }
  out.push('}', '')
  return out.join('\n')
}

if (process.argv[1]?.includes('gen-fleamarket')) {
  if (process.argv[2] === 'write') {
    // npm run gen:fleamarket -- write rooms1.jsonl rooms2.jsonl ...  -> src/games/fleamarket/levels.ts
    const lines = process.argv.slice(3).flatMap((f) => readFileSync(f, 'utf8').split('\n'))
    writeFileSync(new URL('../src/games/fleamarket/levels.ts', import.meta.url), levelsSource(lines))
    process.exit(0)
  }
  const level = (process.argv[2] ?? 'little') as LevelId
  const count = Number(process.argv[3] ?? 8)
  const seed = Number(process.argv[4] ?? 1)
  let got = 0
  for (const rm of generate(level, seed)) {
    console.log(JSON.stringify({ level, ...rm }))
    if (++got >= count) break
  }
}
