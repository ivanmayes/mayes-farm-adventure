/**
 * Riding the tree swing: sitting on the seat, pumping, letting go (or kicking a
 * boot off), flipping in the air and landing. Owns the pendulum, like a vehicle
 * owns its driver: while seated the character's collider is off and the motor
 * just follows the seat. Player.tsx feeds it input once a frame (tickSwing) and
 * draws the body from it; Node checks drive it the same way.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { player } from '../../player/motor'
import { SWING, alongLaunch, bearingDir, restPoint, seatAt, seatVelocity } from '../../world/swings'
import { sampleHeight } from '../../terrain/heightmap'
import { PERFECT_PUSH, SWING_TUNING, amplitude, gradeRelease, type ReleaseGrade, inReleaseWindow, newSwing, pumpSwing, ropeSlack, stepSwing, type PumpGrade, type SwingLevel } from './pendulum'
import { canStartFlip, gradeLanding, newAir, startFlip, stepTrick, type Grade } from '../trampoline/tricks'
import { emitGameEvent } from '../events'
import { activeRun, cancelActivity, shout } from '../activities'
import { sfx } from '../../audio/sfx'
import { fx, juice, pitchLadder } from '../fx'
import { playClip } from '../playerApi'

export type SwingMode = 'free' | 'jump' | 'kick'

export interface SwingInput {
  /** Pump pressed this frame (Space, pad RT). */
  pump: boolean
  /** Let go / kick pressed this frame (Enter, pad A). */
  release: boolean
  /** Feet down, held (C, pad B). */
  drag: boolean
  /** Jump pressed this frame: a flip in the air. */
  jump: boolean
  /** Jump held: stay tucked. */
  tuck: boolean
  /** Stick pulled back: a back flip. */
  back: boolean
  /** Stick tilt 0..1: a flick from rest counts as a pump. */
  stick: number
  /** Get off pressed this frame (E, pad Y). */
  getOff: boolean
}
export const NO_SWING_INPUT: SwingInput = { pump: false, release: false, drag: false, jump: false, tuck: false, back: false, stick: 0, getOff: false }

export interface SwingLanding { distance: number; grade: Grade; slack: boolean; x: number; y: number; z: number; trail: number[] }

/** Most points kept for a flight path (x, y, z each). */
const TRAIL_MAX = 240
/** Pro: past this the rope warns you (radians, 4 degrees under the slack line). */
const SLACK_WARN = SWING_TUNING.slack - (4 * Math.PI) / 180

export const swingRider = {
  state: newSwing(),
  seated: false,
  inFlight: false,
  mode: 'free' as SwingMode,
  level: 'easy' as SwingLevel,
  /** Seconds since sitting down / letting go. */
  seatedT: 0,
  flightT: 0,
  /** The body in the air after letting go (trampoline trick model). */
  air: newAir(),
  releaseSpeed: 0,
  /** When you let go (rider time) and the seat angle then: the body eases from the seat's tilt to upright. */
  releasedAt: -10,
  releaseTheta: 0,
  slack: false,
  lastPump: { grade: '' as PumpGrade | '', at: -10 },
  /** Pumps that counted (not 'spent'), for tests and the dogfood kit. */
  pumps: 0,
  lastDistance: null as number | null,
  time: 0,
  /** Shoe Kick: what happens on "let go" instead (the game launches the boot). */
  onKick: null as ((pos: { x: number; y: number; z: number }, vel: { x: number; y: number; z: number }) => void) | null,
  kickCooldown: 0,
  /** Free swing: E gets you off. */
  onGetOff: null as (() => void) | null,
  stickWas: 0,
  /** This flight's path, x, y, z flat, from let-go to touchdown (Swing.tsx draws it). */
  trail: [] as number[],
  /** Pro: told once per sitting that the rope is going light. */
  warned: false,
  /** How the last let-go was timed (null: the rope went slack). */
  releaseGrade: null as ReleaseGrade | null,
  /** Perfect pumps in a row this sitting. */
  pumpStreak: 0,
  /** Real seconds left of the slow-motion moment after a perfect let-go. */
  slowMo: 0,
  /** The last flight had a flip and you landed it (not a flop). */
  lastFlipLanded: false,
}

const GOLD = '#ffd45a'
/** Each perfect pump in a row chimes one note higher. */
const pumpLadder = pitchLadder(10)

/** How long the let-go slow motion lasts (real seconds) and how slow it starts. */
const SLOW_MO = { time: 0.55, scale: 0.3 }

/**
 * Game time per real second right now: slower for a moment after a perfect let-go,
 * easing back to normal. Player.tsx scales its frame by this; call once a frame.
 */
export function swingTimeScale(realDt: number) {
  const r = swingRider
  if (r.slowMo <= 0) return 1
  r.slowMo = Math.max(0, r.slowMo - realDt)
  const k = r.slowMo / SLOW_MO.time // 1 at the start, 0 at the end
  return 1 - (1 - SLOW_MO.scale) * k * k
}

let hm: Heightmap | null = null
export function initSwing(h: Heightmap) {
  hm = h
}

const motor = () => player.motor

/** Sit on the swing, at rest. */
/** You back up on tiptoes before lifting your feet: every swing starts this far back (radians). */
export const BACK_UP = (30 * Math.PI) / 180

export function seatRider(mode: SwingMode, level: SwingLevel) {
  const m = motor()
  if (!m || !hm) return
  const r = swingRider
  const state = newSwing()
  state.theta = -BACK_UP
  Object.assign(r, { state, seated: true, inFlight: false, mode, level, seatedT: 0, air: newAir(), slack: false, kickCooldown: 0, warned: false, pumpStreak: 0, slowMo: 0 })
  m.collider.setEnabled(false)
  m.vel.set(0, 0, 0)
  m.flying = m.crouching = false
  followSeat()
}

/** Off the swing for good (the game ended): stand beside the seat on the ring side. */
export function standUp() {
  const r = swingRider
  const m = motor()
  if (r.inFlight && m) m.ballistic = false
  r.inFlight = false
  if (!r.seated) return
  r.seated = false
  if (!m || !hm) return
  m.collider.setEnabled(true)
  const rest = restPoint(), l = bearingDir(SWING.limbBearing)
  const x = rest.x + l.x * 1.4, z = rest.z + l.z * 1.4
  m.teleport(m.pos.set(x, sampleHeight(hm, x, z) + 0.05, z))
}

/** Forget the swing without moving the player (fast travel, respawn): a swing game running stops too. */
export function dropRider() {
  const r = swingRider
  if (!r.seated && !r.inFlight) return
  const m = motor()
  if (m) { m.collider.setEnabled(true); m.ballistic = false }
  r.seated = r.inFlight = false
  if (activeRun()?.spec.group?.id === 'swing') cancelActivity()
}

/** Let go: fly off with the seat's speed. `slack`: the rope went slack and dropped you. */
export function releaseRider(slack = false) {
  const m = motor()
  const r = swingRider
  if (!m || !hm || !r.seated) return
  const p = seatAt(hm, r.state.theta)
  const v = seatVelocity(r.state.theta, r.state.omega)
  const grade = slack ? null : gradeRelease(r.state.theta)
  const k = slack ? 0.3 : grade === 'perfect' ? PERFECT_PUSH : 1
  r.releaseGrade = grade
  r.seated = false
  r.inFlight = true
  r.flightT = 0
  r.slack = slack
  r.air = newAir()
  m.collider.setEnabled(true)
  m.teleport(m.pos.set(p.x, p.y, p.z))
  m.vel.set(v.x * k, v.y * k, v.z * k)
  m.ballistic = true
  m.grounded = false
  r.releaseSpeed = Math.hypot(v.x, v.y, v.z) * k
  r.releasedAt = r.time
  r.releaseTheta = r.state.theta
  r.trail = [p.x, p.y, p.z]
  if (slack) { shout('Slack rope! Hold on lower'); juice.shake(0.05) }
  sfx.whoosh(Math.min(1, r.releaseSpeed / 10))
  // Let-go: the view kicks out with you; a perfect one sparkles, slows time for a moment and gets a cheer.
  if (!slack) juice.punchFov(grade === 'perfect' ? 6 : grade === 'good' ? 3.5 : 2)
  if (grade === 'perfect') {
    r.slowMo = SLOW_MO.time
    juice.sparkles(p.x, p.y + 0.4, p.z, 16, GOLD, 3)
    juice.praise('Perfect let-go!', 0.8, GOLD)
    sfx.ding(0.8, 1.5)
  }
}

/** The rider's feet on the seat: where a kicked boot leaves from. */
function footAndKick() {
  const r = swingRider
  const p = seatAt(hm!, r.state.theta)
  const v = seatVelocity(r.state.theta, r.state.omega)
  const d = bearingDir(SWING.launchBearing)
  return {
    pos: { x: p.x + d.x * 0.4, y: p.y - 0.2, z: p.z + d.z * 0.4 },
    vel: { x: v.x * 1.15 + d.x * 1.5, y: v.y * 1.15 + 1.2, z: v.z * 1.15 + d.z * 1.5 },
  }
}

const releaseOpen = () => activeRun()?.phase === 'running'

/** Once a frame, after the motor has moved. */
export function tickSwing(dt: number, inp: SwingInput) {
  const r = swingRider
  r.time += dt
  r.kickCooldown = Math.max(0, r.kickCooldown - dt)
  const flick = inp.stick > 0.6 && r.stickWas < 0.3
  r.stickWas = inp.stick
  if (!r.seated) stepSwing(r.state, dt, { drag: false })
  if (r.seated) {
    r.seatedT += dt
    if ((inp.pump || flick) && !(inp.release && r.mode !== 'kick')) {
      const g = pumpSwing(r.state, r.level)
      if (g !== 'spent') { r.lastPump = { grade: g, at: r.time }; r.pumps++ }
      if (g === 'perfect') {
        r.pumpStreak++
        const seat = seatAt(hm!, r.state.theta)
        sfx.ding(0.25, pumpLadder.next())
        juice.sparkles(seat.x, seat.y + 0.3, seat.z, 3 + Math.min(6, r.pumpStreak), GOLD, 1.2)
        if (r.pumpStreak === 5 || r.pumpStreak === 10) juice.praise(`Pump streak x${r.pumpStreak}!`, 0.45 + r.pumpStreak * 0.03, GOLD)
      } else if (g !== 'spent') { r.pumpStreak = 0; pumpLadder.miss() }
      // A good pump you can hear: legs and rope snapping into the push.
      if (g === 'perfect' || g === 'good') sfx.whoosh(g === 'perfect' ? 0.35 : 0.22)
    }
    const was = Math.sign(r.state.omega)
    const side = Math.sign(r.state.theta)
    stepSwing(r.state, dt, { drag: inp.drag })
    // A creak at each end of the swing, and air rushing past at the bottom once you're going.
    const amp = amplitude(r.state)
    if (was !== 0 && Math.sign(r.state.omega) !== was && amp > 0.15) {
      sfx.creak(Math.min(1, amp / 1.4))
      // Pro: close to the slack line the rope groans and goes light at the top. Ease off!
      if (r.level === 'pro' && amp > SLACK_WARN) {
        sfx.creak(1)
        if (!r.warned) { r.warned = true; shout('The rope is going light. Ease off!') }
      }
    }
    if (side !== 0 && Math.sign(r.state.theta) !== side && amp > 0.7) sfx.whoosh(Math.min(0.3, (amp - 0.5) * 0.3))
    if (ropeSlack(r.state, r.level)) { releaseRider(true); return }
    if (inp.getOff && r.seatedT > 0.4) { r.onGetOff?.(); return }
    if (inp.release && r.seatedT > 0.4 && releaseOpen()) {
      if (r.mode === 'kick') {
        if (r.kickCooldown === 0 && r.onKick) {
          const k = footAndKick()
          r.kickCooldown = 0.6
          r.onKick(k.pos, k.vel)
          sfx.whoosh(0.4)
        }
      } else {
        releaseRider()
        return
      }
    }
    followSeat()
    return
  }
  if (!r.inFlight) return
  const m = motor()
  if (!m) return
  r.flightT += dt
  if (r.trail.length < TRAIL_MAX * 3) r.trail.push(m.pos.x, m.pos.y, m.pos.z)
  const trick = r.level === 'easy' ? 'little' : 'pro'
  if (inp.jump && canStartFlip(r.air, m.vel.y, r.releaseSpeed)) startFlip(r.air, inp.back ? -1 : 1, m.vel.y)
  stepTrick(r.air, dt, { tuck: inp.tuck, twist: 0 }, trick)
  // Down (or stuck somewhere the ground check never says so: give up after 4 s).
  if (r.flightT > 0.1 && (m.grounded || m.swimming || r.flightT > 4)) {
    const grade = gradeLanding(r.air, trick).grade
    const distance = alongLaunch(m.pos.x, m.pos.z)
    r.inFlight = false
    m.ballistic = false
    r.lastDistance = distance
    r.lastFlipLanded = r.air.dir !== 0 && r.air.spin > Math.PI && grade !== 'flop'
    if (r.lastFlipLanded) juice.sparkles(m.pos.x, m.pos.y + 1, m.pos.z, 10, GOLD, 2)
    r.air = newAir()
    // Touchdown: a thud and a dust puff that grow with the fall, and a roll to soak up a long or messy one.
    const fall = Math.min(1, Math.abs(m.vel.y) / 12)
    const feet = m.pos.y
    sfx.thunk(grade === 'flop' ? 0.9 : 0.45 + 0.4 * fall)
    if (!m.swimming) {
      fx.puff(m.pos.x, feet, m.pos.z, 0.45 + 0.6 * fall)
      fx.puff(m.pos.x - m.vel.x * 0.04, feet, m.pos.z - m.vel.z * 0.04, 0.3 + 0.4 * fall)
      if (grade === 'flop' || distance >= 6) playClip('Roll')
      juice.shake(0.02 + 0.06 * fall)
      juice.clods(m.pos.x, feet + 0.05, m.pos.z, 6 + Math.round(10 * fall), '#6f5a3a', 1.6 + 1.4 * fall)
      juice.ring(m.pos.x, feet + 0.04, m.pos.z, 0.8 + 0.8 * fall, '#f3ead2')
    }
    emitGameEvent('swing:landed', { distance, grade, slack: r.slack, x: m.pos.x, y: feet, z: m.pos.z, trail: r.trail.slice() })
  }
}

/** While seated the motor sits on the seat (so distance checks and the HUD see you there). */
function followSeat() {
  const m = motor()
  if (!m || !hm) return
  const r = swingRider
  const p = seatAt(hm, r.state.theta)
  const v = seatVelocity(r.state.theta, r.state.omega)
  m.pos.set(p.x, p.y, p.z)
  m.vel.set(v.x, v.y, v.z)
  m.grounded = false
}

export const releaseGlow = () => swingRider.seated && swingRider.level === 'easy' && inReleaseWindow(swingRider.state)

/** For the test hooks and the HUD. */
export function riderSnapshot() {
  const r = swingRider
  const r1 = (n: number) => Math.round(n * 10) / 10
  return {
    seated: r.seated, inFlight: r.inFlight, mode: r.mode, level: r.level,
    theta: r1((r.state.theta * 180) / Math.PI), omega: Math.round(r.state.omega * 100) / 100,
    amplitudeDeg: r1((amplitude(r.state) * 180) / Math.PI),
    releaseWindow: inReleaseWindow(r.state),
    lastPump: r.lastPump.grade,
    pumps: r.pumps,
    lastDistance: r.lastDistance === null ? null : r1(r.lastDistance),
    flipping: r.air.dir !== 0,
  }
}
