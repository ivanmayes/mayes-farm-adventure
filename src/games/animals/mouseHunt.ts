/**
 * Fox: Mouse hunt. Mice hide in the grass around the fox den; you see the grass
 * rustle over them. Pounce (Space / A) and land on one to catch it. Listening
 * (Q / pad B) makes every mouse rustle at once. As many as you can in 90 seconds.
 * A caught mouse hops up in sight. Pro: a smaller catch and the mice hear you
 * run in, so creep up low (C) or they scurry off.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, addPoints, setStatus, setMission, padOn } from '../activities'
import { onGameEvent } from '../events'
import { fx, juice, pitchLadder } from '../fx'
import { sfx } from '../../audio/sfx'
import { setProps, clearProps, type Prop } from '../props'
import { placeById } from '../../world/places'
import { animalState, becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { player } from '../../player/motor'
import { spotNear, roundRandom } from './common'
import { easyPro, medalNote } from './levels'

export const MOUSE_HUNT = {
  /** Catches closer together than this (seconds) count as a streak. */
  streakGap: 8,
  mice: 5,
  /** Land within this of a mouse to catch it, metres. */
  catchRadius: 2.0,
  /** Mice hide this far from the den. */
  near: 5,
  far: 22,
  rustleEvery: 1.4,
  duration: 90,
  /** Pro: the catch, and how near a running fox gets before a mouse bolts. */
  proCatchRadius: 1.4,
  hearRadius: 4.5,
  /** Faster than this (m/s) and not stalking is loud. */
  loudSpeed: 3,
  scurrySpeed: 7,
}

export const MOUSE_LEVEL = easyPro('mouse-hunt')
export const MOUSE_MEDALS = {
  easy: { gold: 48, silver: 42, bronze: 30 },
  pro: { gold: 16, silver: 11, bronze: 6 },
}

/** show: seconds it stays in sight (scurrying or caught); caught: hopping up, then hides somewhere new. */
interface Mouse { prop: Prop; rustle: number; show: number; vx: number; vz: number; caught: boolean }

export function registerMouseHunt(hm: Heightmap): () => void {
  const den = placeById('fox-den')!.at
  let mice: Mouse[] = []
  let offs: (() => void)[] = []
  let rand = roundRandom(1)
  const hide = (m: Mouse) => {
    const [x, z] = spotNear(hm, den[0], den[1], MOUSE_HUNT.near, MOUSE_HUNT.far, rand)
    m.prop.x = x
    m.prop.z = z
    m.prop.y = sampleHeight(hm, x, z)
    m.prop.hidden = true
    m.rustle = rand() * MOUSE_HUNT.rustleEvery
    m.show = 0
    m.caught = false
  }
  // Juice: catches in a row climb a note each, with a pop of gold and a word of praise.
  const ladder = pitchLadder(10)
  let clock = 0, lastCatch = -99, caughtN = 0
  const gold = () => MOUSE_MEDALS[MOUSE_LEVEL.pro() ? 'pro' : 'easy'].gold
  const unregister = registerActivity({
    id: 'mouse-hunt',
    name: 'Mouse hunt',
    blurb: 'Be the fox. Pounce on the mice hiding in the grass.',
    goal: 'Catch as many mice as you can in 90 seconds.',
    rules: [
      'Watch for the grass rustling: a mouse is under it.',
      'Pounce (jump) and land on it to catch it.',
      'Listen to make every mouse rustle at once.',
      'Pro: mice hear you running. Stalk in low (C), then pounce.',
    ],
    difficulty: MOUSE_LEVEL.difficulty,
    resultNote: medalNote(MOUSE_MEDALS, 'points', 'mice', MOUSE_LEVEL.pro),
    place: 'fox-den',
    controls: animalGameControls('fox'),
    start: { x: den[0] + 4, z: den[1] + 4, radius: 1.8 },
    scoring: 'points',
    units: 'mice',
    duration: MOUSE_HUNT.duration,
    leaveRadius: 45,
    holdForGo: true,
    onStart: () => {
      becomeAnimal('fox')
      rand = roundRandom()
      clock = 0; lastCatch = -99; caughtN = 0; ladder.miss()
      setMission({ text: 'Mice for gold', done: 0, total: gold() })
      mice = Array.from({ length: MOUSE_HUNT.mice }, (): Mouse => ({ prop: { kind: 'mouse', x: 0, y: 0, z: 0 }, rustle: 0, show: 0, vx: 0, vz: 0, caught: false }))
      mice.forEach(hide)
      setProps('mouse-hunt', mice.map((m) => m.prop))
      offs = [
        onGameEvent('animal:land', (e) => {
          if (e.id !== 'fox') return
          const r = MOUSE_LEVEL.pro() ? MOUSE_HUNT.proCatchRadius : MOUSE_HUNT.catchRadius
          const hit = mice.find((m) => !m.caught && Math.hypot(m.prop.x - e.x, m.prop.z - e.z) < r)
          if (!hit) return
          fx.pop(hit.prop.x, hit.prop.y + 0.2, hit.prop.z, '#f0c86a')
          sfx.mouseSqueak()
          addPoints(1, 'Got one!')
          if (clock - lastCatch > MOUSE_HUNT.streakGap) ladder.miss()
          lastCatch = clock
          sfx.chime(ladder.next())
          const y = hit.prop.y
          juice.sparkles(hit.prop.x, y + 0.3, hit.prop.z, 12, '#f0c86a', 1.8)
          juice.ring(hit.prop.x, y + 0.05, hit.prop.z, 1.5, '#fff3c4')
          juice.popup(hit.prop.x, y + 1.1, hit.prop.z, '+1', ladder.step >= 2 ? `${ladder.step} in a row!` : '')
          if (ladder.step === 3) juice.praise('Pounce streak!', 0.6)
          else if (ladder.step === 5) { juice.praise('Mouse master!', 1, '#ffd23f'); juice.punchFov(4) }
          caughtN++
          setMission({ text: 'Mice for gold', done: caughtN, total: gold() })
          // In sight for a moment, hopping up in front of the fox, then off to hide again.
          hit.caught = true
          hit.prop.x = e.x
          hit.prop.z = e.z
          hit.prop.hidden = false
          hit.show = 0.6
          hit.vx = hit.vz = 0
        }),
      ]
    },
    onTick: (_run, dt) => {
      clock += dt
      const listening = animalState.senseT > 0
      const p = player.motor?.pos
      let nearest = Infinity
      const m0 = player.motor
      const loud = !!m0 && m0.grounded && Math.hypot(m0.actualVel.x, m0.actualVel.z) > MOUSE_HUNT.loudSpeed && !m0.crouching
      for (const m of mice) {
        if (m.show > 0) {
          m.show -= dt
          m.prop.x += m.vx * dt
          m.prop.z += m.vz * dt
          const g = sampleHeight(hm, m.prop.x, m.prop.z)
          // Caught: a little hop. Scurrying: along the ground.
          m.prop.y = m.caught ? g + Math.sin(Math.min(1, 1 - m.show / 0.6) * Math.PI) * 0.35 : g
          if (m.show <= 0) {
            if (m.caught) hide(m)
            else if (Math.hypot(m.prop.x - den[0], m.prop.z - den[1]) > MOUSE_HUNT.far + 4) hide(m)
            else {
              m.prop.hidden = true
              fx.puff(m.prop.x, m.prop.y + 0.1, m.prop.z, 0.5)
            }
          }
          continue
        }
        // Pro: a mouse hears a running fox and bolts away from it.
        if (MOUSE_LEVEL.pro() && loud && m0) {
          const dx = m.prop.x - m0.pos.x, dz = m.prop.z - m0.pos.z, d = Math.hypot(dx, dz)
          if (d < MOUSE_HUNT.hearRadius && d > 0.01) {
            m.vx = (dx / d) * MOUSE_HUNT.scurrySpeed
            m.vz = (dz / d) * MOUSE_HUNT.scurrySpeed
            m.prop.rot = Math.atan2(m.vx, m.vz)
            m.prop.hidden = false
            m.show = 0.55
            fx.puff(m.prop.x, m.prop.y + 0.1, m.prop.z, 0.6)
            continue
          }
        }
        m.rustle -= dt * (listening ? 3 : 1)
        if (m.rustle <= 0) {
          m.rustle = MOUSE_HUNT.rustleEvery * (0.7 + rand() * 0.6)
          fx.puff(m.prop.x, m.prop.y + 0.1, m.prop.z, listening ? 0.6 : 0.4)
        }
        if (p) nearest = Math.min(nearest, Math.hypot(m.prop.x - p.x, m.prop.z - p.z))
      }
      setStatus(nearest < 3 ? 'Right here! Pounce!' : nearest < 8 ? `Close… listen (${padOn() ? 'B' : 'Q'})` : 'Look for rustling grass')
    },
    onEnd: () => {
      // The game is over: back to being you.
      becomeHuman()
      offs.forEach((off) => off())
      offs = []
      clearProps('mouse-hunt')
      mice = []
    },
  })
  return unregister
}
