/**
 * The bear climbs trees. Walk up to a trunk as the bear and press E (or keep pushing
 * into it): the bear hugs the trunk and the player (src/player/Player.tsx) hands the
 * body to this module instead of the motor until it lets go.
 *
 *   W / S (stick up / down)     climb up / down
 *   A / D (stick left / right)  shuffle round the trunk
 *   Shift                       climb faster
 *   Space                       jump off, backwards away from the trunk
 *   S at the bottom, E, F       let go
 *
 * The trunks are the same columns the physics uses (src/physics/colliders.ts), so the
 * bear's paws sit on the trunk you bumped into. The model is the bear's own walk cycle
 * tipped up to vertical about the hips (AnimalAvatar), so no extra rig is needed.
 *
 * Pure: no React, no Rapier, so Node checks can drive it.
 */
import type { Heightmap } from '../terrain/heightmap'
import { treeSpots, type TreeSpot } from '../scene/Trees'
import { placeTrees } from '../scene/Forest'

export interface Trunk {
  x: number
  z: number
  /** Ground at the foot of the trunk. */
  y: number
  /** Trunk radius, m (as the collider). */
  r: number
  /** How high the bear can go, m above the foot of the trunk. */
  top: number
  spot: TreeSpot
}

export const TREE_CLIMB = {
  /** Climbing speed, m/s; with Shift. */
  up: 1.3,
  upFast: 2.4,
  down: 1.8,
  /** Round the trunk, m/s along the bark. */
  around: 1.1,
  /** Within this gap (m) between the bear's side and the bark, E grabs the trunk. */
  reach: 0.9,
  /** Pushing into a trunk this long (s) grabs it without E. */
  pushTime: 0.45,
  /** Jumping off: speed out from the trunk and up, m/s. */
  jumpOut: 4.5,
  jumpUp: 3.5,
  /** Lowest trunk worth climbing (m): saplings and stumps aren't. */
  minTop: 2.5,
  /** Highest the bear goes, m: higher up the crowns hide it. */
  maxTop: 5.5,
  /** Grid cell for the trunk lookup, m. */
  cell: 8,
}

/** Bear body radius (animals.ts): the root sits this far out from the bark. */
const BEAR_R = 0.5

interface Index { cells: Map<number, Trunk[]> }
const indexCache = new WeakMap<Heightmap, Index>()
const key = (cx: number, cz: number) => cx * 100003 + cz

function trunkIndex(hm: Heightmap): Index {
  let idx = indexCache.get(hm)
  if (idx) return idx
  idx = { cells: new Map() }
  for (const t of placeTrees(treeSpots(hm))) {
    // Same sizes as the collider columns in physics/colliders.ts.
    const s = t.spot.scale
    const bare = !t.spot.conifer && t.spread === 1
    const [r, height] = t.spot.conifer ? [0.2, 11] : bare ? [0.9, 10] : [0.8, 12]
    // Stop under the thick of the leaves (about 70% up the trunk column), where you can still see the bear.
    const column = height * s * 0.6
    const top = Math.min(TREE_CLIMB.maxTop, column * 0.7)
    if (top < TREE_CLIMB.minTop) continue
    const trunk: Trunk = { x: t.spot.x, z: t.spot.z, y: t.spot.y, r: r * s, top, spot: t.spot }
    const k = key(Math.floor(trunk.x / TREE_CLIMB.cell), Math.floor(trunk.z / TREE_CLIMB.cell))
    let list = idx.cells.get(k)
    if (!list) idx.cells.set(k, (list = []))
    list.push(trunk)
  }
  indexCache.set(hm, idx)
  return idx
}

/** The nearest climbable trunk whose bark is within `reach` of a body of radius `bodyR` at (x, z). */
export function trunkNear(hm: Heightmap, x: number, z: number, reach = TREE_CLIMB.reach, bodyR = BEAR_R): Trunk | null {
  const idx = trunkIndex(hm)
  const cx = Math.floor(x / TREE_CLIMB.cell), cz = Math.floor(z / TREE_CLIMB.cell)
  let best: Trunk | null = null, bestGap = reach
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const t of idx.cells.get(key(cx + i, cz + j)) ?? []) {
      if (t.spot.hidden) continue
      const gap = Math.hypot(x - t.x, z - t.z) - t.r - bodyR
      if (gap < bestGap) { bestGap = gap; best = t }
    }
  }
  return best
}

export interface TreeClimbInput {
  /** Stick / WASD: y up the trunk, x round it (right positive). */
  x: number
  y: number
  fast: boolean
  jump: boolean
  letGo: boolean
}

export const treeClimb = {
  on: false,
  trunk: null as Trunk | null,
  /** Where round the trunk the bear is: atan2 of the outward direction (x, z). */
  angle: 0,
  /** Height of the bear's hips above the foot of the trunk, m. */
  h: 0,
  /** Climbing speed this frame, m/s along the bark (for the walk cycle). */
  speed: 0,
  /** At the top of the trunk. */
  atTop: false,
  /** Highest the bear has been on this tree, m. */
  best: 0,
  /** Seconds the bear has been pushing into the trunk in front of it (auto grab). */
  push: 0,
  /** Set when the bear lets go: where to put the body and how fast it leaves. */
  release: null as null | { x: number; y: number; z: number; vx: number; vy: number; vz: number },
  /** Times the bear reached the top (tests, juice). */
  tops: 0,
}

/** Start climbing `t` from where the bear stands. */
export function grabTrunk(t: Trunk, x: number, y: number, z: number) {
  treeClimb.on = true
  treeClimb.trunk = t
  treeClimb.angle = Math.atan2(x - t.x, z - t.z)
  treeClimb.h = Math.max(0.15, y - t.y + 0.15)
  treeClimb.speed = 0
  treeClimb.atTop = false
  treeClimb.best = treeClimb.h
  treeClimb.push = 0
  treeClimb.release = null
}

/**
 * AnimalAvatar tips the bear up about a pivot this far behind the model's origin
 * (0.32 of its 1.9 m length): after tipping, the paws lie in the pivot's plane.
 */
const PIVOT_BACK = 0.32 * 1.9

export interface ClimbPose {
  /** The body (motor, camera): out from the bark, where the bear's chest is. */
  x: number; y: number; z: number
  /** The model's origin, so the tipped-up paws land on the bark. */
  rootX: number; rootZ: number
  facing: number
}

/** Where the bear is on the trunk now. */
export function climbPose(out: ClimbPose) {
  const t = treeClimb.trunk!
  const ox = Math.sin(treeClimb.angle), oz = Math.cos(treeClimb.angle)
  out.x = t.x + ox * (t.r + 0.45)
  out.z = t.z + oz * (t.r + 0.45)
  out.rootX = t.x + ox * (t.r + 0.04 - PIVOT_BACK)
  out.rootZ = t.z + oz * (t.r + 0.04 - PIVOT_BACK)
  out.y = t.y + treeClimb.h
  // Facing the trunk.
  out.facing = treeClimb.angle + Math.PI
  return out
}

/** Let go: drop straight down from where the bear is, or jump out backwards. */
export function letGo(jump: boolean) {
  const t = treeClimb.trunk
  if (!t) { treeClimb.on = false; return }
  const ox = Math.sin(treeClimb.angle), oz = Math.cos(treeClimb.angle)
  const d = t.r + BEAR_R + 0.08
  treeClimb.release = {
    x: t.x + ox * d, y: t.y + treeClimb.h, z: t.z + oz * d,
    vx: jump ? ox * TREE_CLIMB.jumpOut : ox * 0.6, vy: jump ? TREE_CLIMB.jumpUp : 0, vz: jump ? oz * TREE_CLIMB.jumpOut : oz * 0.6,
  }
  treeClimb.on = false
  treeClimb.trunk = null
  treeClimb.speed = 0
  treeClimb.atTop = false
}

/** One frame on the trunk. Returns 'top' the frame the bear reaches the top. */
export function tickTreeClimb(dt: number, inp: TreeClimbInput): 'top' | null {
  const t = treeClimb.trunk
  if (!treeClimb.on || !t) return null
  if (inp.jump) { letGo(true); return null }
  if (inp.letGo) { letGo(false); return null }
  const y = Math.abs(inp.y) < 0.15 ? 0 : inp.y
  const v = y > 0 ? y * (inp.fast ? TREE_CLIMB.upFast : TREE_CLIMB.up) : y * TREE_CLIMB.down
  const was = treeClimb.atTop
  treeClimb.h = Math.min(t.top, treeClimb.h + v * dt)
  // Climbed back down to the ground: step off.
  if (treeClimb.h <= 0.1 && y < 0) { treeClimb.h = 0.1; letGo(false); return null }
  treeClimb.h = Math.max(0.1, treeClimb.h)
  const x = Math.abs(inp.x) < 0.15 ? 0 : inp.x
  // Right on the stick moves the bear to its right, which (facing the trunk) is clockwise from above.
  const radius = t.r + 0.45
  treeClimb.angle -= (x * TREE_CLIMB.around * dt) / radius
  treeClimb.speed = Math.hypot(v, x * TREE_CLIMB.around)
  treeClimb.atTop = treeClimb.h >= t.top - 0.01
  treeClimb.best = Math.max(treeClimb.best, treeClimb.h)
  if (treeClimb.atTop && !was) { treeClimb.tops++; return 'top' }
  return null
}

/** Forget any climb (turning back into you, a game taking over). */
export function resetTreeClimb() {
  treeClimb.on = false
  treeClimb.trunk = null
  treeClimb.speed = 0
  treeClimb.atTop = false
  treeClimb.push = 0
  treeClimb.release = null
}
