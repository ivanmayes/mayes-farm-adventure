/**
 * What wildlife is wary of: you (on foot by stance, or in a vehicle) and stones
 * landing near it. Other systems (playable animals later) add theirs with
 * registerThreat(). Wildlife can't be hit by anything: a stone only startles it.
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { world, type PlayerStatus } from '../world/store'
import { player } from '../player/motor'
import { garage } from '../vehicles/garage'
import { liveProjectiles } from '../games/projectiles'
import type { Threat } from './brain'

/** How far the notice radius stretches for each way of moving. */
export const STANCE: Partial<Record<PlayerStatus, number>> = {
  sprinting: 1.6,
  walking: 1,
  jogging: 1,
  idle: 0.8,
  emote: 0.8,
  jumping: 1.2,
  falling: 1.2,
  crouching: 0.45,
  wading: 0.8,
  swimming: 0.8,
  flying: 1,
  driving: 2.2,
}

/** Anything within this many metres of a landing stone is startled. */
const STONE_STARTLE = 8

const extra = new Set<() => Threat | null>()

/** Adds a threat source (called every frame). Returns a function that removes it. */
export function registerThreat(fn: () => Threat | null): () => void {
  extra.add(fn)
  return () => void extra.delete(fn)
}

/** This frame's threats, written into `out`. */
export function collectThreats(hm: Heightmap, out: Threat[]): Threat[] {
  out.length = 0
  const w = world()
  const car = garage.driving
  if (car) out.push({ x: car.pos.x, z: car.pos.z, factor: STANCE.driving! })
  else if (w.mode === 'walk' && player.motor) {
    const p = player.motor.pos
    out.push({ x: p.x, z: p.z, factor: STANCE[w.status] ?? 1 })
  }
  for (const p of liveProjectiles()) {
    if (!p.alive) continue
    if (p.resting || p.pos.y - sampleHeight(hm, p.pos.x, p.pos.z) < 1.5) out.push({ x: p.pos.x, z: p.pos.z, factor: 0, startle: STONE_STARTLE })
  }
  for (const fn of extra) {
    const t = fn()
    if (t) out.push(t)
  }
  return out
}
