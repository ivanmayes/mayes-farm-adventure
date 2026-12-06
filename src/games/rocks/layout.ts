/**
 * Where everything stands at the big pond for the rock games, shared by the game
 * logic and the scene (src/scene/RockPond.tsx). You throw from the west bank,
 * east along the pond's 40 m long axis. The west and south banks sit above the
 * water; the north and east edges are low.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { getWater } from '../../world/water'

export const POND_ID = 'big-pond'

export interface Spot { x: number; z: number; y: number }
export interface RockPondLayout {
  /** Water level of the pond. */
  level: number
  centre: { x: number; z: number }
  /** Start rings of the three games, north to south along the west bank. */
  starts: { skip: Spot; cans: Spot; splash: Spot }
  /** Rock piles: flat stones and big rocks. */
  piles: { flat: Spot; big: Spot }
  board: Spot & { yaw: number }
  sign: Spot & { yaw: number }
  /** Cans: four on posts along the north edge, five on a log floating out in the pond. */
  posts: Spot[]
  /** The floating log: y is its centre, sitting a little proud of the water. */
  log: Spot & { length: number }
  cans: { x: number; y: number; z: number }[]
  /** Floating rings to skip through, in front of the start. */
  rings: { x: number; z: number; r: number }[]
  buoy: { x: number; z: number }
  /** x beyond which a stone has reached the far (east) end. */
  farX: number
}

const POST_H = 1.4
const LOG_R = 0.25

let cached: { hm: Heightmap; l: RockPondLayout } | null = null

export function rockPondLayout(hm: Heightmap): RockPondLayout {
  if (cached?.hm === hm) return cached.l
  const pond = getWater().ponds.find((p) => p.id === POND_ID)
  // Before prepareWater the level is unknown; fall back to the ground at the centre.
  const cx = pond?.center[0] ?? 369, cz = pond?.center[1] ?? 505
  const level = pond?.level ?? sampleHeight(hm, cx, cz)
  const rx = pond?.radius[0] ?? 20
  const at = (x: number, z: number): Spot => ({ x, z, y: sampleHeight(hm, x, z) })
  const west = cx - rx // water's west edge
  const east = cx + rx
  const posts = [-11, -5, 1, 7].map((dx) => at(cx + dx, cz - 13.5))
  // Out in the pond, in throwing range from the bank (a lob reaches it, a skip can too).
  const log = { x: cx + 3, z: cz + 2, y: level + LOG_R * 0.3, length: 6 }
  const logTop = log.y + LOG_R
  const cans = [
    ...posts.map((p) => ({ x: p.x, y: p.y + POST_H, z: p.z })),
    ...[-2, -1, 0, 1, 2].map((k) => ({ x: log.x, y: logTop, z: log.z + k * 1.1 })),
  ]
  const l: RockPondLayout = {
    level,
    centre: { x: cx, z: cz },
    starts: { skip: at(west - 7, cz - 5), cans: at(west - 7, cz), splash: at(west - 7, cz + 5) },
    piles: { flat: at(west - 10.5, cz - 7), big: at(west - 10.5, cz + 7) },
    board: { ...at(west - 11, cz - 2.5), yaw: -Math.PI / 2 },
    sign: { ...at(west - 10.5, cz + 2.5), yaw: -Math.PI / 2 },
    posts,
    log,
    cans,
    rings: [8, 16, 24].map((d, i) => ({ x: west + d, z: cz - 5 + (i - 1) * 1.2, r: 1.3 })), // on the Skip it throwing line
    buoy: { x: west + 10, z: cz + 3 },
    farX: east - 1.5,
  }
  cached = { hm, l }
  return l
}

export const ROCK_POST_HEIGHT = POST_H
export const ROCK_LOG_RADIUS = LOG_R
