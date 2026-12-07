/**
 * Skip it: five flat stones, score = every skip. A skip through a floating ring
 * is +3, a stone that makes it to the far end +12 (it stops at the bank, so it
 * must beat a stone that patters out its skips mid-pond). Medals at 30, 60 and 90.
 * Each run has a mission (a ring, the far end, a 10-skip throw) worth a bonus.
 */
import { registerActivity, addPoints, finishActivity, setStatus, shout } from '../activities'
import { onRockThrow, dropRocks, handOutOnGo, thrownInRun } from './rocks'
import { recordBest } from './board'
import { ROCK_CONTROLS } from './controls'
import type { RockPondLayout } from './layout'
import { rockSpec, missionPicker, missionTracker } from './shared'

export const SKIP_IT_THROWS = 5
export const FAR_BONUS = 12
export const MEDALS: [number, string][] = [[90, 'Gold'], [60, 'Silver'], [30, 'Bronze']]
export const medalFor = (score: number) => MEDALS.find(([m]) => score >= m)?.[1] ?? null

const nextMission = missionPicker([
  { text: 'Skip through a ring', total: 1, bonus: 5 },
  { text: 'Reach the far end', total: 1, bonus: 5 },
  { text: 'Skip 10 times in one throw', total: 1, bonus: 10 },
  { text: 'Skip through every ring', total: 3, bonus: 15 },
])

interface Stats { best: number; rings: number; far: number }

export function registerSkipIt(l: RockPondLayout): () => void {
  let off: (() => void) | null = null
  return registerActivity({
    ...rockSpec(l, 'Skip it', 0),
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
    scoring: 'points',
    units: 'skips',
    duration: 120,
    controls: ROCK_CONTROLS,
    onStart: (run) => {
      run.data.done = 0
      const stats: Stats = { best: 0, rings: 0, far: 0 }
      run.data.stats = stats
      const m = nextMission()
      const mission = missionTracker(m)
      const ringsSeen = new Set<number>()
      dropRocks() // a fresh hand at "Go!" (onTick), whatever you picked up before
      setStatus(`Stones left: ${SKIP_IT_THROWS}`)
      off = onRockThrow({
        onDone: (r) => {
          if (r.kind !== 'flat' || !thrownInRun(run, r.n)) return
          const done = (run.data.done as number) + 1
          run.data.done = done
          stats.best = Math.max(stats.best, r.skips)
          stats.rings += r.rings.length
          if (r.far) stats.far++
          r.rings.forEach((i) => ringsSeen.add(i))
          let pts = r.skips
          if (r.rings.length) pts += 3 * r.rings.length
          if (r.far) pts += FAR_BONUS
          if (pts) addPoints(pts)
          if (m.text === 'Skip through a ring') mission.progress(stats.rings ? 1 : 0)
          else if (m.text === 'Reach the far end') mission.progress(stats.far ? 1 : 0)
          else if (m.text === 'Skip 10 times in one throw') mission.progress(stats.best >= 10 ? 1 : 0)
          else mission.progress(ringsSeen.size)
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
    resultNote: (run) => {
      const s = run.data.stats as Stats | undefined
      if (!s) return ''
      return `Best throw ${s.best} skips · ${s.rings} ring${s.rings === 1 ? '' : 's'} · ${s.far} to the far end`
    },
    resultBadge: (run) => {
      const m = medalFor(run.score)
      return m === 'Gold' ? 'gold' : m === 'Silver' ? 'silver' : m === 'Bronze' ? 'bronze' : null
    },
  })
}
