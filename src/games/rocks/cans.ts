/**
 * Knock the cans: nine cans (four on posts along the north edge, five on a log
 * floating in the pond), 60 seconds, as many flat stones as you like. 10 a can, 20 if
 * the stone skipped first. All nine down ends it with a second-per-point bonus.
 */
import { registerActivity, addPoints, finishActivity, setStatus } from '../activities'
import { registerTarget, resetTarget } from '../targets'
import { onRockThrow, dropRocks, handOutOnGo, thrownInRun } from './rocks'
import { recordBest } from './board'
import { ROCK_CONTROLS } from './controls'
import type { RockPondLayout } from './layout'
import { ROCK_DIFFICULTY } from './assist'

export const CAN_RADIUS = 0.14 // big coffee cans: small ones were near impossible past 15 m (dogfood)
export const CAN_HEIGHT = 0.3

export function registerCans(l: RockPondLayout): () => void {
  let offs: (() => void)[] = []
  return registerActivity({
    difficulty: ROCK_DIFFICULTY,
    id: 'knock-cans',
    name: 'Knock the cans',
    blurb: 'Nine cans around the pond. Knock them all off.',
    goal: 'Knock down all nine cans before the 60 seconds run out.',
    rules: [
      'Each can is 10 points, 20 if your stone skipped first.',
      'Four cans sit on posts, five on the floating log.',
      'Get them all and every second left is a bonus point.',
    ],
    place: 'rocks',
    start: { x: l.starts.cans.x, z: l.starts.cans.z, radius: 1.4 },
    leaveRadius: 30,
    scoring: 'points',
    units: 'pts',
    duration: 60,
    controls: ROCK_CONTROLS,
    onStart: (run) => {
      run.data.down = 0
      dropRocks() // a fresh hand at "Go!" (onTick), whatever you picked up before
      const ids = l.cans.map((c, i) => {
        const id = `rocks:can:${i}`
        offs.push(registerTarget({ id, kind: 'can', x: c.x, y: c.y, z: c.z, radius: CAN_RADIUS, height: CAN_HEIGHT, points: 10, colour: '#c8372d' }))
        resetTarget(id)
        return id
      })
      setStatus(`Cans left: ${ids.length}`)
      offs.push(onRockThrow({
        onTarget: (id, skipsBefore, n) => {
          if (!ids.includes(id) || !thrownInRun(run, n)) return
          const down = (run.data.down as number) + 1
          run.data.down = down
          addPoints(skipsBefore ? 20 : 10, skipsBefore ? 'Skip shot! +20' : 'Clang! +10')
          setStatus(`Cans left: ${ids.length - down}`)
          if (down >= ids.length) {
            const left = Math.max(0, Math.round((run.spec.duration ?? 60) - run.elapsed))
            if (left) addPoints(left, `All down! +${left}`)
            finishActivity()
          }
        },
      }))
    },
    onTick: (run) => handOutOnGo(run, 'flat'),
    onEnd: (run, result) => {
      offs.forEach((off) => off())
      offs = []
      dropRocks()
      if (result) recordBest('cans', run.score)
    },
  })
}
