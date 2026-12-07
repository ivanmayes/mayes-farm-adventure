/**
 * Bull: Eight-second rodeo. Inside the ring of bales the bull bucks and twists
 * on its own; you lean against it with the stick (A / D) to stay on. Lean too
 * far either way and you're off (you land on your feet). 10 points a second,
 * 20 more for the full eight seconds.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, setScore, setStatus, setMission, setMeter, shout, finishActivity, type GameControl, type Run } from '../activities'
import { setProps, clearProps, type Prop } from '../props'
import { freezePlayer } from '../playerApi'
import { fx, juice, pitchLadder } from '../fx'
import { frameInput } from '../../controls/frameInput'
import { placeById } from '../../world/places'
import { animalState, becomeAnimal, becomeHuman } from '../../animals/state'
import { player } from '../../player/motor'
import { roundRandom } from './common'
import { easyPro, medalNote } from './levels'
import { sfx } from '../../audio/sfx'

export const RODEO = {
  ride: 8,
  ringRadius: 11,
  bales: 14,
  /** How hard the bull throws you sideways (balance units per second at full strength). */
  push: 1.25,
  /** How fast leaning corrects it. */
  lean: 2.1,
  /** A new buck every this many seconds (it speeds up). */
  every: [1.1, 0.6] as [number, number],
  /** Fixed seed for the bucks (tests); unset = a new ride every time. */
  seed: 0,
}

/** Pro: the bull throws harder and bucks sooner. Easy is the numbers above. */
export const RODEO_PRO = { push: 2.85, every: [0.78, 0.4] as [number, number] }
/** Bests are kept per level; X on the start card switches. */
export const RODEO_LEVEL = easyPro('rodeo', 'Bull')
export const setRodeoLevel = RODEO_LEVEL.set
/** A full ride is 100 points on either level. */
export const RODEO_MEDALS = {
  easy: { gold: 100, silver: 60, bronze: 30 },
  pro: { gold: 100, silver: 60, bronze: 30 },
}
const rodeoNumbers = () => (RODEO_LEVEL.pro() ? RODEO_PRO : RODEO)

const CONTROLS: GameControl[] = [
  { key: 'A / D', pad: 'Stick', label: 'lean left / right' },
]

/** -1 = falling off left, 1 = right. The HUD line draws it. */
export function balanceBar(b: number) {
  const n = 9, i = Math.round(((b + 1) / 2) * (n - 1))
  return `◀ ${Array.from({ length: n }, (_, k) => (k === i ? '●' : k === (n - 1) / 2 ? '┃' : '─')).join('')} ▶`
}

export function registerRodeo(hm: Heightmap): () => void {
  const at = placeById('bull-ring')!.at
  const bales: Prop[] = Array.from({ length: RODEO.bales }, (_, i) => {
    const a = (i / RODEO.bales) * Math.PI * 2
    const x = at[0] + Math.sin(a) * RODEO.ringRadius, z = at[1] + Math.cos(a) * RODEO.ringRadius
    return { kind: 'bale', x, y: sampleHeight(hm, x, z), z, rot: a }
  })
  // The bales stand there all the time, so you can see the ring from the pasture.
  setProps('rodeo-ring', bales)
  let balance = 0, drift = 0, nextBuck = 0
  let rand = Math.random
  // Juice: seconds held climb a pitch ladder.
  const ladder = pitchLadder(8)
  let held = 0
  const throwOff = (side: number) => {
    const m = player.motor
    becomeHuman()
    if (m && side) {
      const a = animalState.facing + (side > 0 ? -Math.PI / 2 : Math.PI / 2)
      m.pos.x += Math.sin(a) * 1.6
      m.pos.z += Math.cos(a) * 1.6
      m.teleport(m.pos)
    }
  }

  const unregister = registerActivity({
    id: 'rodeo',
    name: 'Eight-second rodeo',
    blurb: 'Ride the bull for eight seconds. Lean to stay on!',
    goal: 'Stay on the bucking bull for eight seconds.',
    rules: [
      'The bull bucks and twists by itself.',
      'Lean the other way (A / D or the stick) to keep the dot in the middle.',
      'Too far either way and you fall off: 10 points for every second you lasted.',
    ],
    place: 'bull-ring',
    controls: CONTROLS,
    start: { x: at[0], z: at[1] + 3, radius: 2.2 },
    scoring: 'points',
    units: 'pts',
    difficulty: RODEO_LEVEL.difficulty,
    resultNote: medalNote(RODEO_MEDALS, 'points', 'pts', RODEO_LEVEL.pro),
    countdown: 3,
    leaveRadius: 40,
    holdForGo: true,
    onStart: () => {
      becomeAnimal('bull')
      balance = 0
      drift = 0
      nextBuck = 0.8
      rand = roundRandom(RODEO.seed || undefined)
      held = 0
      ladder.miss()
      setMission({ text: 'Hold on', done: 0, total: RODEO.ride })
    },
    onTick: (run: Run, dt: number) => {
      freezePlayer(dt + 0.05) // the bull goes where it likes, not where you steer
      const t = Math.min(1, run.elapsed / RODEO.ride)
      const { push, every } = rodeoNumbers()
      nextBuck -= dt
      if (nextBuck <= 0) {
        nextBuck = every[0] + (every[1] - every[0]) * t
        drift = (rand() < 0.5 ? -1 : 1) * (0.6 + rand() * 0.4) * (0.7 + t * 0.6)
        animalState.buckRequest = 0.5 + t * 0.5
        if (Math.random() < 0.35) sfx.bellow(0.6 + t * 0.4)
        const m = player.motor
        if (m) {
          // Twist: swing round a little each buck.
          animalState.facing += drift * 0.5
          fx.puff(m.pos.x, m.pos.y, m.pos.z, 0.8)
          // The bull's signature: every buck kicks the camera and sprays dirt.
          juice.clods(m.pos.x, m.pos.y + 0.1, m.pos.z, 10 + Math.round(t * 8), '#5a4326', 2.2 + t)
          juice.shake(0.04 + t * 0.05)
        }
      }
      balance += (drift * push - frameInput.moveX * RODEO.lean) * dt
      balance *= 1 - dt * 0.3
      setScore(Math.round(run.elapsed * 10))
      setStatus(balanceBar(Math.max(-1, Math.min(1, balance))))
      // Each whole second on: a note higher, and the mission chip ticks up.
      const secs = Math.min(RODEO.ride, Math.floor(run.elapsed))
      if (secs > held) {
        held = secs
        sfx.chime(ladder.next())
        setMission({ text: 'Hold on', done: secs, total: RODEO.ride })
        if (secs === RODEO.ride / 2) juice.praise('Halfway!', 0.5)
        else if (secs === RODEO.ride - 2) juice.praise('Hang on!', 0.7)
      }
      const tip = Math.abs(balance)
      setMeter({ fill: Math.min(1, tip), label: 'Wobble', hot: tip > 0.7 })
      if (Math.abs(balance) >= 1) {
        shout('Thrown off!')
        sfx.thunk(1)
        juice.shake(0.15)
        const m = player.motor
        if (m) juice.clods(m.pos.x, m.pos.y + 0.1, m.pos.z, 16, '#5a4326', 2.6)
        throwOff(balance)
        finishActivity()
      } else if (run.elapsed >= RODEO.ride) {
        setScore(RODEO.ride * 10 + 20)
        shout('Eight seconds! Full ride!')
        sfx.fanfare()
        juice.praise('Full ride!', 1, '#ffd23f')
        juice.punchFov(6)
        juice.flash(0.35, '#ffd23f')
        throwOff(0)
        finishActivity()
      }
    },
    onEnd: () => {
      // The game is over: back to being you.
      becomeHuman()
      setStatus('')
    },
  })
  return () => {
    unregister()
    clearProps('rodeo-ring')
  }
}
