/**
 * Headless check of Garden Guard (src/games/whack/) on the real farm data:
 * the bed's spot, the rules (hard hats, gold, the cat, streaks, the slam,
 * carrots), the three levels with their own bests, and whole rounds played
 * by a perfect bot and by a kid-speed bot.
 *   npm run check:whack
 */
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { decodeHeights, sampleHeight, slopeDegrees } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { baleTransforms } from '../src/scene/Fields.tsx'
import { layout } from '../src/world/layout.ts'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}

const R = await import('../src/games/whack/rules.ts')
const { whack, registerWhack, WHACK_DIFFICULTY } = await import('../src/games/whack/whack.ts')
const A = await import('../src/games/activities.ts')
const { placeById } = await import('../src/world/places.ts')
const { BED, LEVELS, POINTS, ROUND, START, WhackSession, holeAt, hittable } = R
type LevelId = keyof typeof LEVELS
type P = { x: number; z: number; facing: number; air: boolean }

const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) } as Parameters<typeof sampleHeight>[0]
hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
const trees = treeSpots(hm); bluffRocks(hm); stretchBluffs(hm); prepareWater(hm); levelBuildingPads(hm)

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const dt = 1 / 60

// ---- The spot ----
let maxSlope = 0
for (let dx = -BED.half; dx <= BED.half; dx += 1.5) for (let dz = -BED.half; dz <= BED.half + 2; dz += 1.5) maxSlope = Math.max(maxSlope, slopeDegrees(hm, BED.x + dx, BED.z + dz))
check(maxSlope < 6, `the bed is flat (steepest ${maxSlope.toFixed(1)} deg)`)
const nearTree = Math.min(...trees.map((t) => Math.hypot(t.x - BED.x, t.z - BED.z)))
check(nearTree > 12, `no tree near the bed (nearest ${nearTree.toFixed(0)} m)`)
const bales: number[] = []
for (const f of layout.fields) for (const m of baleTransforms(hm, f)) { const v = new THREE.Vector3().setFromMatrixPosition(m); bales.push(Math.hypot(v.x - BED.x, v.z - BED.z)) }
check(Math.min(...bales) > 9, `no hay bale in the garden (nearest ${Math.min(...bales).toFixed(0)} m)`)
const den = placeById('mole')!.at
check(Math.hypot(den[0] - BED.x, den[1] - BED.z) > 20, 'the bed is well clear of the mole den')
const ring = { x: BED.x + START.dx, z: BED.z + START.dz }
check(slopeDegrees(hm, ring.x, ring.z) < 6, `the start ring is on flat ground (${slopeDegrees(hm, ring.x, ring.z).toFixed(1)} deg)`)
check(placeById('whack')?.game?.status === 'ready' && Math.hypot(placeById('whack')!.at[0] - BED.x, placeById('whack')!.at[1] - BED.z) < 1, "the map's Garden Guard marker is on the bed, ready")
check(sampleHeight(hm, ring.x, ring.z) > -100, 'the ring has ground under it')

// ---- Rules, one at a time ----
/** A session with one mole of `kind` up at hole 4 (the middle), the player beside it facing it. */
function oneUp(kind: 'mole' | 'hat' | 'gold' | 'cat', level: LevelId = 'guard') {
  const s = new WhackSession(level, 3)
  const h = s.holes[4]
  Object.assign(h, { phase: 'up', kind, t: 0, h: 1, hp: kind === 'hat' ? 2 : 1, up: 99 })
  ;(s as unknown as { gapLeft: number }).gapLeft = 999
  const c = holeAt(4)
  const p: P = { x: c.x, z: c.z - 1, facing: 0, air: false }
  return { s, p }
}
const swingOnce = (s: InstanceType<typeof WhackSession>, p: P) => { s.swing(p); for (let i = 0; i < 40; i++) s.tick(dt, 1, p) }

{
  const { s, p } = oneUp('mole')
  swingOnce(s, p)
  check(s.score === POINTS.mole && s.holes[4].phase !== 'up', 'a mole in front of you: bonk, 10 points')
}
{
  const { p } = oneUp('mole')
  p.facing = Math.PI // looking away
  const st = new WhackSession('storm', 3)
  Object.assign(st.holes[4], { phase: 'up', kind: 'mole', h: 1, up: 99 })
  ;(st as unknown as { gapLeft: number }).gapLeft = 999
  swingOnce(st, p)
  check(st.score === 0, 'Mole storm has no aim help: swinging the wrong way misses')
  const { s: g, p: gp } = oneUp('mole', 'guard')
  gp.facing = Math.PI
  swingOnce(g, gp)
  check(g.score === POINTS.mole, 'Garden guard turns your swing to the mole')
}
{
  const { s, p } = oneUp('hat')
  swingOnce(s, p)
  check(s.score === 0 && s.holes[4].phase === 'up' && s.holes[4].hp === 1, 'a hard hat: the first bonk knocks the hat off')
  swingOnce(s, p)
  check(s.score === POINTS.hat, 'the second bonk scores 20')
}
{
  const { s, p } = oneUp('gold')
  swingOnce(s, p)
  check(s.score === POINTS.gold, 'a gold mole is 50')
}
{
  const { s, p } = oneUp('cat')
  s.combo = 3
  swingOnce(s, p)
  check(s.score === POINTS.cat && s.combo === 0 && s.catBonks === 1, 'bonking the cat: -20 and the streak breaks')
  const t0 = s.swings
  s.dizzy = 0.5
  s.swing(p)
  check(s.swings === t0, "dizzy: you can't swing")
}
{
  const s = new WhackSession('guard', 3)
  ;(s as unknown as { gapLeft: number }).gapLeft = 999
  const c = holeAt(4)
  const p: P = { x: c.x, z: c.z - 1, facing: 0, air: false }
  for (let n = 0; n < 5; n++) {
    Object.assign(s.holes[4], { phase: 'up', kind: 'mole', t: 0, h: 1, hp: 1, up: 99 })
    swingOnce(s, p)
  }
  check(s.combo === 5 && s.big > 0, 'five bonks in a row: big mallet')
  Object.assign(s.holes[4], { phase: 'up', kind: 'mole', t: 0, h: 1, hp: 1, up: 99 })
  const before = s.score
  swingOnce(s, p)
  check(s.score - before === POINTS.mole * 2, 'the big mallet doubles points')
}
{
  const s = new WhackSession('guard', 3)
  ;(s as unknown as { gapLeft: number }).gapLeft = 999
  for (const i of [1, 3, 4, 5, 7]) Object.assign(s.holes[i], { phase: 'up', kind: 'mole', h: 1, up: 99 })
  const c = holeAt(4)
  const p: P = { x: c.x, z: c.z, facing: 0, air: true }
  swingOnce(s, p)
  check(s.bonks === 5, `a ground slam in the air bonks every mole round you (${s.bonks} of 5)`)
  s.swing(p)
  check(!s.slamming, 'the slam needs a rest before the next one')
}
{
  // Nobody swings: on Garden guard the moles take every carrot and the round ends early.
  const s = new WhackSession('guard', 11)
  const p: P = { x: BED.x, z: BED.z - 6, facing: 0, air: false }
  let t = 0
  while (t < ROUND && !s.lost) { s.tick(dt, t, p); t += dt }
  check(s.lost && t < ROUND, `idle on Garden guard: every carrot gone at ${t.toFixed(0)} s, round over`)
  const l = new WhackSession('little', 11)
  for (let u = 0; u < ROUND; u += dt) l.tick(dt, u, p)
  check(l.carrotsLeft === 6 && !l.lost, "Little farmer: the moles giggle and dive, they don't take carrots")
}

// ---- Whole rounds ----
/** A player who runs to a mole (top speed `speed`), notices things `react` s late, and swings when close. */
function playRound(level: LevelId, seed: number, speed: number, react: number) {
  const s = new WhackSession(level, seed)
  const p: P = { x: BED.x, z: BED.z - 3, facing: 0, air: false }
  const seen = new Map<number, number>()
  let maxUp = 0
  let t = 0
  for (; t < ROUND && !s.lost; t += dt) {
    s.holes.forEach((h, i) => { if (hittable(h)) { if (!seen.has(i)) seen.set(i, t) } else seen.delete(i) })
    maxUp = Math.max(maxUp, s.holes.filter((h) => h.phase !== 'empty').length)
    // Go for the mole you noticed first, never the cat.
    let target = -1, first = Infinity
    for (const [i, at] of seen) if (t - at >= react && at < first && s.holes[i].kind !== 'cat') { first = at; target = i }
    if (target >= 0) {
      const c = holeAt(target)
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz)
      if (d > 1.0) {
        const step = Math.min(d - 0.9, speed * dt)
        p.x += (dx / d) * step; p.z += (dz / d) * step
        p.facing = Math.atan2(dx, dz)
      } else { p.facing = Math.atan2(dx, dz); s.swing(p) }
    }
    s.tick(dt, t, p)
    s.events.length = 0
  }
  return { score: s.finalScore(), bonks: s.bonks, carrots: s.carrotsLeft, escapes: s.escapes, maxUp, lost: s.lost }
}
const rows: string[] = []
for (const level of ['little', 'guard', 'storm'] as LevelId[]) {
  const L = LEVELS[level]
  const bot = [1, 2, 3, 4, 5].map((seed) => playRound(level, seed, 6, 0.05))
  const kid = [1, 2, 3, 4, 5].map((seed) => playRound(level, seed, 4, 0.45))
  const avg = (xs: { score: number }[]) => Math.round(xs.reduce((a, x) => a + x.score, 0) / xs.length)
  rows.push(`${L.name.padEnd(14)} bot ${avg(bot)} (stars ${R.starsFor(level, avg(bot))})  kid ${avg(kid)} (stars ${R.starsFor(level, avg(kid))}, carrots ${kid.map((k) => k.carrots).join('/')}${kid.some((k) => k.lost) ? ', some lost early' : ''})`)
  check(bot.every((r) => r.maxUp <= L.max[1] + 1), `${L.name}: never more than ${L.max[1] + 1} moles up at once`)
  check(R.starsFor(level, avg(bot)) === 3, `${L.name}: a perfect player gets three stars (${avg(bot)})`)
  check(avg(kid) > 0 && avg(kid) < avg(bot), `${L.name}: a kid-speed player scores, below the bot (${avg(kid)} vs ${avg(bot)})`)
  if (level === 'little') check(R.starsFor(level, avg(kid)) >= 1, `Little farmer: a kid gets a star (${avg(kid)})`)
}
console.log(rows.map((r) => `     ${r}`).join('\n'))

// ---- The game in the activity framework ----
whack.hm = hm
const off = registerWhack(hm)
check(WHACK_DIFFICULTY.levels.map((l) => l.id).join() === 'little,guard,storm', 'three levels, easiest first')
check(A.listActivities().some((a) => a.id === R.WHACK_ID && a.place === 'whack'), 'Garden Guard is registered at its place')
const playToEnd = (level: LevelId, swingAll: boolean) => {
  WHACK_DIFFICULTY.set(level)
  A.openBriefing(R.WHACK_ID)
  A.confirmBriefing()
  const c = holeAt(4)
  whack.testPlayer = { x: c.x, z: c.z - 0.9, facing: 0, air: false }
  let n = 0
  while (A.activeRun() && n++ < 60 * 60) {
    if (swingAll && whack.session && hittable(whack.session.holes[4])) whack.session.swing(whack.testPlayer)
    A.tickActivities(dt, ring)
  }
  whack.testPlayer = null
  return A.activityState().lastResult
}
const r1 = playToEnd('little', true)
check(!!r1 && r1.completed && r1.level === 'little' && r1.value > 0, `a Little farmer round runs 45 s and scores (${r1?.value})`)
check(A.bestFor(R.WHACK_ID, 'little') === r1?.value, 'its best is saved under Little farmer')
check(A.bestFor(R.WHACK_ID, 'storm') === null, 'Mole storm keeps its own (empty) best')
const r2 = playToEnd('guard', false)
check(!!r2 && r2.level === 'guard' && r2.value === 0, 'Garden guard with no swings: no carrots left, 0 points')
check(mem.get('farm-adventure:whack:level') === 'guard', 'the level is remembered')
A.openBriefing(R.WHACK_ID)
A.confirmBriefing()
check(A.activeRun()?.spec.id === R.WHACK_ID, 'a third round starts')
A.tickActivities(dt, { x: ring.x + 30, z: ring.z })
check(!A.activeRun() && whack.session === null, 'walking away cancels it and clears the garden')
off()

// The mallet swing (drawn by GardenScene): face down on the mole exactly at the hit, smooth all the way.
{
  const { malletAngle, MALLET } = await import('../src/games/whack/feel.ts')
  const { SWING } = R
  const at = (t: number) => malletAngle(t, SWING.time, SWING.hitAt)
  let jump = 0, peak = -Infinity, peakT = 0, minT = 0, min = Infinity
  for (let t = 0; t <= SWING.time + 0.0005; t += 0.001) {
    jump = Math.max(jump, Math.abs(at(t + 0.001) - at(t)))
    if (at(t) > peak) { peak = at(t); peakT = t }
    if (at(t) < min) { min = at(t); minT = t }
  }
  check(Math.abs(at(0) - MALLET.rest) < 1e-9 && Math.abs(at(SWING.time) - MALLET.rest) < 1e-6, 'the mallet starts and ends a swing in the carry pose')
  check(minT < SWING.hitAt && min < -1, `it lifts behind the shoulder first (${min.toFixed(2)} rad at ${minT.toFixed(3)} s)`)
  check(Math.abs(peakT - SWING.hitAt) < 0.002 && peak > Math.PI / 2, `it is furthest down, past level, right at the hit (${peak.toFixed(2)} rad at ${peakT.toFixed(3)} s)`)
  check(jump < 0.15, `no jumps: at most ${jump.toFixed(3)} rad per ms`)
  const { malletImpact } = await import('../src/games/whack/feel.ts')
  check(malletImpact(0.9, -0.2) < malletImpact(0.6, -0.9) && malletImpact(0.6, -0.9) <= MALLET.maxImpact, 'a hand held higher over the mole tips the mallet further down to reach it')
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed')
if (failed) process.exitCode = 1
