/**
 * Knock the cans: nine cans (four on posts along the north edge, five on a log
 * floating in the pond), 60 seconds, as many flat stones as you like. 10 a can, 20 if
 * the stone skipped first. All nine down ends it with a second-per-point bonus.
 * Three cans in a row without a miss lights Hot hand: 8 seconds of double points.
 */
import { registerActivity, addPoints, finishActivity, setStatus, setMeter } from '../activities'
import { registerTarget, resetTarget } from '../targets'
import { juice } from '../fx'
import { sfx } from '../../audio/sfx'
import { onRockThrow, dropRocks, handOutOnGo, thrownInRun } from './rocks'
import { recordBest } from './board'
import { ROCK_CONTROLS } from './controls'
import type { RockPondLayout } from './layout'
import { rockSpec, missionPicker, missionTracker } from './shared'
import { canFeel, canMiss } from './rockJuice'
import * as THREE from 'three'

export const CAN_RADIUS = 0.14 // big coffee cans: small ones were near impossible past 15 m (dogfood)
export const CAN_HEIGHT = 0.3
/** Cans in a row (no throw that misses between) that light Hot hand, and how long it lasts. */
export const HOT_STREAK = 3
export const HOT_SECONDS = 8

const nextMission = missionPicker([
  { text: 'Knock 3 cans in a row', total: 3, bonus: 10 },
  { text: 'Skip shot a can', total: 1, bonus: 10 },
  { text: 'Clear the floating log', total: 5, bonus: 15 },
])

export function registerCans(l: RockPondLayout): () => void {
  let offs: (() => void)[] = []
  return registerActivity({
    ...rockSpec(l, 'Knock the cans', 1),
    id: 'knock-cans',
    name: 'Knock the cans',
    blurb: 'Nine cans around the pond. Knock them all off.',
    goal: 'Knock down all nine cans before the 60 seconds run out.',
    rules: [
      'Each can is 10 points, 20 if your stone skipped first.',
      'Four cans sit on posts, five on the floating log.',
      `${HOT_STREAK} in a row lights Hot hand: double points for ${HOT_SECONDS} s.`,
      'Get them all and every second left is a bonus point.',
    ],
    scoring: 'points',
    units: 'pts',
    duration: 60,
    controls: ROCK_CONTROLS,
    onStart: (run) => {
      run.data.down = 0
      const m = nextMission()
      const mission = missionTracker(m)
      let streak = 0
      let bestStreak = 0
      let hotLeft = 0
      let logDown = 0
      const hitThrows = new Set<number>()
      run.data.hot = () => hotLeft
      run.data.tickHot = (dt: number) => {
        if (hotLeft <= 0) return
        hotLeft = Math.max(0, hotLeft - dt)
        setMeter({ fill: hotLeft / HOT_SECONDS, label: 'Hot hand!', hot: true })
        if (hotLeft === 0) { juice.tint(null); setMeter({ fill: 0, label: 'Hot hand', hot: false }) }
      }
      setMeter({ fill: 0, label: 'Hot hand', hot: false })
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
          const i = ids.indexOf(id)
          if (i < 0 || !thrownInRun(run, n)) return
          hitThrows.add(n)
          const hot = hotLeft > 0
          const pts = (skipsBefore ? 20 : 10) * (hot ? 2 : 1)
          const down = (run.data.down as number) + 1
          run.data.down = down
          if (i >= 4) logDown++
          streak++
          bestStreak = Math.max(bestStreak, streak)
          addPoints(pts)
          const c = l.cans[i]
          canFeel(new THREE.Vector3(c.x, c.y, c.z), pts, !!skipsBefore, hot)
          if (!hot && streak >= HOT_STREAK) {
            hotLeft = HOT_SECONDS
            juice.tint('#ffcf4a', 0.35)
            juice.flash(0.4, '#fff3c4')
            juice.punchFov(5)
            juice.praise('Hot hand!', 1, '#ffd23f')
            sfx.fanfare()
          } else if (!hot) setMeter({ fill: streak / HOT_STREAK, label: 'Hot hand', hot: false })
          if (m.text === 'Knock 3 cans in a row') mission.progress(Math.min(3, bestStreak))
          else if (m.text === 'Skip shot a can') mission.progress(skipsBefore ? 1 : 0)
          else mission.progress(logDown)
          setStatus(`Cans left: ${ids.length - down}`)
          if (down >= ids.length) {
            const left = Math.max(0, Math.round((run.spec.duration ?? 60) - run.elapsed))
            if (left) addPoints(left, `All down! +${left}`)
            juice.praise('All down!', 1)
            finishActivity()
          }
        },
        onDone: (r) => {
          if (!thrownInRun(run, r.n) || hitThrows.has(r.n)) return
          // A throw that hit nothing breaks the streak (Hot hand, once lit, runs out its time).
          streak = 0
          canMiss()
          if (hotLeft <= 0) setMeter({ fill: 0, label: 'Hot hand', hot: false })
        },
      }))
    },
    onTick: (run, dt) => {
      handOutOnGo(run, 'flat')
      ;(run.data.tickHot as ((dt: number) => void) | undefined)?.(dt)
    },
    onEnd: (run, result) => {
      offs.forEach((off) => off())
      offs = []
      juice.tint(null)
      dropRocks()
      if (result) recordBest('cans', run.score)
    },
    resultNote: (run) => `${run.data.down ?? 0} of 9 cans down`,
  })
}
