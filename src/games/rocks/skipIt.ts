/**
 * Skip it: five flat stones, score = every skip. A skip through a floating ring
 * is +3, a stone that makes it to the far end +12
 * (it stops at the bank, so it must beat a stone that patters out its skips mid-pond). Medals at 30, 60 and 90.
 */
import { registerActivity, addPoints, finishActivity, setStatus, shout } from '../activities'
import { onRockThrow, dropRocks, handOutOnGo, thrownInRun } from './rocks'
import { recordBest } from './board'
import { ROCK_CONTROLS } from './controls'
import type { RockPondLayout } from './layout'
import { ROCK_DIFFICULTY } from './assist'

export const SKIP_IT_THROWS = 5
export const FAR_BONUS = 12
export const MEDALS: [number, string][] = [[90, 'Gold'], [60, 'Silver'], [30, 'Bronze']]
export const medalFor = (score: number) => MEDALS.find(([m]) => score >= m)?.[1] ?? null

export function registerSkipIt(l: RockPondLayout): () => void {
  let off: (() => void) | null = null
  return registerActivity({
    difficulty: ROCK_DIFFICULTY,
    id: 'skip-it',
    name: 'Skip it',
    blurb: 'Five flat stones. Every skip is a point.',
    goal: 'Get as many skips as you can with five stones.',
    rules: [
      'Every skip on the water is 1 point.',
      'Skip through a floating ring: +3. Reach the far end: +12.',
      'Tilt the stone flat-ish and let go when the throw is full.',
      'Bronze 30, silver 60, gold 90.',
    ],
    place: 'rocks',
    start: { x: l.starts.skip.x, z: l.starts.skip.z, radius: 1.4 },
    leaveRadius: 30,
    scoring: 'points',
    units: 'skips',
    duration: 120,
    controls: ROCK_CONTROLS,
    onStart: (run) => {
      run.data.done = 0
      dropRocks() // a fresh hand at "Go!" (onTick), whatever you picked up before
      setStatus(`Stones left: ${SKIP_IT_THROWS}`)
      off = onRockThrow({
        onSkip: (n) => shout(`${n}`),
        onDone: (r) => {
          if (r.kind !== 'flat' || !thrownInRun(run, r.n)) return
          const done = (run.data.done as number) + 1
          run.data.done = done
          let pts = r.skips
          if (r.rings.length) pts += 3 * r.rings.length
          if (r.far) pts += FAR_BONUS
          if (pts) addPoints(pts, r.skips ? `${r.skips} skips${r.rings.length ? ` + ring${r.rings.length > 1 ? 's' : ''}` : ''}${r.far ? ' + far end!' : ''}` : undefined)
          else shout(`Plunk · ${r.release}`)
          setStatus(`Stones left: ${SKIP_IT_THROWS - done}`)
          if (done >= SKIP_IT_THROWS) {
            const medal = medalFor(run.score)
            if (medal) shout(`${medal}!`)
            finishActivity()
          }
        },
      })
    },
    onTick: (run) => handOutOnGo(run, 'flat', SKIP_IT_THROWS),
    onEnd: (run, result) => {
      off?.()
      off = null
      dropRocks()
      if (result) recordBest('skipIt', run.score) // finished, by the last throw or the clock
    },
  })
}
