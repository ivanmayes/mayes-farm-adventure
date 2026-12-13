/**
 * On the stones: binds a crossing (cross.ts) to the character, like the climber does for the
 * bluff. While crossing, the character's collider is off and the motor just follows the body;
 * Player.tsx feeds input once a frame (tickCrosser), draws the body from `crosser.state.body`
 * with balancePose.ts, and puts the camera over your shoulder.
 */
import * as THREE from 'three'
import { create } from 'zustand'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { player } from '../../player/motor'
import { aimedStone, newCross, placeBody, stepCross, NO_CROSS_INPUT, type CrossEvent, type CrossInput, type CrossMode, type CrossState } from './cross'
import { BELL_T, START_T, at, type Course } from './course'

export const crosser = {
  on: false,
  state: null as CrossState | null,
  /** The last crossing, kept after it ends (the results card reads it). */
  lastState: null as CrossState | null,
  /** This frame's input (the HUD and the scene read the aimed stone from it). */
  input: NO_CROSS_INPUT as CrossInput,
  /** The stone a hop would go to now, or -1. */
  aimed: -1,
  onEvent: null as ((e: CrossEvent) => void) | null,
}

/** The HUD's switch: on while crossing; `course` bumps when a new crossing starts (src/ui/CreekHud.tsx). */
export const useCrossing = create<{ on: boolean; course: number }>(() => ({ on: false, course: 0 }))

let hm: Heightmap | null = null
export function initCrosser(h: Heightmap) { hm = h }
const motor = () => player.motor

/** Onto Launch Rock, waiting for Go. */
export function startCrossing(course: Course, seed = 1, mode: CrossMode = 'cross') {
  const m = motor()
  if (!m) return
  const s = newCross(course, seed, mode)
  s.onEvent = (e) => crosser.onEvent?.(e)
  crosser.state = crosser.lastState = s
  crosser.on = true
  crosser.aimed = -1
  useCrossing.setState((h) => ({ on: true, course: h.course + 1 }))
  m.collider.setEnabled(false)
  m.vel.set(0, 0, 0)
  m.flying = m.crouching = m.swimming = false
  placeBody(s)
  follow()
}

/** Off the stones: onto the bank you got to (the far one after a crossing), collider back on. */
export function endCrossing() {
  if (!crosser.on) return
  const m = motor()
  const s = crosser.state
  crosser.on = false
  crosser.state = null
  crosser.aimed = -1
  useCrossing.setState({ on: false })
  if (!m || !hm) return
  m.collider.setEnabled(true)
  const far = !!s && s.phase === 'done' && s.dir === 1
  const p = at(far ? BELL_T - 0.8 : START_T - 1.5, far ? -1 : 0)
  m.teleport(new THREE.Vector3(p.x, sampleHeight(hm, p.x, p.z) + 0.05, p.z))
}

/** Forget the stones without moving the player (fast travel, respawn). */
export function dropCrosser() {
  if (!crosser.on) return
  crosser.on = false
  crosser.state = null
  useCrossing.setState({ on: false })
  const m = motor()
  if (m) m.collider.setEnabled(true)
}

export function tickCrosser(dt: number, inp: CrossInput) {
  const s = crosser.state
  if (!crosser.on || !s) return
  crosser.input = inp
  stepCross(s, dt, inp)
  crosser.aimed = aimedStone(s, inp)?.i ?? -1
  follow()
}

function follow() {
  const m = motor()
  const s = crosser.state
  if (!m || !s) return
  m.pos.set(s.body.x, s.body.y, s.body.z)
  m.vel.set(0, 0, 0)
  m.grounded = s.phase !== 'hop' && !s.body.swim
}

export function crosserSnapshot() {
  const s = crosser.state
  if (!s) return { on: false }
  const r2 = (v: number) => Math.round(v * 100) / 100
  return {
    on: crosser.on, level: s.level, lane: s.course.lane, mode: s.mode, points: s.points, crawdadsOut: [...s.crawdads.keys()], phase: s.phase, at: s.at, dir: s.dir, checkpoint: s.checkpoint,
    lean: r2(s.bal.th), falls: s.falls, saves: s.saves, hops: s.hops, stuck: s.stuck, crawdads: s.caught,
    aimed: crosser.aimed, stones: s.course.stones.length, last: s.course.last, locked: s.locked,
    body: { x: r2(s.body.x), y: r2(s.body.y), z: r2(s.body.z) },
  }
}
