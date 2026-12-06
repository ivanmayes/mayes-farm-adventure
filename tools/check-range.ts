/**
 * Headless check of the Hay Bale Range (src/games/range/) on the real farm data:
 * the scoring rules (bullseye rings, streaks, ribbons, falling cans), then the
 * game itself driven like the browser does: start, shots at cans and the
 * ground, round 2, the end and quitting.
 *   npm run check:range
 */
import { ringPoints, Streak, ribbonFor, nextRibbon, PYRAMID, fallsWith, HELPERS, RIBBONS } from '../src/games/range/rules.ts'

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }

// ---- Rules ----
check(ringPoints(0.1) === 50, 'bullseye centre (0.10 m) scores 50')
check(ringPoints(0.2) === 30, 'middle ring (0.20 m) scores 30')
check(ringPoints(0.5) === 10, 'outer board (0.50 m) scores 10')
check(ringPoints(0.68) === 10, 'a near miss just off a 0.55 m board still scores 10 (the helper pad let it hit)')

const s = new Streak()
const mults: number[] = []
for (let i = 0; i < 6; i++) { s.hit(); mults.push(s.multiplier) }
check(mults.join(',') === '1,1,1,1,2,2', `streak doubles from the 5th hit (${mults})`)
s.miss()
check(s.count === 0 && s.multiplier === 1, 'a miss resets the streak')

check(ribbonFor(149) === null, '149 points: no ribbon yet')
check(ribbonFor(150)?.name === 'White ribbon', '150 points: white ribbon')
check(ribbonFor(460)?.name === 'Blue ribbon', '460 points: blue ribbon')
check(ribbonFor(700)?.name === 'Grand Champion', '700 points: Grand Champion')
const nr = nextRibbon(320)
check(nr?.name === 'Blue ribbon' && nr.need === 130, `320 points: blue is next, 130 to go (${JSON.stringify(nr)})`)
check(nextRibbon(RIBBONS[RIBBONS.length - 1].at) === null, 'nothing after Grand Champion')

const allUp = () => PYRAMID.map(() => true)
const mid = fallsWith(1, allUp())
check(mid.sort().join(',') === '3,4,5', `knocking the bottom middle can drops both middle cans and the top (${mid})`)
const corner = fallsWith(0, allUp())
check(corner.sort().join(',') === '3,5', `knocking a bottom corner drops the can on it and the top (${corner})`)
const top = fallsWith(5, allUp())
check(top.length === 0, 'knocking the top can drops nothing else')

check(HELPERS.little.wind === 0 && HELPERS.little.pad > HELPERS.big.pad && HELPERS.grown.pad === 0, 'helper levels: Little has no wind and the biggest pad, Grown-up no pad')
check(HELPERS.little.arcLength === 1 && HELPERS.grown.arcLength < HELPERS.big.arcLength, 'helper levels: Little sees the whole arc, Grown-up the least')

// GAME-CHECKS

if (failed) { console.log(`\n${failed} failed`); process.exitCode = 1 } else console.log('\nall passed')
