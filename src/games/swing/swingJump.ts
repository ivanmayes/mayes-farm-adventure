/**
 * Swing Jump: three jumps off the swing, your best one counts. Distance is measured
 * along the launch line from under the seat to where you first touch down.
 */
import { bestFor, finishActivity, registerActivity, setMission, setScore, setStatus, shout, type Run } from '../activities'
import { juice } from '../fx'
import { player } from '../../player/motor'
import { onGameEvent } from '../events'
import { seatRider, swingRider } from './rider'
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
/** What the landing callout adds about the let-go timing. */
const RELEASE_HINT: Record<string, string> = { perfect: ' · perfect let-go!', good: '', early: ' · let go a beat later!', late: ' · let go a beat sooner!' }
/** Seconds after landing before you're back on the seat. */
const RESEAT = 1.5
/** Seconds between the last landing and the result card. */
const FINISH_HOLD = 1.6

interface JumpData { jumps: number; best: number; reseatAt: number | null; finishAt: number | null; saved: number | null; mission: Mission; missionDone: boolean }

/** One small goal per round, shown in the mission chip. */
interface Mission { text: string; test: (dist: number, fell: boolean) => boolean }
const MISSIONS: ((saved: number | null) => Mission)[] = [
  () => ({ text: 'Get a perfect let-go', test: (_, fell) => !fell && swingRider.releaseGrade === 'perfect' }),
  (saved) => {
    const next = MEDALS.find((m) => m.at > (saved ?? 0)) ?? MEDALS[MEDALS.length - 1]
    return { text: `Land past ${next.at} m (${next.name})`, test: (dist) => dist >= next.at }
  },
  () => ({ text: '5 perfect pumps in a row', test: () => swingRider.pumpStreak >= 5 }),
  () => ({ text: 'Flip and land it', test: (_, fell) => !fell && swingRider.lastFlipLanded }),
]
let missionTurn = 0

function tickMission(d: JumpData, dist: number, fell: boolean) {
  if (d.missionDone || !d.mission.test(dist, fell)) return
  d.missionDone = true
  setMission({ text: d.mission.text, done: 1, total: 1 })
  // A pop-up over you, so it doesn't talk over the medal cheer.
  const p = player.motor?.pos
  if (p) juice.popup(p.x, p.y + 2.3, p.z, 'Mission done!', d.mission.text, '#9fe870')
  sfx.ding(0.9, 1.25)
}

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
      const saved = bestFor('swing-jump')
      const d: JumpData = { jumps: 0, best: 0, reseatAt: null, finishAt: null, saved, mission: MISSIONS[missionTurn++ % MISSIONS.length](saved), missionDone: false }
      setMission({ text: d.mission.text, done: 0, total: 1 })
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
      if (d.finishAt !== null && run.elapsed >= d.finishAt) { finishActivity(); return }
      if (d.reseatAt !== null && run.elapsed >= d.reseatAt) {
        d.reseatAt = null
        seatRider('jump', swingLevel())
      }
    },
    onEnd: () => {
      off?.()
      off = null
      setMission(null)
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
  const hint = fell ? '' : RELEASE_HINT[swingRider.releaseGrade ?? 'good']
  shout(fell ? 'Fell off! That jump scores 0' : `${medal ? `${medal.name === 'Sky' ? 'Sky jump' : medal.name}! ` : ''}${dist.toFixed(1)} m${hint}`)
  if (medal) sfx.ding(0.4 + 0.15 * MEDALS.indexOf(medal))
  swingScene.pegs = [...swingScene.pegs, { x: at.x, y: at.y, z: at.z, dist, colour: fell ? '#8a8a8a' : medal?.colour ?? '#efe7d2' }]
  // The medal, big: a ring in its colour where you landed, a flash for Gold and Sky.
  if (medal) {
    const rank = MEDALS.indexOf(medal)
    juice.ring(at.x, at.y + 0.05, at.z, 1.2 + 0.3 * rank, medal.colour)
    juice.praise(medal.name === 'Sky' ? 'Sky jump!' : `${medal.name}!`, 0.4 + 0.18 * rank, medal.colour)
    if (rank >= 2) juice.flash(0.18 + 0.1 * (rank - 2), medal.colour)
  }
  // Beat your best: this run's (jumps 2 and 3) or ever, at this level.
  const ever = d.saved ?? 0
  if (!fell && (dist > ever || (d.jumps > 1 && dist > d.best))) {
    const record = dist > ever && ever > 0
    juice.ring(at.x, at.y + 0.06, at.z, record ? 3 : 2, '#ffd45a')
    juice.sparkles(at.x, at.y + 0.6, at.z, record ? 26 : 14, '#ffd45a', 3)
    juice.popup(at.x, at.y + 1.6, at.z, record ? 'Personal best!' : 'New best!', `${dist.toFixed(1)} m`, '#ffd45a')
    sfx.fanfare()
  }
  tickMission(d, dist, fell)
  if (dist > d.best) {
    d.best = dist
    swingScene.bestFlag = dist
    swingScene.bestTrail = at.trail
    setScore(dist)
  }
  // The last jump: a moment to enjoy the landing before the result card.
  if (d.jumps >= JUMPS) { d.finishAt = run.elapsed + FINISH_HOLD; setStatus('That was your last jump'); return }
  setStatus(`Jump ${d.jumps + 1} of ${JUMPS} · best ${d.best.toFixed(1)} m`)
  d.reseatAt = run.elapsed + RESEAT
}
