/**
 * Each animal's sense (Q / pad B) does something you can see, in free play as well as
 * in its home game:
 *   fox    listen        every animal within earshot pings: a ring and its name
 *   eagle  sharp eyes    the view zooms in (juice.ts) and animals far below are marked
 *   horse  whinny        rears up; the other horses in the field answer and come over
 *   bull   snort         steam from the nose, paws the ground, then charges for a moment
 *   bear   sniff         a trail of scent leads off to the nearest animal
 *   snake  taste the air prey close by glows for a moment
 * Games that use the sense themselves (mouse hunt, honey hunt, egg raid) keep theirs:
 * the markers stay out of the way while a game runs.
 */
import { juice, juiceState } from '../games/fx'
import { registerGameState } from '../debug/testHooks'
import { onGameEvent } from '../games/events'
import { activeRun } from '../games/activities'
import { playerRequests } from '../games/playerApi'
import { sfx } from '../audio/sfx'
import { sampleHeight } from '../terrain/heightmap'
import { player } from '../player/motor'
import { callHerd } from '../scene/Animals'
import { wildlifeLive } from '../wildlife/live'
import { registerThreat } from '../wildlife/threats'
import { FLYOVER, type Agent } from '../wildlife/brain'
import { animalState } from './state'
import { animalMotion } from './juice'

export const SENSE = {
  /** Marks shown at most (the nearest), and names written over the nearest few. */
  marks: 8,
  names: 4,
  range: { fox: 50, eagle: 170, bear: 90, snake: 30 } as Record<string, number>,
  /** Horse: how far the herd hears a whinny, how long the rear lasts. */
  herdRange: 120,
  rear: 0.9,
  /** Bull: the charge after a snort. */
  charge: 2.2,
  /** Whinny and snort startle wildlife this close. */
  startle: 22,
}

/** Live while a sense effect runs (Player reads rear and charge each frame). */
export const senseFx = { rearT: 0, chargeT: 0, scareT: 0, trail: null as null | { x: number; z: number; t: number; step: number }, last: null as null | { id: string; found: number } }

const ground = () => player.motor?.pos

function near(range: number, small = false): { a: Agent; d: number }[] {
  const p = ground()
  if (!p) return []
  const out: { a: Agent; d: number }[] = []
  for (const a of wildlifeLive.agents) {
    if (!a.present || a.tile === FLYOVER) continue
    if (small && a.sp.length > 0.8) continue
    const d = Math.hypot(a.x - p.x, a.z - p.z)
    if (d <= range) out.push({ a, d })
  }
  return out.sort((u, v) => u.d - v.d)
}

/**
 * Ring, sparkle column and (for the nearest few) a name over each animal, and a
 * spark on the ground a step from you pointing at each, so you know which way to go
 * even when it's off screen.
 */
function mark(list: { a: Agent; d: number }[], colour: string, withDistance = false) {
  const hm = player.motor?.hm
  const p = ground()
  if (!hm || !p) return
  const pointerY = player.motor!.grounded ? p.y + 0.15 : p.y - 0.4
  for (const { a, d } of list.slice(0, SENSE.marks)) {
    const k = Math.min(2.6, d) / (d || 1)
    const px = p.x + (a.x - p.x) * k, pz = p.z + (a.z - p.z) * k
    juice.sparkles(px, pointerY, pz, 4, colour, 0.5)
    juice.ring(px, pointerY, pz, 0.45, colour)
  }
  list.slice(0, SENSE.marks).forEach(({ a, d }, i) => {
    const gy = sampleHeight(hm, a.x, a.z) + a.lift
    juice.ring(a.x, gy + 0.05, a.z, 1.2 + a.sp.length * 0.5, colour)
    juice.sparkles(a.x, gy + 0.6, a.z, 6, colour, 1.2)
    if (i < SENSE.names) juice.popup(a.x, gy + 1.4 + a.sp.length * 0.5, a.z, a.sp.name, withDistance ? `${Math.round(d)} m` : '', colour)
  })
}

/** What the sense found, mid-screen (a world pop-up gets left behind by a flying eagle). */
function sayAbove(text: string, colour = '#fff6d8') {
  juice.praise(text, 0.2, colour)
}

let started = false
export function startAnimalSenses(): () => void {
  if (started) return () => {}
  started = true
  const offs = [
    registerGameState('senses', () => ({ last: senseFx.last, rear: senseFx.rearT > 0, charge: senseFx.chargeT > 0, popups: juiceState.count.popup, fov: Math.round(animalMotion.fov * 10) / 10, fovAdded: Math.round(animalMotion.fovAdded * 10) / 10 })),
    registerThreat(() => {
      const p = ground()
      return senseFx.scareT > 0 && p ? { x: p.x, z: p.z, factor: 0, startle: SENSE.startle } : null
    }),
    onGameEvent('animal:sense', ({ id }) => {
      const p = ground()
      if (!p) return
      senseFx.last = { id, found: 0 }
      const inGame = !!activeRun()
      if (id === 'horse') {
        senseFx.rearT = SENSE.rear
        senseFx.scareT = 0.3
        juice.ring(p.x, p.y + 0.05, p.z, 2.2, '#f2e6c8')
        juice.clods(p.x, p.y + 0.05, p.z, 10, '#cdb894', 1.4)
        const n = callHerd(['Horse', 'Horse_White', 'Donkey'], p.x, p.z, SENSE.herdRange)
        senseFx.last.found = n
        if (n) setTimeout(() => sfx.whinny(0.55), 700)
        if (!inGame) sayAbove(n ? `${n} coming!` : 'No answer')
        return
      }
      if (id === 'bull') {
        senseFx.chargeT = SENSE.charge
        senseFx.scareT = 0.3
        const f = animalState.facing
        const hx = p.x + Math.sin(f) * 1.4, hz = p.z + Math.cos(f) * 1.4
        juice.sparkles(hx, p.y + 1.0, hz, 14, '#f4f1e8', 1.6) // steam from the nose
        juice.clods(p.x, p.y + 0.05, p.z, 12, '#5a4326', 2)
        juice.shake(0.06)
        juice.punchFov(4)
        if (!inGame) juice.praise('Charge!', 0.6)
        return
      }
      if (inGame) return
      if (id === 'eagle') {
        const list = near(SENSE.range.eagle)
        senseFx.last.found = list.length
        mark(list, '#ffe39a', true)
        sayAbove(list.length ? `${list.length} seen` : 'Nothing')
      } else if (id === 'fox') {
        const list = near(SENSE.range.fox)
        senseFx.last.found = list.length
        mark(list, '#fff3c4')
        sayAbove(list.length ? `${list.length} heard` : 'All quiet')
      } else if (id === 'snake') {
        const list = near(SENSE.range.snake, true)
        senseFx.last.found = list.length
        mark(list, '#c8f08a')
        sayAbove(list.length ? `${list.length} prey` : 'No prey')
      } else if (id === 'bear') {
        const list = near(SENSE.range.bear)
        senseFx.last.found = list.length
        const t = list[0]
        if (t) {
          senseFx.trail = { x: t.a.x, z: t.a.z, t: 2.5, step: 0 }
          mark([t], '#f0c86a', true)
        } else sayAbove('No scent')
      }
    }),
  ]
  return () => {
    offs.forEach((off) => off())
    started = false
  }
}

/** Every frame (Player): timers, the bull's charge and the bear's scent trail. */
export function tickSenses(dt: number) {
  senseFx.rearT = Math.max(0, senseFx.rearT - dt)
  senseFx.scareT = Math.max(0, senseFx.scareT - dt)
  if (senseFx.chargeT > 0) {
    senseFx.chargeT -= dt
    const on = senseFx.chargeT > 0 && animalState.id === 'bull'
    playerRequests.autoSprint = on
    if (!on) senseFx.chargeT = 0
  }
  const tr = senseFx.trail
  const p = ground()
  if (tr && p) {
    tr.t -= dt
    tr.step -= dt
    if (tr.t <= 0 || animalState.id !== 'bear') senseFx.trail = null
    else if (tr.step <= 0) {
      // Puffs of scent drifting along the line from the bear to what it smells.
      tr.step = 0.12
      const dx = tr.x - p.x, dz = tr.z - p.z, d = Math.hypot(dx, dz) || 1
      const k = Math.min(d, 2 + Math.random() * Math.min(35, d)) / d
      juice.sparkles(p.x + dx * k, p.y + 0.5, p.z + dz * k, 2, '#f0c86a', 0.4)
    }
  }
}

/** The horse rearing up for a whinny: extra nose-up pitch, radians. */
export const rearPitch = () => {
  const t = senseFx.rearT / SENSE.rear
  return t > 0 ? Math.sin(t * Math.PI) * 0.7 : 0
}
