/**
 * On the wall: binds the climbing rules (climb.ts) to the character, like the swing's rider.ts.
 * While climbing the character's collider is off and the motor just follows the body; Player.tsx
 * feeds input once a frame (tickClimber), draws the body from `climber.body` (pelvis, hands, feet)
 * with climbPose.ts, and points the camera at the wall.
 *
 * Phases: 'climb' (on the route), 'lower' (you let go: the top rope lowers you to the ground),
 * 'topout' (pulling over the top edge, then standing up behind it).
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../../terrain/heightmap'
import { player } from '../../player/motor'
import { characterById } from '../../player/characters'
import { world } from '../../world/store'
import { aimHold, catchDyno, reach, fall, newClimb, stepClimb, tryMove, useChalk, type ClimbEvent, type ClimbLevel, type ClimbState, type Hand } from './climb'
import { routeNormal, routePoint, routeStart, type Route, type HoldType } from './routes'
import { coachAimHint, coachEvents, coachFreeze, coachInput } from './coach'
/** How a hand holds on: a hold's shape, round the rope, or open (reaching). */
export type GripKind = HoldType | 'rope' | 'open'

export interface ClimbInput {
  /** Stick / WASD: which way to reach (x right, y up). */
  x: number
  y: number
  /** Pressed this frame: the left hand (Q, LT), the right hand (E, RT), either hand (Space, A). */
  left: boolean
  right: boolean
  reach: boolean
  /** Pressed this frame: chalk (C, X). */
  chalk: boolean
  /** Held: let go and be lowered (Backspace, B). */
  letGo: boolean
}
export const NO_CLIMB_INPUT: ClimbInput = { x: 0, y: 0, left: false, right: false, reach: false, chalk: false, letGo: false }

type Phase = 'climb' | 'lower' | 'topout'
/** A hand or foot on its way from one spot to another (route coordinates). */
interface Limb { u: number; y: number; fu: number; fy: number; tu: number; ty: number; t: number; dur: number; arc: number }
const newLimb = (u: number, y: number): Limb => ({ u, y, fu: u, fy: y, tu: u, ty: y, t: 1, dur: 0.3, arc: 0 })

export const LET_GO_HOLD = 0.8
export const TOPOUT_TIME = 1.3
export const LOWER_SPEED = 3.2

export const climber = {
  on: false,
  phase: 'climb' as Phase,
  state: null as ClimbState | null,
  /** The last climb's state, kept after it ends (the results card reads it). */
  lastState: null as ClimbState | null,
  route: null as Route | null,
  /** Where the stick points for each hand, and for "either hand" (hold indexes, -1 none). */
  aim: { l: -1, r: -1, any: -1 },
  /** The body in route coordinates: pelvis u, y and how far off the rock. */
  pelvis: { u: 0, y: 0, off: 0.35 },
  hands: { l: newLimb(0, 0), r: newLimb(0, 0) },
  feet: { l: newLimb(0, 0), r: newLimb(0, 0) },
  /** World positions for the body (Player.tsx reads these). */
  body: {
    pelvis: new THREE.Vector3(), out: new THREE.Vector3(1, 0, 0), facing: 0, onWall: 0,
    handL: new THREE.Vector3(), handR: new THREE.Vector3(), footL: new THREE.Vector3(), footR: new THREE.Vector3(),
    /** How each hand holds on (climbPose.ts closes the fingers to suit). */
    gripL: 'open' as GripKind, gripR: 'open' as GripKind,
    /** Feet standing on a foothold (toes on it) rather than smearing or stepping. */
    footOnL: false, footOnR: false,
    /** Where the rope ties in (the harness), world. */
    harness: new THREE.Vector3(),
  },
  letGoT: 0,
  phaseT: 0,
  /** On the wall but waiting for Go: no moves, no grip used. */
  locked: false,
  /** The level's body scale (Amirah is smaller): reach on the wall stays the same, the body fits. */
  scale: 1,
  shown: { l: -1, r: -1 },
  lowerFrom: 0,
  /** Where you stand after the top. */
  stand: new THREE.Vector3(),
  /** How far behind the lip the stand spot is (the mantle moves the body that far back). */
  standBack: 1.4,
  topoutFrom: { u: 0, y: 0, off: 0 },
  /** The game listens: shouts, sounds, the end of the run. */
  onEvent: null as ((e: ClimbEvent | { kind: 'lowered' } | { kind: 'stood' }) => void) | null,
}

let hm: Heightmap | null = null
export function initClimber(h: Heightmap) { hm = h }

const motor = () => player.motor

/** Who's climbing: the player's character's name. */
export const climberName = () => characterById(world().character).name

/** On the wall at the start holds. */
export function startClimb(route: Route, level: ClimbLevel) {
  const m = motor()
  if (!m || !hm) return
  const s = newClimb(route, level)
  climber.state = climber.lastState = s
  climber.route = route
  climber.on = true
  climber.phase = 'climb'
  climber.letGoT = climber.phaseT = 0
  climber.scale = characterById(world().character).scale
  const a = route.holds[s.l], b = route.holds[s.r]
  climber.hands.l = newLimb(a.u, a.y)
  climber.hands.r = newLimb(b.u, b.y)
  climber.shown = { l: s.l, r: s.r }
  const k = climber.scale
  climber.pelvis = { u: (a.u + b.u) / 2, y: Math.max(0.15, (a.y + b.y) / 2 - 0.95 * k), off: 0.34 * k }
  climber.feet.l = newLimb(climber.pelvis.u - 0.2 * k, Math.max(0.1, climber.pelvis.y - 0.8 * k))
  climber.feet.r = newLimb(climber.pelvis.u + 0.2 * k, Math.max(0.1, climber.pelvis.y - 0.8 * k))
  m.collider.setEnabled(false)
  m.vel.set(0, 0, 0)
  m.flying = m.crouching = m.swimming = false
  placeBody(0)
  followBody()
}

/** Off the wall for good. `where`: stand at the foot (out from the wall) or keep the motor where it is. */
export function endClimb(where: 'foot' | 'stay' = 'foot') {
  const m = motor()
  const r = climber.route
  climber.on = false
  climber.state = null
  climber.body.onWall = 0
  if (!m || !hm) return
  m.collider.setEnabled(true)
  if (where === 'foot' && r) {
    // Back in the route's start ring, so one press of E goes again.
    const st = routeStart(r)
    m.teleport(new THREE.Vector3(st.x, sampleHeight(hm, st.x, st.z) + 0.05, st.z))
  } else {
    m.teleport(m.pos)
  }
}

/** Forget the wall without moving the player (fast travel, respawn). */
export function dropClimber() {
  if (!climber.on) return
  climber.on = false
  climber.state = null
  climber.body.onWall = 0
  const m = motor()
  if (m) m.collider.setEnabled(true)
}

function startLimb(l: Limb, u: number, y: number, dur: number, arc: number) {
  if (l.t < 1) { l.u = THREE.MathUtils.lerp(l.fu, l.tu, ease(l.t)); l.y = THREE.MathUtils.lerp(l.fy, l.ty, ease(l.t)) }
  l.fu = l.u; l.fy = l.y; l.tu = u; l.ty = y; l.t = 0; l.dur = dur; l.arc = arc
}
const ease = (t: number) => t * t * (3 - 2 * t)
function stepLimb(l: Limb, dt: number) {
  if (l.t >= 1) { l.u = l.tu; l.y = l.ty; return 0 }
  l.t = Math.min(1, l.t + dt / l.dur)
  const e = ease(l.t)
  l.u = THREE.MathUtils.lerp(l.fu, l.tu, e)
  l.y = THREE.MathUtils.lerp(l.fy, l.ty, e)
  return Math.sin(Math.PI * l.t) * l.arc
}

/** Once a frame. */
export function tickClimber(dt: number, inp: ClimbInput) {
  const s = climber.state
  const r = climber.route
  if (!climber.on || !s || !r) return
  climber.phaseT += dt
  if (climber.phase === 'climb' && climber.locked) {
    climber.aim.l = climber.aim.r = climber.aim.any = -1
  } else if (climber.phase === 'climb') {
    stepClimb(s, dt, coachFreeze())
    // Aim: what each hand would go for, given the stick.
    climber.aim.l = aimHold(s, inp.x, inp.y, 'l')
    climber.aim.r = aimHold(s, inp.x, inp.y, 'r')
    climber.aim.any = aimHold(s, inp.x, inp.y, null)
    // The coach can ask for a hold: with the stick left alone, the ring goes there.
    // That's the other half of a rest ledge: the hand that isn't on the ledge goes.
    const hint = coachAimHint()
    let hintHand: Hand | null = null
    if (hint >= 0 && Math.hypot(inp.x, inp.y) < 0.3) {
      const h: Hand = s.route.holds[s.l].type === 'ledge' ? 'r' : 'l'
      if (reach(s, h, hint) === 1) { climber.aim.any = hint; climber.aim[h] = hint; hintHand = h }
    }
    // The coach (coach.ts) may hold some presses back while it teaches one thing.
    inp = coachInput(s, inp, climber.aim.any, dt)
    const kid = s.level === 'kid'
    if (s.dyno) {
      if (inp.left || inp.right || inp.reach) catchDyno(s)
    } else if (inp.reach || (kid && (inp.left || inp.right))) tryMove(s, climber.aim.any, hintHand)
    else if (inp.left) tryMove(s, climber.aim.l, 'l')
    else if (inp.right) tryMove(s, climber.aim.r, 'r')
    if (inp.chalk) useChalk(s)
    climber.letGoT = inp.letGo ? climber.letGoT + dt : 0
    if (climber.letGoT > LET_GO_HOLD && s.falling === 0) {
      climber.phase = 'lower'
      climber.phaseT = 0
      climber.lowerFrom = climber.pelvis.y
      fall(s, 'letgo')
    }
    coachEvents(s, s.events)
    for (const e of s.events) {
      if (e.kind === 'top') beginTopout()
      climber.onEvent?.(e)
    }
    s.events.length = 0
  } else if (climber.phase === 'lower') {
    if (climber.pelvis.y <= 0.6 * climber.scale + 0.05) {
      climber.onEvent?.({ kind: 'lowered' })
      endClimb('foot')
      return
    }
  } else if (climber.phase === 'topout' && climber.phaseT >= TOPOUT_TIME) {
    climber.on = false
    climber.body.onWall = 0
    const m = motor()
    if (m) { m.collider.setEnabled(true); m.teleport(climber.stand) }
    climber.state = null
    climber.onEvent?.({ kind: 'stood' })
    return
  }
  placeBody(dt)
  followBody()
}

function beginTopout() {
  const r = climber.route!
  climber.phase = 'topout'
  climber.phaseT = 0
  climber.topoutFrom = { ...climber.pelvis }
  const n = routeNormal(r)
  // The rock's lip can stand out in front of the terrain's own edge: walk back until the ground is up at the top.
  const rim = routePoint(r, climber.pelvis.u, r.height)
  let back = 0.5
  while (back < 12 && sampleHeight(hm!, rim.x - n.x * back, rim.z - n.z * back) < rim.y - 0.6) back += 0.25
  back += 1.2
  // And on until the ground is flat enough to stand on: the 2 m ground rolls down into the lip, and a
  // climber set down on that slope slides straight back off the top.
  back = Math.max(back, 3.5)
  while (back < 16 && slopeDegrees(hm!, rim.x - n.x * back, rim.z - n.z * back, 1.5) > 22) back += 0.25
  const x = rim.x - n.x * back, z = rim.z - n.z * back
  climber.stand.set(x, sampleHeight(hm!, x, z) + 0.05, z)
  climber.standBack = back
}

/** Moves the hands, feet and pelvis (route coordinates), then works out the world positions. */
function placeBody(dt: number) {
  const s = climber.state!
  const r = climber.route!
  const k = climber.scale
  const P = climber.pelvis
  const H = r.holds
  const smoothTo = (cur: number, want: number, rate: number) => cur + (want - cur) * (dt > 0 ? 1 - Math.exp(-dt * rate) : 1)
  let arcL = 0, arcR = 0
  if (climber.phase === 'climb' || climber.phase === 'topout') {
    // A hand that got a new hold flies to it, out from the rock on the way.
    for (const h of ['l', 'r'] as Hand[]) {
      const i = s[h]
      if (i !== climber.shown[h]) {
        const jump = s.falling > 0 || climber.shown[h] < 0
        const dur = s.falling > 0 ? 0.25 : s.lastMove.hand === h ? 0.5 : 0.3
        startLimb(climber.hands[h], H[i].u + (h === 'l' ? -0.06 : 0.06), H[i].y, dur, jump ? 0 : 0.18)
        climber.shown[h] = i
      }
    }
  }
  arcL = stepLimb(climber.hands.l, dt)
  arcR = stepLimb(climber.hands.r, dt)
  const hl = climber.hands.l, hr = climber.hands.r
  let pu = (hl.u + hr.u) / 2
  // Hips under the hands, but never so low that the higher hand is out of the arm's reach.
  let py = Math.max(Math.min((hl.y + hr.y) / 2 - 0.95 * k, Math.min(hl.y, hr.y) - 0.5 * k), Math.max(hl.y, hr.y) - 1.0 * k)
  let poff = 0.34 * k
  if (s.dyno) {
    // Loading the jump: sink and lean back, deeper as the gauge fills.
    const p = Math.min(1, s.dyno.p)
    py -= 0.28 * k * Math.sin(p * Math.PI * 0.5)
    poff += 0.12 * p
  }
  if (s.falling > 0 && climber.phase === 'climb') {
    // On the rope: swing out from the wall and back while being lowered to the ledge.
    poff += 0.7 * Math.sin((s.falling / 1.1) * Math.PI)
  }
  if (climber.phase === 'lower') {
    py = Math.max(0.6 * k, climber.lowerFrom - LOWER_SPEED * climber.phaseT)
    pu = P.u
    poff = 0.6 * k
  }
  let onWall = 1
  if (climber.phase === 'topout') {
    // Mantle: up level with the edge, then over it and stand up behind.
    const t = climber.phaseT / TOPOUT_TIME
    const up = Math.min(1, t / 0.5), over = THREE.MathUtils.clamp((t - 0.45) / 0.55, 0, 1)
    py = THREE.MathUtils.lerp(climber.topoutFrom.y, r.height + 0.25, ease(up))
    poff = THREE.MathUtils.lerp(climber.topoutFrom.off, -climber.standBack + 0.3, ease(over))
    py += 0.75 * k * ease(over)
    onWall = 1 - ease(THREE.MathUtils.clamp((t - 0.7) / 0.3, 0, 1))
    pu = P.u
  }
  const rate = climber.phase === 'topout' || climber.phase === 'lower' ? 40 : s.dyno ? 10 : 7
  P.u = smoothTo(P.u, pu, rate)
  P.y = smoothTo(P.y, py, rate)
  P.off = smoothTo(P.off, poff, climber.phase === 'topout' ? 40 : 6)
  // Feet: step one at a time when the body has moved away from them, onto the nearest foothold.
  const fy = Math.max(0.08, P.y - 0.78 * k)
  for (const h of ['l', 'r'] as Hand[]) {
    const f = climber.feet[h]
    const wu = P.u + (h === 'l' ? -0.22 : 0.22) * k
    const other = climber.feet[h === 'l' ? 'r' : 'l']
    const far = Math.hypot(f.tu - wu, f.ty - fy) > 0.42 * k
    if (far && f.t >= 1 && other.t >= 1) {
      const want = { u: wu, y: fy + (fy > 0.1 ? 0.12 : 0) }
      let best: { u: number; y: number } | null = null, bd = 0.4 * k
      for (const fh of r.feet) {
        // Not the one the other foot is on, and not above the hips.
        if (Math.abs(fh.u - other.tu) < 0.12 && Math.abs(fh.y - other.ty) < 0.12) continue
        if ((h === 'l' ? fh.u > P.u + 0.1 : fh.u < P.u - 0.1) || fh.y > P.y - 0.45 * k) continue
        const d = Math.hypot(fh.u - want.u, (fh.y - want.y) * 1.3)
        if (d < bd) { bd = d; best = fh }
      }
      startLimb(f, best ? best.u : want.u, best ? best.y : want.y, 0.28, 0.12)
    }
  }
  const arcFL = stepLimb(climber.feet.l, dt), arcFR = stepLimb(climber.feet.r, dt)

  // World positions.
  const b = climber.body
  routeNormal(r, b.out)
  b.facing = Math.atan2(-b.out.x, -b.out.z)
  b.onWall = onWall
  routePoint(r, P.u, P.y, P.off, b.pelvis)
  const lowering = climber.phase === 'lower' || (s.falling > 0 && climber.phase === 'climb')
  if (lowering) {
    // Both hands on the rope above the harness.
    routePoint(r, P.u - 0.05, P.y + 0.55 * k, P.off + 0.12, b.handL)
    routePoint(r, P.u + 0.05, P.y + 0.75 * k, P.off + 0.12, b.handR)
  } else if (climber.phase === 'topout') {
    routePoint(r, hl.u, Math.min(hl.y, r.height), 0.05, b.handL)
    routePoint(r, hr.u, Math.min(hr.y, r.height), 0.05, b.handR)
    if (climber.phaseT / TOPOUT_TIME > 0.5) { b.handL.copy(b.pelvis).addScaledVector(b.out, 0.1).y -= 0.4; b.handR.copy(b.handL) }
  } else {
    routePoint(r, hl.u, hl.y, 0.05 + arcL, b.handL)
    routePoint(r, hr.u, hr.y, 0.05 + arcR, b.handR)
  }
  // How each hand holds on: round the rope when lowering, open on the way to a hold, else the hold's shape.
  const gripOf = (h: Hand, limb: Limb): GripKind => {
    if (lowering) return 'rope'
    if (climber.phase === 'topout') return climber.phaseT / TOPOUT_TIME > 0.5 ? 'open' : 'ledge'
    if (limb.t < 0.85) return 'open'
    const i = s[h]
    return i >= 0 ? H[i].type : 'open'
  }
  b.gripL = gripOf('l', hl)
  b.gripR = gripOf('r', hr)
  const fl = climber.feet.l, fr = climber.feet.r
  b.footOnL = climber.phase === 'climb' && !lowering && fl.t >= 1
  b.footOnR = climber.phase === 'climb' && !lowering && fr.t >= 1
  if (climber.phase === 'lower' && P.y < 1.2 * k) {
    // Walking down the last bit.
    routePoint(r, fl.u, Math.max(0, P.y - 0.85 * k), 0.15, b.footL)
    routePoint(r, fr.u, Math.max(0, P.y - 0.85 * k), 0.15, b.footR)
  } else {
    routePoint(r, fl.u, fl.y, 0.06 + arcFL, b.footL)
    routePoint(r, fr.u, fr.y, 0.06 + arcFR, b.footR)
  }
  if (climber.phase === 'topout' && climber.phaseT / TOPOUT_TIME > 0.55) {
    // Feet come up onto the top behind the body.
    b.footL.copy(b.pelvis).addScaledVector(b.out, 0.15).y -= 0.85 * k
    b.footR.copy(b.footL)
  }
  b.harness.copy(b.pelvis).addScaledVector(b.out, 0.12).y += 0.08
}

/** The motor (camera target, HUD, map) follows the climber's feet. */
function followBody() {
  const m = motor()
  if (!m) return
  const b = climber.body
  m.pos.set(b.pelvis.x, b.pelvis.y - 0.95 * climber.scale, b.pelvis.z)
  m.vel.set(0, 0, 0)
  m.grounded = false
}

export function climberSnapshot() {
  const s = climber.state
  return {
    on: climber.on,
    phase: climber.phase,
    route: climber.route?.id ?? null,
    level: s?.level ?? null,
    grip: s ? Math.round(s.grip) : null,
    chalk: s?.chalk ?? null,
    falls: s?.falls ?? 0,
    fossils: s ? s.fossils.size : 0,
    nest: s?.nest ?? false,
    height: s && climber.route ? +Math.max(climber.route.holds[s.l].y, climber.route.holds[s.r].y).toFixed(1) : null,
    hands: s ? [s.l, s.r] : null,
    dyno: s?.dyno ? +s.dyno.p.toFixed(2) : null,
    /** World positions of the hands and feet, and how each hand holds on. */
    limbs: climber.on ? { handL: climber.body.handL.toArray().map((v) => +v.toFixed(2)), handR: climber.body.handR.toArray().map((v) => +v.toFixed(2)), footL: climber.body.footL.toArray().map((v) => +v.toFixed(2)), footR: climber.body.footR.toArray().map((v) => +v.toFixed(2)), out: climber.body.out.toArray().map((v) => +v.toFixed(3)), grip: [climber.body.gripL, climber.body.gripR] } : null,
    aim: { ...climber.aim },
  }
}

