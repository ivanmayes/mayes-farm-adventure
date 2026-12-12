import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { sampleHeight, slopeDegrees, type Heightmap } from '../../terrain/heightmap'
import { waterLevelAt } from '../../world/water'
import { world } from '../../world/store'
import { player } from '../../player/motor'
import { garage } from '../../vehicles/garage'
import { registerGameState } from '../../debug/testHooks'
import { AREAS, GOALS, PLACES, placeById, stepTarget } from '../../world/places'
import { hud, useHud } from './hudStore'

/**
 * Where the player is and which way the camera faces, for the minimap and
 * compass. Written every frame by NavProbe (no React state); the HUD's own
 * animation loop reads it.
 */
export const nav = {
  x: -137,
  z: -534,
  /** Camera bearing, degrees clockwise from north. */
  bearing: 0,
  /** Metres per second over the ground, for the minimap zoom. */
  speed: 0,
  driving: false,
  flying: false,
  ready: false,
}

/** Distance in metres from the player to (x, z). */
export const distTo = (x: number, z: number) => Math.hypot(x - nav.x, z - nav.z)

/** Where the tracked thing is, or null. */
export function trackedTarget(): [number, number] | null {
  const t = hud().tracked
  if (!t) return null
  if (t.kind === 'pin') return t.at
  if (t.kind === 'place') return placeById(t.id)?.at ?? null
  const step = GOALS[0].steps[hud().goalStep]
  return step ? stepTarget(step) : null
}

/**
 * A dry spot near (x, z) that isn't a cliff: fast travel lands here.
 * Searches outward in rings until it finds ground under 22° with no water.
 */
export function safeSpot(hm: Heightmap, x: number, z: number): [number, number] {
  const ok = (px: number, pz: number) => slopeDegrees(hm, px, pz) < 22 && waterLevelAt(px, pz) < sampleHeight(hm, px, pz) - 0.05
  if (ok(x, z)) return [x, z]
  for (let r = 3; r <= 60; r += 3) {
    const n = Math.max(8, Math.round(r))
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r
      if (ok(px, pz)) return [px, pz]
    }
  }
  return [x, z]
}

const dir = new THREE.Vector3()

export function NavProbe() {
  const camera = useThree((s) => s.camera)
  const acc = useRef(0)
  const lastArea = useRef('')

  useEffect(() => registerGameState('hud', () => {
    const h = hud()
    const t = trackedTarget()
    return {
      mapOpen: h.mapOpen,
      dev: h.dev,
      bearing: Math.round(nav.bearing),
      found: h.found,
      goalStep: h.goalStep,
      tracked: h.tracked,
      trackedDistance: t ? Math.round(distTo(t[0], t[1])) : null,
      area: h.area,
    }
  }), [])

  useFrame((_, dt) => {
    const w = world()
    const m = player.motor
    const car = garage.driving ?? garage.riding
    if (w.mode === 'walk' && m) {
      const p = car ? car.pos : m.pos
      nav.x = p.x
      nav.z = p.z
      nav.speed = car ? Math.abs(car.speed) : Math.hypot(m.actualVel.x, m.actualVel.z)
      nav.flying = m.flying
    } else {
      nav.x = camera.position.x
      nav.z = camera.position.z
      nav.flying = true
    }
    nav.driving = !!car
    camera.getWorldDirection(dir)
    nav.bearing = ((Math.atan2(dir.x, -dir.z) * 180) / Math.PI + 360) % 360
    nav.ready = true

    // Discovery, goals and areas a few times a second.
    acc.current += dt
    if (acc.current < 0.25 || w.mode !== 'walk') return
    acc.current = 0
    const h = hud()
    for (const p of PLACES) {
      if (h.found.includes(p.id) || distTo(p.at[0], p.at[1]) > p.discoverRadius) continue
      h.find(p.id)
      h.toast({ tone: 'found', title: p.name, detail: p.game?.status === 'soon' ? 'Mini game spot found · coming soon' : 'Found · you can fast travel here' })
    }
    const goal = GOALS[0]
    const step = goal.steps[h.goalStep]
    const target = step && stepTarget(step)
    if (step && target && distTo(target[0], target[1]) < step.radius) {
      h.advanceGoal()
      const next = goal.steps[h.goalStep + 1]
      h.toast({ tone: 'goal', title: next ? step.text : goal.title, detail: next ? `Next: ${next.text}` : 'All done. Nice exploring!' })
    }
    const area = AREAS.find((a) => distTo(a.at[0], a.at[1]) < a.r)?.name ?? ''
    if (area !== lastArea.current) {
      lastArea.current = area
      if (area) useHud.getState().setArea(area)
    }
  })
  return null
}
