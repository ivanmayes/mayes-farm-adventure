/**
 * The climbing bluff is only raised while you climb (Ivan, 2026-12-07: "exaggerate the height after the
 * game is started and then revert back"). A climb's start raises it behind a short screen fade; once no
 * climb is running and you're well away from the face, it fades back down to the real ground. Anyone
 * standing on the ground that moves goes up or down with it.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { nearestEdge, raiseAt, setStretched, useStretch } from '../../world/bluffStretch'
import { useFade } from '../../ui/hud/travel'
import { player } from '../../player/motor'
import { activeRun } from '../activities'
import { climber } from './climber'

// Tests and headless tools (no page) switch at once, so the next step sees the new ground.
const TEST = typeof document === 'undefined' || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('test'))
/** Lower it again once you're this far from the face (and not in a climb). */
export const LOWER_AWAY = 70

let hm: Heightmap | null = null
let pending = false
const tmp = new THREE.Vector3()

export function initRaise(h: Heightmap) { hm = h }

export const isClimbRun = (id: string | undefined) => !!id && (id.startsWith('climb-') || id === 'bluff-run')

function apply(on: boolean) {
  if (!hm) return
  const m = player.motor
  const dy = m && !climber.on ? raiseAt(m.pos.x, m.pos.z) : 0
  if (!setStretched(hm, on)) return
  if (m && dy > 0) m.teleport(tmp.set(m.pos.x, m.pos.y + (on ? dy : -dy), m.pos.z))
}

/** Raise (on) or lower the bluff, behind a short fade (instant in tests or with fade false). */
export function raiseBluff(on: boolean, fade = true) {
  if (pending || useStretch.getState().on === on) return
  if (TEST || !fade) { apply(on); return }
  pending = true
  useFade.setState({ on: true })
  setTimeout(() => {
    apply(on)
    setTimeout(() => { useFade.setState({ on: false }); pending = false }, 180)
  }, 320)
}

/** Once a frame: lower the bluff when the climbing is over and you've gone. */
export function tickRaise() {
  if (!useStretch.getState().on || pending || climber.on) return
  if (isClimbRun(activeRun()?.spec.id)) return
  const m = player.motor
  if (!m) return
  if (nearestEdge(m.pos.x, m.pos.z).dist > LOWER_AWAY) raiseBluff(false)
}
