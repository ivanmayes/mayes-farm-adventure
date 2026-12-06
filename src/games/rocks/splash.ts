/**
 * Big splash: five big rocks. Each splash scores by its size and how close it
 * lands to the red buoy. No way to lose.
 */
import { registerActivity, addPoints, finishActivity, setStatus } from '../activities'
import { onRockThrow, dropRocks, handOutOnGo, thrownInRun } from './rocks'
import { recordBest } from './board'
import { HEAVE_CONTROLS } from './controls'
import type { RockPondLayout } from './layout'
import { ROCK_DIFFICULTY } from './assist'

export const SPLASH_ROCKS = 5

/** Points for one splash: up to 10 for size, up to 20 for landing by the buoy (nothing past 3.3 m). */
export const splashPoints = (size: number, buoyDist: number) => Math.round(size * 10 + Math.max(0, 20 - buoyDist * 6))

export function registerSplash(l: RockPondLayout): () => void {
  let off: (() => void) | null = null
  return registerActivity({
    difficulty: ROCK_DIFFICULTY,
    id: 'big-splash',
    name: 'Big splash',
    blurb: 'Five big rocks. Make the biggest splash by the buoy.',
    goal: 'Heave five big rocks and splash as close to the red buoy as you can.',
    rules: [
      'Bigger, harder throws make bigger splashes.',
      'Landing near the red buoy scores up to 20 more.',
      'Every rock scores something. Have fun.',
    ],
    place: 'rocks',
    start: { x: l.starts.splash.x, z: l.starts.splash.z, radius: 1.4 },
    leaveRadius: 30,
    scoring: 'points',
    units: 'pts',
    duration: 120,
    controls: HEAVE_CONTROLS,
    onStart: (run) => {
      run.data.done = 0
      dropRocks() // a fresh hand at "Go!" (onTick), whatever you picked up before
      setStatus(`Rocks left: ${SPLASH_ROCKS}`)
      off = onRockThrow({
        onDone: (r) => {
          if (r.kind !== 'big' || !thrownInRun(run, r.n)) return
          const done = (run.data.done as number) + 1
          run.data.done = done
          const pts = r.splash ? splashPoints(r.splash.size, r.splash.buoyDist) : 0
          addPoints(pts, pts >= 25 ? `Kersploosh! +${pts}` : pts ? `Splash! +${pts}` : 'Missed the water')
          setStatus(`Rocks left: ${SPLASH_ROCKS - done}`)
          if (done >= SPLASH_ROCKS) {
            finishActivity()
          }
        },
      })
    },
    onTick: (run) => handOutOnGo(run, 'big', SPLASH_ROCKS),
    onEnd: (run, result) => {
      off?.()
      off = null
      dropRocks()
      if (result) recordBest('splash', run.score) // finished, by the last throw or the clock
    },
  })
}
