import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { GROUP_WORLD, groups } from '../../physics/colliders'
import type { HayBale } from './baleDash'
import { BALE_HALF, BALE_R } from './spots'

type Rapier = typeof RAPIER
const Y = new THREE.Vector3(0, 1, 0)
const LIE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)

/**
 * Fixed cylinder colliders for the bales on the ground (not the one on the spear, not the ones
 * left out of this run, not one just let go until the tractor is clear of it), on `body`. Returns them so the caller can remove them when bales move.
 * Shared by HayingView and tools/check-haying.ts.
 */
export function baleColliders(R: Rapier, world: RAPIER.World, body: RAPIER.RigidBody, hm: Heightmap, bales: HayBale[]): RAPIER.Collider[] {
  const g = groups(GROUP_WORLD, 0xffff & ~GROUP_WORLD)
  const q = new THREE.Quaternion()
  const out: RAPIER.Collider[] = []
  for (const b of bales) {
    if (b.carried || b.out || b.ghost) continue
    // A cylinder stands along y: lie it along x, then turn it to the bale's rot.
    q.setFromAxisAngle(Y, b.rot).multiply(LIE)
    const y = sampleHeight(hm, b.x, b.z) + BALE_R - 0.04
    out.push(world.createCollider(
      R.ColliderDesc.cylinder(BALE_HALF, BALE_R).setTranslation(b.x, y, b.z).setRotation(q).setCollisionGroups(g).setFriction(0.8),
      body,
    ))
  }
  return out
}
