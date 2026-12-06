/**
 * Race feel, once a frame while a race runs (RaceView): dust off the wheels (and feet),
 * a thump, a puff and a camera knock when you land a jump, and a wider view with speed.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { activeRun } from '../activities'
import { camFx, garage } from '../../vehicles/garage'
import { player } from '../../player/motor'
import { sfx } from '../../audio/sfx'
import { fx } from '../fx'
import { raceState } from './race'

/** Seconds in the air before touching down counts as a landing (thump and knock). */
export const LAND_AIR = 0.35
const DUST = { dirt: '#b59a76', gravel: '#bdb3a3', grass: '#a39a72', mud: '#6f5a40', water: '#e8f2f4' } as const

const feel = { dust: 0, air: 0, footAir: 0, footDust: 0, landings: 0 }
/** Landings so far (tests read this). */
export const raceFeel = { get landings() { return feel.landings } }
const tmp = new THREE.Vector3()

export function tickRaceFeel(dt: number, hm: Heightmap) {
  const run = activeRun()
  const racing = !!run && !!raceState.course && run.phase === 'running'
  camFx.fov = 0
  if (!racing) {
    feel.air = feel.footAir = 0
    return
  }
  const v = raceState.sim
  if (v) {
    if (garage.driving !== v) return
    const sp = Math.abs(v.speed)
    camFx.fov = THREE.MathUtils.clamp((sp - 6) * 0.45, 0, 9)
    if (v.wheelsInContact === 0) {
      feel.air += dt
      return
    }
    const rear = v.spec.wheels.filter((w) => !w.steer)
    if (feel.air > LAND_AIR) {
      // Touchdown: the harder the longer you flew.
      const k = Math.min(1, feel.air / 1.3)
      camFx.jolt = 0.2 + 0.5 * k
      sfx.land(k)
      for (const w of v.spec.wheels) {
        v.toWorld([w.x, 0, w.z], tmp)
        fx.puff(tmp.x, sampleHeight(hm, tmp.x, tmp.z) + 0.3, tmp.z, 0.8 + 0.9 * k, DUST.dirt, 1.2)
      }
      feel.landings++
    }
    feel.air = 0
    // Dust: more and bigger the faster you go; a bit of green-brown off grass, a spray in water.
    if (sp < 3.5) return
    feel.dust += dt * Math.min(14, sp * 0.9)
    while (feel.dust >= 1) {
      feel.dust -= 1
      const w = rear[Math.floor(Math.random() * rear.length)] ?? v.spec.wheels[0]
      v.toWorld([w.x, 0, w.z - Math.sign(v.speed || 1) * 0.3], tmp)
      const g = sampleHeight(hm, tmp.x, tmp.z)
      const s = v.surface
      // The rally track and the tracks are dirt laid over grass: dust them like dirt.
      const onTrack = s !== 'grass' || !!raceState.course?.features
      const size = (onTrack ? 0.45 : 0.3) + Math.min(0.6, sp * 0.03)
      if (s === 'water') fx.splash(tmp.x, Math.max(g, v.pos.y - 0.5), tmp.z, 0.3 + sp * 0.02)
      else fx.puff(tmp.x + (Math.random() - 0.5) * 0.3, g + 0.3, tmp.z + (Math.random() - 0.5) * 0.3, size, onTrack ? DUST.dirt : DUST[s], onTrack ? 1.1 : 0.7)
    }
    return
  }
  // On foot: a kick of dust every few strides, and a scuff when you land a jump.
  const m = player.motor
  if (!m) return
  if (!m.grounded) {
    feel.footAir += dt
    return
  }
  if (feel.footAir > 0.45) {
    fx.puff(m.pos.x, sampleHeight(hm, m.pos.x, m.pos.z) + 0.15, m.pos.z, 0.7, DUST.dirt, 0.8)
    sfx.land(0.2)
    feel.landings++
  }
  feel.footAir = 0
  const sp = Math.hypot(m.vel.x, m.vel.z)
  if (sp < 4) return
  feel.footDust += dt * 3
  if (feel.footDust >= 1) {
    feel.footDust = 0
    fx.puff(m.pos.x, sampleHeight(hm, m.pos.x, m.pos.z) + 0.1, m.pos.z, 0.35, DUST.grass, 0.5)
  }
}
