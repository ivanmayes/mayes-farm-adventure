/**
 * Static collision for the whole farm, built straight from the same data the
 * scene draws from: the heightmap, buildings, tree trunks, bluff rocks and
 * hay bales. Kept free of React so it can also run in Node for tests.
 */
import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout, type BuildingKind } from '../world/layout'
import { footprint, groundUnder } from '../scene/Buildings'
import { treeSpots } from '../scene/Trees'
import { placeTrees } from '../scene/Forest'
import { bluffRocks } from '../scene/Bluffs'
import { baleTransforms } from '../scene/Fields'
import { propPlacements } from '../scene/Props'
import { TRAMPOLINES, matTop } from '../world/trampolines'
import { rangeSpots, BOARD_BALE_BACK } from '../games/range/spots'
import { LAYOUT } from '../games/range/rules'

type Rapier = typeof RAPIER

/** Collision groups: membership in the high 16 bits, filter in the low 16. */
export const GROUP_WORLD = 0x0001
export const GROUP_PLAYER = 0x0002
export const GROUP_VEHICLE = 0x0004
export const groups = (member: number, filter: number) => (member << 16) | filter

/** Simple boxes per building kind, in the building's local frame (before its scale): [cx, cy, cz, hx, hy, hz]. */
const BUILDING_BOXES: Record<Exclude<BuildingKind, 'silo' | 'grainBin'>, [number, number, number, number, number, number][]> = {
  barn: [
    [0, 3, 0, 7, 3, 13], // walls
    [0, 8.5, 0, 5.2, 2.5, 13.3], // gambrel roof, upper part
  ],
  farmhouse: [
    [0, 3.4, 0, 4.5, 3.2, 6.5],
    [0, 7.8, 0, 3, 1.4, 7], // roof
    [4.5 + 1.6, 0.2, 0, 1.6, 0.2, 5.5], // porch deck, low enough to step onto
  ],
  shed: [
    [0, 2.75, 0, 8, 2.75, 15],
    [0, 6.2, 0, 5, 0.8, 15.5],
  ],
  coop: [[0, 1.1, 0, 1.5, 1.1, 2]],
}

export interface StaticWorld {
  body: RAPIER.RigidBody
  counts: Record<string, number>
}

export function buildStaticColliders(R: Rapier, world: RAPIER.World, hm: Heightmap): StaticWorld {
  const body = world.createRigidBody(R.RigidBodyDesc.fixed())
  const counts: Record<string, number> = {}
  const g = groups(GROUP_WORLD, 0xffff)
  const add = (kind: string, desc: RAPIER.ColliderDesc) => {
    world.createCollider(desc.setCollisionGroups(g).setFriction(0.8), body)
    counts[kind] = (counts[kind] ?? 0) + 1
  }

  // Terrain. Rapier wants heights column-major with rows along z:
  // index = xIndex * depth + zIndex. Ours is row-major (z rows), so transpose.
  const { width, depth, sizeX, sizeZ } = hm.meta
  const h = new Float32Array(width * depth)
  for (let r = 0; r < depth; r++) for (let c = 0; c < width; c++) h[c * depth + r] = hm.heights[r * width + c]
  add('terrain', R.ColliderDesc.heightfield(depth - 1, width - 1, h, { x: sizeX, y: 1, z: sizeZ }))

  // Buildings.
  const q = new THREE.Quaternion()
  const v = new THREE.Vector3()
  for (const b of layout.buildings) {
    const s = b.scale ?? 1
    const y = groundUnder(hm, b, footprint[b.kind])
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rotation)
    // Foundation skirt: top sits 0.1 m above the building's floor level.
    add('building', R.ColliderDesc.cuboid((footprint[b.kind] * 1.3 * s) / 2, 1.1 * s, (footprint[b.kind] * 1.3 * s) / 2)
      .setTranslation(b.position[0], y - 1 * s, b.position[1]).setRotation(q))
    if (b.kind === 'silo' || b.kind === 'grainBin') {
      const [r, hh] = b.kind === 'silo' ? [3, 9] : [5.6, 4]
      add('building', R.ColliderDesc.cylinder(hh * s, r * s).setTranslation(b.position[0], y + hh * s, b.position[1]))
      continue
    }
    for (const [cx, cy, cz, hx, hy, hz] of BUILDING_BOXES[b.kind]) {
      v.set(cx * s, cy * s, cz * s).applyQuaternion(q)
      add('building', R.ColliderDesc.cuboid(hx * s, hy * s, hz * s)
        .setTranslation(b.position[0] + v.x, y + v.y, b.position[1] + v.z).setRotation(q))
    }
  }

  // Tree trunks, sized to the Quaternius models Forest.tsx picks for each spot. The crowns
  // are left open: they're above head height, and solid crowns would keep yanking the camera.
  for (const t of placeTrees(treeSpots(hm))) {
    const s = t.spot.scale
    const bare = !t.spot.conifer && t.spread === 1
    const [r, height] = t.spot.conifer ? [0.2, 11] : bare ? [0.9, 10] : [0.8, 12]
    const hh = height * s * 0.3 // trunk column up to ~60% of the tree's height
    add('tree', R.ColliderDesc.cylinder(hh, r * s).setTranslation(t.spot.x, t.spot.y + hh, t.spot.z))
  }

  // Bluff outcrops and talus boulders: boxes that roughly fill each rock.
  const pos = new THREE.Vector3(), scl = new THREE.Vector3(), rq = new THREE.Quaternion()
  for (const m of bluffRocks(hm).matrices) {
    m.decompose(pos, rq, scl)
    add('rock', R.ColliderDesc.cuboid(scl.x * 0.7, scl.y * 0.7, scl.z * 0.7)
      .setTranslation(pos.x, pos.y, pos.z).setRotation(rq))
  }

  // Round hay bales (lying on their side).
  for (const f of layout.fields) {
    if (!f.bales) continue
    for (const m of baleTransforms(hm, f)) {
      m.decompose(pos, rq, scl)
      add('bale', R.ColliderDesc.cylinder(0.75, 0.8).setTranslation(pos.x, pos.y, pos.z).setRotation(rq))
    }
  }

  // Farm props: stock tanks, the feed bin and the row of wrapped bales (the mailbox post is too thin to matter).
  const ax = new THREE.Euler()
  for (const p of propPlacements(hm)) {
    if (p.kind === 'tank') add('prop', R.ColliderDesc.cylinder(0.325, 1.4).setTranslation(p.x, p.y + 0.325, p.z))
    else if (p.kind === 'feedBin') add('prop', R.ColliderDesc.cylinder(2.6, 1.6).setTranslation(p.x, p.y + 2.6, p.z))
    else if (p.kind === 'baleRow') {
      // Lying along x, turned by the row's rotation: cylinder axis y -> x, then about y.
      rq.setFromEuler(ax.set(0, p.rot, Math.PI / 2, 'YXZ'))
      add('prop', R.ColliderDesc.cylinder(0.625, 0.75).setTranslation(p.x, p.y, p.z).setRotation(rq))
    }
  }

  // The target range: the bale backstop, the bales behind the bullseyes and the can plank stop shots.
  const rs = rangeSpots(hm)
  const { radius: br, length: bl } = LAYOUT.backstop
  rq.setFromEuler(ax.set(0, 0, Math.PI / 2))
  for (const b of rs.backstop) add('range', R.ColliderDesc.cylinder(bl / 2, br).setTranslation(b.x, b.y + br, b.z).setRotation(rq))
  rq.setFromEuler(ax.set(Math.PI / 2, 0, 0))
  for (const b of rs.boards) add('range', R.ColliderDesc.cylinder(bl / 2, br).setTranslation(b.x, b.ground + br, b.z - BOARD_BALE_BACK).setRotation(rq))
  add('range', R.ColliderDesc.cuboid(LAYOUT.plank.halfWidth, 0.025, 0.13).setTranslation(rs.plank.x, rs.plankTop - 0.025, rs.plank.z))

  // Trampolines: a solid drum up to the mat, so you jump on and can't walk underneath.
  // The bounce itself is in the character motor (src/player/motor.ts).
  for (const t of TRAMPOLINES) {
    const top = matTop(hm, t)
    const bottom = Math.min(...[0, 1, 2, 3].map((i) => sampleHeight(hm, t.x + Math.cos(i * 1.57) * t.radius, t.z + Math.sin(i * 1.57) * t.radius))) - 0.2
    const hh = (top - bottom) / 2
    add('trampoline', R.ColliderDesc.cylinder(hh, t.radius + 0.25).setTranslation(t.x, bottom + hh, t.z))
  }

  return { body, counts }
}
