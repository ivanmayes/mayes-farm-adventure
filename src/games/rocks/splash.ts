/**
 * Big splash: five big rocks. Each splash scores by its size and how close it
 * lands to the red buoy. No way to lose.
 */
import { registerActivity, addPoints, finishActivity, setStatus } from '../activities'
import { onRockThrow, dropRocks, handOutOnGo, thrownInRun } from './rocks'
import { recordBest } from './board'
import { HEAVE_CONTROLS } from './controls'
import type { RockPondLayout } from './layout'
import { rockSpec, missionPicker, missionTracker } from './shared'
import { splashPoints } from './rockJuice'

export { splashPoints }
export const SPLASH_ROCKS = 5

const nextMission = missionPicker([
  { text: 'Land 2 bullseyes (under 1 m)', total: 2, bonus: 10 },
  { text: 'Five big splashes (25+)', total: 5, bonus: 15 },
])

export function registerSplash(l: RockPondLayout): () => void {
  let off: (() => void) | null = null
  return registerActivity({
    ...rockSpec(l, 'Big splash', 2),
    id: 'big-splash',
    name: 'Big splash',
    blurb: 'Five big rocks. Make the biggest splash by the buoy.',
    goal: 'Heave five big rocks and splash as close to the red buoy as you can.',
    rules: [
      'Bigger, harder throws make bigger splashes.',
      'Landing near the red buoy scores up to 20 more.',
      'Every rock scores something. Have fun.',
    ],
    scoring: 'points',
    units: 'pts',
    duration: 120,
    controls: HEAVE_CONTROLS,
    onStart: (run) => {
      run.data.done = 0
      run.data.bulls = 0
      const m = nextMission()
      const mission = missionTracker(m)
      let bulls = 0, big = 0
      dropRocks() // a fresh hand at "Go!" (onTick), whatever you picked up before
      setStatus(`Rocks left: ${SPLASH_ROCKS}`)
      off = onRockThrow({
        onDone: (r) => {
          if (r.kind !== 'big' || !thrownInRun(run, r.n)) return
          const done = (run.data.done as number) + 1
          run.data.done = done
          const pts = r.splash ? splashPoints(r.splash.size, r.splash.buoyDist) : 0
          addPoints(pts, pts ? undefined : 'Missed the water')
          if (r.splash && r.splash.buoyDist < 1) run.data.bulls = ++bulls
          if (pts >= 25) big++
          mission.progress(m.total === 2 ? bulls : big)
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
    resultNote: (run) => `${run.data.bulls ?? 0} bullseye${run.data.bulls === 1 ? '' : 's'}`,
  })
}
