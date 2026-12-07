/**
 * The old board Egg Raid leans against the coop's nest boxes, as a box in the world:
 * the collider the snake climbs to reach the eggs, and the shape the scene draws.
 * No React, so Node checks share it.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { COOP, PLANK, coopToWorld } from './rules'
import { eggSpots } from './spots'

export interface PlankBox { x: number; y: number; z: number; hx: number; hy: number; hz: number; q: THREE.Quaternion; name: 'plank'; angle: number; length: number }

/** The plank: top end at the nest row's lip, foot on the ground PLANK.run further out (+x). */
export function eggPlank(hm: Heightmap): PlankBox {
  const { floorY } = eggSpots(hm)
  const [fx, fz] = coopToWorld(PLANK.topX + PLANK.run, PLANK.z)
  const topY = floorY + PLANK.topY, footY = sampleHeight(hm, fx, fz)
  const rise = topY - footY
  const angle = Math.atan2(rise, PLANK.run)
  const length = Math.hypot(rise, PLANK.run) + 0.06
  const t = PLANK.thick
  // Centre: half way along, dropped by half the board's thickness under the walking face.
  const [cx, cz] = coopToWorld(PLANK.topX + PLANK.run / 2 - (t / 2) * Math.sin(angle), PLANK.z)
  const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), COOP.rot)
  // Local x runs down the board: tip it about local z so +x goes down toward the foot.
  const q = yaw.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -angle))
  return { name: 'plank', x: cx, y: (topY + footY) / 2 - (t / 2) * Math.cos(angle), z: cz, hx: length / 2, hy: t / 2, hz: PLANK.width / 2, q, angle, length }
}

/** The colliders Egg Raid adds (physics/colliders.ts). */
export function eggColliderBoxes(hm: Heightmap): PlankBox[] {
  return [eggPlank(hm)]
}
