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
import type { VehicleSim } from '../../vehicles/sim'
import { sfx } from '../../audio/sfx'
import { fx, juice } from '../fx'
import { MISSION_AIR, missionDone, raceState } from './race'

/** Seconds in the air before touching down counts as a landing (thump and knock). */
export const LAND_AIR = 0.35
/** Seconds in the air that earn a "Big air" callout. */
export const BIG_AIR = 0.7
/** How upright the ride must touch down for a perfect landing (up vector's y), and below which it's a crash-ish one. */
export const LEVEL_UP = 0.96
export const CROOKED_UP = 0.85
/** A perfect landing's push, m/s. */
export const LANDING_BOOST = 1.5
const DUST = { dirt: '#b59a76', gravel: '#bdb3a3', grass: '#a39a72', mud: '#6f5a40', water: '#e8f2f4' } as const

const feel = { dust: 0, air: 0, footAir: 0, footDust: 0, landings: 0, perfect: 0, flipped: false }
/** Landings and perfect landings so far (tests read these). */
export const raceFeel = { get landings() { return feel.landings }, get perfect() { return feel.perfect } }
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
      landingJuice(v, feel.air, hm)
    }
    feel.air = 0
    // Rolled over: a red flash and a knock, once.
    if (v.flippedFor > 0.3 && !feel.flipped) {
      feel.flipped = true
      juice.flash(0.45, '#e35d4f')
      camFx.jolt = 0.8
      sfx.thunk(1)
    } else if (v.flippedFor === 0) feel.flipped = false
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

/**
 * After a jump: the air time called out and chimed (higher the longer), a dust ring and clods
 * that grow with the drop, and how you came down: level is a perfect landing (sparkles and a
 * little push on), crooked sheds a burst of dirt and a harder knock.
 */
function landingJuice(v: VehicleSim, air: number, hm: Heightmap) {
  const g = sampleHeight(hm, v.pos.x, v.pos.z)
  const k = Math.min(1, air / 1.4)
  raceState.bestAir = Math.max(raceState.bestAir, air)
  juice.ring(v.pos.x, g + 0.1, v.pos.z, 1.5 + 2.5 * k, '#e8d9b8')
  juice.clods(v.pos.x, g + 0.3, v.pos.z, Math.round(6 + 12 * k), '#7a5232', 2 + 2 * k)
  if (air >= BIG_AIR) {
    juice.popup(v.pos.x, v.pos.y + 2.2, v.pos.z, `${air.toFixed(1)} s`, 'Big air!', '#ffe27a')
    sfx.gate(Math.min(1, air / 1.6))
  }
  if (air >= MISSION_AIR) missionDone('air')
  if (v.up.y >= LEVEL_UP) {
    feel.perfect++
    juice.sparkles(v.pos.x, v.pos.y + 0.8, v.pos.z, 14, '#ffd23f', 3)
    juice.praise(air >= BIG_AIR ? 'Perfect landing!' : 'Nice landing!', 0.4 + 0.5 * k, '#fff6d8')
    juice.punchFov(2 + 3 * k)
    // A little push on along the way you're facing, for sticking it.
    const m = v.body.mass()
    const f = v.forward
    const dir = Math.sign(v.speed || 1)
    v.body.applyImpulse({ x: f.x * m * LANDING_BOOST * dir, y: 0, z: f.z * m * LANDING_BOOST * dir }, true)
  } else if (v.up.y < CROOKED_UP) {
    juice.clods(v.pos.x, g + 0.4, v.pos.z, 16, '#6f5a40', 3)
    camFx.jolt = Math.max(camFx.jolt, 0.9)
    juice.flash(0.2, '#e35d4f')
  }
}
