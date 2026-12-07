/**
 * Where every part of the Hay Bale Range stands in the world, from the layout
 * offsets in rules.ts and the ground height. Shared by the game (targets), the
 * scene (props) and the static colliders, so they always agree.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { RANGE, LAYOUT, PYRAMID, CAN, BOARD, CRITTER, CLAY } from './rules'

export interface Spot { x: number; y: number; z: number }

/** Board bales lie with their round face to the firing line, this far behind the board. */
export const BOARD_BALE_BACK = 0.85

export function rangeSpots(hm: Heightmap) {
  const at = (dx: number, dz: number): Spot => {
    const x = RANGE.x + dx, z = RANGE.z + dz
    return { x, y: sampleHeight(hm, x, z), z }
  }
  const plank = at(LAYOUT.plank.dx, LAYOUT.plank.dz)
  const plankTop = plank.y + LAYOUT.plank.top
  const bs = LAYOUT.backstop
  return {
    start: at(0, 0),
    plank,
    plankTop,
    cans: PYRAMID.map((c) => ({ x: plank.x + c.x, y: plankTop + c.row * CAN.height, z: plank.z })),
    boards: LAYOUT.boards.map((b) => {
      const g = at(b.dx, b.dz)
      return { id: b.id, x: g.x, y: g.y + BOARD.centreY, z: g.z, ground: g.y }
    }),
    balloonPosts: LAYOUT.balloons.dxs.map((dx) => at(dx, LAYOUT.balloons.dz)),
    line: { west: at(-LAYOUT.line.halfSpan, LAYOUT.line.dz), east: at(LAYOUT.line.halfSpan, LAYOUT.line.dz), centre: at(0, LAYOUT.line.dz) },
    /** Bales end to end across the lane, axis along x. */
    backstop: Array.from({ length: bs.count }, (_, i) => at((i - (bs.count - 1) / 2) * bs.length * 1.02, bs.dz)),
    windSock: at(LAYOUT.windSock.dx, LAYOUT.windSock.dz),
    sign: at(LAYOUT.sign.dx, LAYOUT.sign.dz),
    /** Where each critter's feet are: on top of its stump. */
    critters: CRITTER.spots.map((c) => { const g = at(c.dx, c.dz); return { ...g, ground: g.y, y: g.y + CRITTER.stump } }),
    trap: at(CLAY.from.dx, CLAY.from.dz),
  }
}
export type RangeSpots = ReturnType<typeof rangeSpots>
