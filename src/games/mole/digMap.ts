/**
 * What the mole can dig through: a point query over the farm's own data, no grid.
 *
 *   0 soft   grass, hay ground, the yard: dig at full speed
 *   1 slow   packed dirt lanes, ground under a tree crown (roots)
 *   2 hard   gravel and paved roads, props (tanks, bins, bales), chert rocks:
 *            can't dig, but the mole can scurry over them above ground
 *   3 wall   buildings, tree trunks, water, bluff faces: blocked above and below
 *
 * Pure data (no three.js), so Node checks use it too.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { slopeDegrees } from '../../terrain/heightmap'
import { layout, type Vec2 } from '../../world/layout'
import { distToPolyline } from '../../world/geometry'
import { waterLevelAt } from '../../world/water'
import { footprint } from '../../scene/Buildings'
import { propPlacements } from '../../scene/Props'
import { treeSpots } from '../../scene/Trees'

export type Hardness = 0 | 1 | 2 | 3
export interface Ground { level: Hardness; why: string }

/** Steeper than this is bluff rock. */
export const BLUFF_DEG = 37
/** Share of soft 1.5 m cells with a chert rock in them (Ozark ground is famously rocky). */
const CHERT = 0.02
const TREE_CELL = 4

export interface DigMap {
  at(x: number, z: number): Ground
  /** The closest tree within r metres, if any (the deep dig hangs its roots under it). */
  treeNear(x: number, z: number, r: number): { x: number; z: number } | null
}

const cache = new WeakMap<Heightmap, DigMap>()

const SOFT: Ground = { level: 0, why: '' }
const g = (level: Hardness, why: string): Ground => ({ level, why })

/** Repeatable 0..1 noise per integer cell. */
export function cellHash(i: number, j: number, salt = 0) {
  let h = (i * 374761393 + j * 668265263 + salt * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function createDigMap(hm: Heightmap): DigMap {
  const hit = cache.get(hm)
  if (hit) return hit

  const paths = layout.paths.map((p) => ({ pts: p.points as Vec2[], half: p.width / 2, hard: p.kind === 'gravel' || p.kind === 'paved' }))
  const buildings = layout.buildings.map((b) => ({
    x: b.position[0], z: b.position[1], rot: b.rotation, half: (footprint[b.kind] * 1.3 * (b.scale ?? 1)) / 2, name: b.kind === 'farmhouse' ? 'the house' : `the ${b.kind}`,
  }))
  const PROP_R = { tank: 1.5, feedBin: 1.7, baleRow: 0.85, mailbox: 0.3 } as const
  const props = propPlacements(hm).map((p) => ({ x: p.x, z: p.z, r: PROP_R[p.kind] }))
  // Trees in a spatial hash: trunk (wall) and crown (roots, slow).
  const trees = new Map<string, { x: number; z: number; trunk: number; crown: number }[]>()
  for (const t of treeSpots(hm)) {
    const k = `${Math.floor(t.x / TREE_CELL)},${Math.floor(t.z / TREE_CELL)}`
    let list = trees.get(k)
    if (!list) trees.set(k, (list = []))
    list.push({ x: t.x, z: t.z, trunk: (t.conifer ? 0.25 : 0.6) * t.scale + 0.1, crown: (t.conifer ? 1.5 : 3) * t.scale })
  }

  function treeAt(x: number, z: number): Ground | null {
    const ci = Math.floor(x / TREE_CELL), cj = Math.floor(z / TREE_CELL)
    let slow = false
    for (let i = ci - 2; i <= ci + 2; i++) for (let j = cj - 2; j <= cj + 2; j++) {
      for (const t of trees.get(`${i},${j}`) ?? []) {
        const d = Math.hypot(x - t.x, z - t.z)
        if (d < t.trunk) return g(3, 'a tree trunk')
        if (d < t.crown) slow = true
      }
    }
    return slow ? g(1, 'tree roots') : null
  }

  const map: DigMap = {
    treeNear(x, z, r) {
      let best: { x: number; z: number } | null = null, bestD = r
      const n = Math.ceil(r / TREE_CELL), ci = Math.floor(x / TREE_CELL), cj = Math.floor(z / TREE_CELL)
      for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) {
        for (const t of trees.get(`${i},${j}`) ?? []) {
          const d = Math.hypot(x - t.x, z - t.z)
          if (d < bestD) { bestD = d; best = { x: t.x, z: t.z } }
        }
      }
      return best
    },
    at(x, z) {
      if (waterLevelAt(x, z) > -Infinity) return g(3, 'water')
      for (const b of buildings) {
        const dx = x - b.x, dz = z - b.z
        const c = Math.cos(b.rot), s = Math.sin(b.rot)
        if (Math.abs(dx * c - dz * s) < b.half && Math.abs(dx * s + dz * c) < b.half) return g(3, b.name)
      }
      const tree = treeAt(x, z)
      if (tree?.level === 3) return tree
      if (slopeDegrees(hm, x, z, 1.5) > BLUFF_DEG) return g(3, 'bluff rock')
      for (const p of props) if (Math.hypot(x - p.x, z - p.z) < p.r) return g(2, 'that')
      let slow: Ground | null = tree
      for (const p of paths) {
        if (distToPolyline([x, z], p.pts) >= p.half) continue
        if (p.hard) return g(2, 'gravel')
        slow = g(1, 'packed dirt')
      }
      if (cellHash(Math.floor(x / 1.5), Math.floor(z / 1.5), 7) < CHERT) return g(2, 'a chert rock')
      return slow ?? SOFT
    },
  }
  cache.set(hm, map)
  return map
}
