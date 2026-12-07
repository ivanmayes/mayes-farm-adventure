/**
 * Static collision for the whole farm, built straight from the same data the
 * scene draws from: the heightmap, buildings, tree trunks, bluff rocks and
 * hay bales. Kept free of React so it can also run in Node for tests.
 */
import * as THREE from 'three'
import { entrancePosts } from '../scene/Entrance'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout, type BuildingKind } from '../world/layout'
import { buildingScale, groundRadius, groundUnder, padSize } from '../scene/Buildings'
import lodge from '../world/lodgeColliders.json'
import sheds from '../world/shedsColliders.json'
import { treeSpots } from '../scene/Trees'
import { placeTrees } from '../scene/Forest'
import { bluffRocks } from '../scene/Bluffs'
import { baleTransforms } from '../scene/Fields'
import { propPlacements } from '../scene/Props'
import { COOP, COOP_BOXES, coopBaseY } from '../world/chickens/coop'
import { hayBarnBoxes, workshopBoxes } from '../world/bigBuildings'
import { TRAMPOLINES, matTop } from '../world/trampolines'
import { rangeSpots, BOARD_BALE_BACK } from '../games/range/spots'
import { CRITTER, LAYOUT } from '../games/range/rules'
import { eggColliderBoxes } from '../games/eggs/shelf'
import { creekFeatures } from '../world/creekFeatures'
import { powerPoles, POLE, GRAVEL_PILE, gravelPileBase, CLUTTER, HAY_RING, STOCK_TANK, STOCK_TRAILER, WRAPPED_BALE } from '../world/farmDetails'

type Rapier = typeof RAPIER

/** Collision groups: membership in the high 16 bits, filter in the low 16. */
export const GROUP_WORLD = 0x0001
export const GROUP_PLAYER = 0x0002
export const GROUP_VEHICLE = 0x0004
/** The drone (src/games/drone/sim.ts): hits the world and vehicles, flies through the player. */
export const GROUP_DRONE = 0x0008
export const groups = (member: number, filter: number) => (member << 16) | filter

/** Simple boxes per building kind, in the building's local frame (before its scale): [cx, cy, cz, hx, hy, hz]. */
const BUILDING_BOXES: Record<Exclude<BuildingKind, 'silo' | 'grainBin' | 'hayBarn' | 'workshop' | 'farmhouse' | 'shed' | 'poleShed'>, [number, number, number, number, number, number][]> = {
  barn: [
    [0, 3, 0, 7, 3, 13], // walls
    [0, 8.5, 0, 5.2, 2.5, 13.3], // gambrel roof, upper part
  ],
  coop: [[0, 1.1, 0, 1.5, 1.1, 2]],
}

export interface StaticWorld {
  body: RAPIER.RigidBody
  counts: Record<string, number>
  /**
   * With `stream`: keeps tree and rock colliders only within ~STREAM.radius of these points
   * (the player, the vehicle being driven). Cheap to call every frame. Without `stream`
   * every collider is built up front and this does nothing.
   */
  streamAround(points: { x: number; z: number }[]): void
  /** Tree and rock colliders in the physics world right now. */
  streamed(): number
  /** Rebuild the ground collider from the heightmap (after a change to hm.heights, e.g. the climbing bluff's raise). */
  refreshTerrain(): void
}

/**
 * Collider streaming for the ~85k tree trunks and rocks. Rapier's broad phase costs about
 * 0.1 ms a step per thousand static colliders here, whether anything is near them or not:
 * all of them made each physics step ~9 ms, most of a frame (tools/perf.mjs, 2026-12-06).
 * Only the ones near something that moves matter.
 */
export const STREAM = { cell: 64, radius: 160, cellsPerFrame: 2 }

/**
 * What you'd hear stepping on a collider, by its handle: building floors, porches and decks
 * are wood, creek stepping stones are stone, bales are hay. The terrain and anything not
 * listed fall back to the ground's own surface (src/audio/steps.ts).
 */
export const colliderSurface = new Map<number, 'wood' | 'stone' | 'hay'>()
const SURFACE_OF: Record<string, 'wood' | 'stone' | 'hay'> = { building: 'wood', eggs: 'wood', stone: 'stone', bale: 'hay', range: 'hay' }

export function buildStaticColliders(R: Rapier, world: RAPIER.World, hm: Heightmap, opts: { stream?: boolean } = {}): StaticWorld {
  const body = world.createRigidBody(R.RigidBodyDesc.fixed())
  const counts: Record<string, number> = {}
  // Static pieces never collide with each other. Leaving world-vs-world out of the filter keeps
  // Rapier from tracking ~87k static pairs (every tree trunk sits inside the terrain's bounds):
  // that cost ~9 ms a physics step, most of the frame (tools/perf.mjs, 2026-12-06).
  const g = groups(GROUP_WORLD, 0xffff & ~GROUP_WORLD)
  const add = (kind: string, desc: RAPIER.ColliderDesc) => {
    const col = world.createCollider(desc.setCollisionGroups(g).setFriction(0.8), body)
    if (SURFACE_OF[kind]) colliderSurface.set(col.handle, SURFACE_OF[kind])
    counts[kind] = (counts[kind] ?? 0) + 1
  }
  // Trees and rocks: straight in, or into grid cells that streamAround fills and empties.
  const cells = new Map<string, { descs: RAPIER.ColliderDesc[]; live: RAPIER.Collider[] | null; cx: number; cz: number }>()
  const addStreamed = (kind: string, desc: RAPIER.ColliderDesc) => {
    if (!opts.stream) return add(kind, desc)
    const { x, z } = desc.translation
    const cx = Math.floor(x / STREAM.cell), cz = Math.floor(z / STREAM.cell)
    const key = `${cx},${cz}`
    let c = cells.get(key)
    if (!c) cells.set(key, (c = { descs: [], live: null, cx, cz }))
    c.descs.push(desc.setCollisionGroups(g).setFriction(0.8))
    counts[kind] = (counts[kind] ?? 0) + 1
  }

  // Terrain. Rapier wants heights column-major with rows along z:
  // index = xIndex * depth + zIndex. Ours is row-major (z rows), so transpose.
  const { width, depth, sizeX, sizeZ } = hm.meta
  const terrainDesc = () => {
    const h = new Float32Array(width * depth)
    for (let r = 0; r < depth; r++) for (let c = 0; c < width; c++) h[c * depth + r] = hm.heights[r * width + c]
    return R.ColliderDesc.heightfield(depth - 1, width - 1, h, { x: sizeX, y: 1, z: sizeZ }).setCollisionGroups(g).setFriction(0.8)
  }
  let terrain = world.createCollider(terrainDesc(), body)
  counts.terrain = 1
  const refreshTerrain = () => {
    world.removeCollider(terrain, false)
    terrain = world.createCollider(terrainDesc(), body)
  }

  // Buildings.
  const q = new THREE.Quaternion()
  const v = new THREE.Vector3()
  for (const b of layout.buildings) {
    const [sx, s, sz] = buildingScale(b)
    const y = groundUnder(hm, b, groundRadius(b))
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rotation)
    const real = b.kind === 'hayBarn' || b.kind === 'workshop' || b.kind === 'farmhouse' || b.kind === 'shed' || b.kind === 'poleShed'
    // Foundation skirt: top sits 0.1 m above the building's floor level (just under it for the real-size ones).
    const [pw, pl] = padSize(b)
    add('building', R.ColliderDesc.cuboid(pw / 2, 1.1 * (real ? 1 : s), pl / 2)
      .setTranslation(b.position[0], y - (real ? 1.12 : 1 * s), b.position[1]).setRotation(q))
    if (b.kind === 'farmhouse' || b.kind === 'shed' || b.kind === 'poleShed') {
      // The lodge and sheds: boxes written by their Blender scripts, some tilted (roof slopes).
      const e = new THREE.Euler(), bq = new THREE.Quaternion()
      const list = b.kind === 'farmhouse' ? lodge.boxes : b.kind === 'shed' ? sheds.machine_shed : sheds.pole_shed
      for (const box of list as number[][]) {
        const [cx, cy, cz, hx, hy, hz, rx = 0, ry = 0, rz = 0] = box
        v.set(cx, cy, cz).applyQuaternion(q)
        bq.setFromEuler(e.set(rx, ry, rz)).premultiply(q)
        add('building', R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(b.position[0] + v.x, y + v.y, b.position[1] + v.z).setRotation(bq))
      }
      continue
    }
    if (b.kind === 'silo' || b.kind === 'grainBin') {
      const [r, hh] = b.kind === 'silo' ? [3, 9] : [5.6, 4]
      add('building', R.ColliderDesc.cylinder(hh * s, r * s).setTranslation(b.position[0], y + hh * s, b.position[1]))
      continue
    }
    const boxes = b.kind === 'hayBarn' ? hayBarnBoxes() : b.kind === 'workshop' ? workshopBoxes() : BUILDING_BOXES[b.kind]
    for (const [cx, cy, cz, hx, hy, hz] of boxes) {
      v.set(cx * sx, cy * s, cz * sz).applyQuaternion(q)
      add('building', R.ColliderDesc.cuboid(hx * sx, hy * s, hz * sz)
        .setTranslation(b.position[0] + v.x, y + v.y, b.position[1] + v.z).setRotation(q))
    }
  }

  // The chicken coop by the house (world/chickens/coop.ts): hen house, roof and nest row.
  {
    const y = coopBaseY(hm)
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), COOP.rotation)
    for (const [cx, cy, cz, hx, hy, hz] of COOP_BOXES) {
      v.set(cx, cy, cz).applyQuaternion(q)
      add('building', R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(COOP.position[0] + v.x, y + v.y, COOP.position[1] + v.z).setRotation(q))
    }
  }

  // Tree trunks, sized to the Quaternius models Forest.tsx picks for each spot. The crowns
  // are left open: they're above head height, and solid crowns would keep yanking the camera.
  for (const t of placeTrees(treeSpots(hm))) {
    const s = t.spot.scale
    const bare = !t.spot.conifer && t.spread === 1
    const [r, height] = t.spot.conifer ? [0.2, 11] : bare ? [0.9, 10] : [0.8, 12]
    const hh = height * s * 0.3 // trunk column up to ~60% of the tree's height
    addStreamed('tree', R.ColliderDesc.cylinder(hh, r * s).setTranslation(t.spot.x, t.spot.y + hh, t.spot.z))
  }

  // Bluff outcrops and talus boulders: boxes that roughly fill each rock.
  const pos = new THREE.Vector3(), scl = new THREE.Vector3(), rq = new THREE.Quaternion()
  for (const m of bluffRocks(hm).matrices) {
    m.decompose(pos, rq, scl)
    addStreamed('rock', R.ColliderDesc.cuboid(scl.x * 0.7, scl.y * 0.7, scl.z * 0.7)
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
  // The critters' stumps.
  for (const c of rs.critters) add('range', R.ColliderDesc.cylinder(CRITTER.stump / 2, 0.22).setTranslation(c.x, c.ground + CRITTER.stump / 2, c.z))
  // Egg Raid: the board leaning on the coop's nest boxes, so the snake can climb up to the eggs.
  for (const b of eggColliderBoxes(hm)) add('eggs', R.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation(b.q))
  // Stepping stones across the creek: flat-topped discs you can hop along without a swim.
  for (const st of creekFeatures(hm).stones) {
    add('stone', R.ColliderDesc.cylinder(0.25, st.r * 0.95).setTranslation(st.x, st.y + 0.05 - 0.25, st.z))
  }
  // The entrance arch's two pipe posts.
  for (const [x, z] of entrancePosts()) add('prop', R.ColliderDesc.cylinder(3, 0.2).setTranslation(x, sampleHeight(hm, x, z) + 3, z))

  // Power poles along the drive and the white gravel pile by the shop.
  for (const p of powerPoles(hm)) {
    add('prop', R.ColliderDesc.cylinder(POLE.height / 2, 0.16).setTranslation(p.x, p.y + POLE.height / 2, p.z))
  }
  {
    const [gx, gz] = GRAVEL_PILE.at
    const gy = gravelPileBase(hm)
    add('prop', R.ColliderDesc.cone(GRAVEL_PILE.height / 2, GRAVEL_PILE.radius).setTranslation(gx, gy + GRAVEL_PILE.height / 2, gz))
  }

  // Farm clutter placed from the aerial: ring feeders, the stock tank, the trailer, wrapped bales.
  for (const c of CLUTTER) {
    const [cx, cz] = c.at
    const cy = sampleHeight(hm, cx, cz)
    rq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(c.heading ?? 0))
    if (c.kind === 'hayRing') add('prop', R.ColliderDesc.cylinder(HAY_RING.height / 2, HAY_RING.radius + 0.05).setTranslation(cx, cy + HAY_RING.height / 2, cz))
    else if (c.kind === 'stockTank') add('prop', R.ColliderDesc.cylinder(STOCK_TANK.height / 2, STOCK_TANK.radius).setTranslation(cx, cy + STOCK_TANK.height / 2, cz))
    else if (c.kind === 'stockTrailer') {
      const { length: L, width: W, height: H } = STOCK_TRAILER
      add('prop', R.ColliderDesc.cuboid(L / 2 + 0.6, (H + 0.1) / 2, W / 2).setTranslation(cx, cy + 0.45 + (H + 0.1) / 2, cz).setRotation(rq))
    } else {
      const n = c.count ?? 3
      add('prop', R.ColliderDesc.cuboid((n * WRAPPED_BALE.length) / 2, WRAPPED_BALE.radius, WRAPPED_BALE.radius).setTranslation(cx, cy + WRAPPED_BALE.radius, cz).setRotation(rq))
    }
  }

  // Trampolines: a solid drum up to the mat, so you jump on and can't walk underneath.
  // The bounce itself is in the character motor (src/player/motor.ts).
  for (const t of TRAMPOLINES) {
    const top = matTop(hm, t)
    const bottom = Math.min(...[0, 1, 2, 3].map((i) => sampleHeight(hm, t.x + Math.cos(i * 1.57) * t.radius, t.z + Math.sin(i * 1.57) * t.radius))) - 0.2
    const hh = (top - bottom) / 2
    add('trampoline', R.ColliderDesc.cylinder(hh, t.radius + 0.25).setTranslation(t.x, bottom + hh, t.z))
  }

  type Cell = typeof cells extends Map<string, infer C> ? C : never
  let lastKey = '', streamed = 0, pending = false
  const streamAround = (points: { x: number; z: number }[]) => {
    if (!opts.stream) return
    const key = points.map((p) => `${Math.floor(p.x / STREAM.cell)},${Math.floor(p.z / STREAM.cell)}`).join(';')
    if (key === lastKey && !pending) return
    lastKey = key
    pending = false
    const dist = (c: Cell) => Math.min(...points.map((p) => Math.hypot((c.cx + 0.5) * STREAM.cell - p.x, (c.cz + 0.5) * STREAM.cell - p.z)))
    // A cell's colliders go in when its centre is within the radius of any point, and come out
    // only past the radius plus a cell, so walking along a cell edge doesn't churn them.
    const fill: { c: Cell; d: number }[] = []
    const drop: Cell[] = []
    for (const c of cells.values()) {
      const d = dist(c)
      if (!c.live && d < STREAM.radius) fill.push({ c, d })
      else if (c.live && d > STREAM.radius + STREAM.cell) drop.push(c)
    }
    // A few cells a frame, nearest first, so walking into a new cell never hitches. A cell
    // right by a point (the first frame, a teleport) is filled at once, with all the rest.
    fill.sort((a, b) => a.d - b.d)
    let budget = fill.length && fill[0].d < STREAM.cell * 1.5 ? Infinity : STREAM.cellsPerFrame
    for (const c of drop) {
      if (budget-- <= 0) { pending = true; break }
      for (const col of c.live!) world.removeCollider(col, false)
      streamed -= c.live!.length
      c.live = null
    }
    for (const { c } of fill) {
      if (budget-- <= 0) { pending = true; break }
      c.live = c.descs.map((d) => world.createCollider(d, body))
      streamed += c.live.length
    }
  }
  return { body, counts, streamAround, refreshTerrain, streamed: () => (opts.stream ? streamed : (counts.tree ?? 0) + (counts.rock ?? 0)) }
}
