/**
 * Swing Jump: three jumps off the swing, your best one counts. Distance is measured
 * along the launch line from under the seat to where you first touch down.
 */
import { finishActivity, registerActivity, setScore, setStatus, shout, type Run } from '../activities'
import { onGameEvent } from '../events'
import { seatRider } from './rider'
import { swingLevel } from './level'
import { endSwing, swingScene, swingSpec, PUMP, LET_GO, FLIP, SLOW } from './shared'
import { sfx } from '../../audio/sfx'

export const JUMPS = 3
/** Medal distances, metres. */
export const MEDALS: { at: number; name: string; colour: string }[] = [
  { at: 3, name: 'Bronze', colour: '#b0713a' },
  { at: 4.5, name: 'Silver', colour: '#c9ced6' },
  { at: 6, name: 'Gold', colour: '#f0c040' },
  { at: 7, name: 'Sky', colour: '#7fd0ff' },
]
export const medalFor = (d: number) => [...MEDALS].reverse().find((m) => d >= m.at) ?? null
/** Seconds after landing before you're back on the seat. */
const RESEAT = 1.5

interface JumpData { jumps: number; best: number; reseatAt: number | null }

export function registerSwingJump(): () => void {
  let off: (() => void) | null = null
  return registerActivity({
    id: 'swing-jump',
    name: 'Swing Jump',
    blurb: 'Three jumps off the swing. How far can you fly?',
    goal: 'Fly as far as you can. Your best of 3 jumps counts.',
    rules: [
      'Pump at the end of each swing to go higher.',
      'Let go on the way forward. Easy: let go when the seat glows green.',
      'Bronze 3 m, Silver 4.5 m, Gold 6 m, Sky 7 m.',
    ],
    ...swingSpec('Swing Jump', 1),
    controls: [PUMP, LET_GO, FLIP, SLOW],
    scoring: 'points',
    units: 'm',
    decimals: 1,
    onStart: (run) => {
      const d: JumpData = { jumps: 0, best: 0, reseatAt: null }
      run.data.jump = d
      seatRider('jump', swingLevel())
      swingScene.lines = true
      swingScene.bestFlag = null
      swingScene.pegs = []
      swingScene.bestTrail = null
      setStatus(`Jump 1 of ${JUMPS}`)
      off = onGameEvent('swing:landed', (e) => landed(run, e.slack ? 0 : e.distance, e.slack, e))
    },
    onTick: (run) => {
      const d = run.data.jump as JumpData
      if (d.reseatAt !== null && run.elapsed >= d.reseatAt) {
        d.reseatAt = null
        seatRider('jump', swingLevel())
      }
    },
    onEnd: () => {
      off?.()
      off = null
      endSwing()
    },
  })
}

function landed(run: Run, distance: number, fell: boolean, at: { x: number; y: number; z: number; trail: number[] }) {
  const d = run.data.jump as JumpData
  if (run.phase !== 'running') return
  const dist = Math.max(0, Math.round(distance * 10) / 10)
  d.jumps++
  const medal = fell ? null : medalFor(dist)
  shout(fell ? 'Fell off! That jump scores 0' : `${medal ? `${medal.name}! ` : ''}${dist.toFixed(1)} m`)
  if (medal) sfx.ding(0.4 + 0.15 * MEDALS.indexOf(medal))
  swingScene.pegs = [...swingScene.pegs, { x: at.x, y: at.y, z: at.z, dist, colour: fell ? '#8a8a8a' : medal?.colour ?? '#efe7d2' }]
  if (dist > d.best) {
    d.best = dist
    swingScene.bestFlag = dist
    swingScene.bestTrail = at.trail
    setScore(dist)
  }
  if (d.jumps >= JUMPS) { finishActivity(); return }
  setStatus(`Jump ${d.jumps + 1} of ${JUMPS} · best ${d.best.toFixed(1)} m`)
  d.reseatAt = run.elapsed + RESEAT
}
