// Fences round the barns, the yard pond and the house, traced from Ivan's Google Earth
// screenshot (2019-04-15 leaf-off imagery, 2026-12-06), registered to game metres on the
// buildings and pond (fit within ~1 m). Gates are cut where tracks cross (world/fences.ts).
import type { Vec2 } from './layout'

export const FARMSTEAD_FENCES: { id: string; points: Vec2[] }[] = [
  // Lens-shaped paddock west of the big barn.
  { id: 'yard-west-paddock', points: [
    [-199.4, -621.7], [-207.8, -616.1], [-209.4, -608.9], [-208.9, -603.3], [-204.4, -598.9], [-201.1, -593.3],
    [-201.1, -586.7], [-196.1, -585.6], [-194.4, -591.1], [-192.2, -603.3], [-190.6, -618.9], [-199.4, -621.7],
  ] },
  // Pen below it, by the snake rocks (left open on the drive side, where Egg Raid starts),
  // and the corral side toward the small red barn.
  { id: 'yard-pen', points: [[-202.2, -575.6], [-196.1, -585.6], [-214.4, -586.1], [-218.9, -580.6], [-206.7, -571.7]] },
  { id: 'yard-corral', points: [[-196.1, -585.6], [-186.7, -586.7], [-180.6, -582.8], [-180.6, -576.1]] },
  // Along the north side of the drive, west of the pens.
  { id: 'yard-driveside', points: [[-258, -582.3], [-221, -573.5], [-206.7, -571.7]] },
  // Round the big barn's north and east sides, down to the yard pond's corner. The corner sits
  // just south of the pasture lane so the lane gets one gate, not two side by side (Ivan, 2026-12-07).
  { id: 'yard-barn', points: [
    [-190.6, -618.9], [-176, -621], [-164.4, -618.9], [-157.8, -615], [-150.6, -609.4], [-143.3, -601], [-137.5, -592],
  ] },
  // The yard pond's paddock, between the barn track and the drive.
  { id: 'yard-pond', points: [
    [-137.5, -592], [-128.3, -597.8], [-94.5, -571], [-89.5, -558], [-115, -557], [-140.2, -558], [-140.2, -573], [-137.5, -592],
  ] },
  // The house yard: round the south side of the house, then west along the chicken yard to the red barn.
  { id: 'yard-house', points: [
    [-112.1, -508.9], [-107.5, -501.7], [-114.2, -494.4], [-121.6, -491.2], [-128.7, -490.8], [-134.7, -493.7], [-140.2, -499.6],
    [-146.9, -510.1], [-154.6, -521.8], [-162.6, -531.4], [-168.3, -530.5], [-177.7, -530.3], [-184.5, -529.4],
  ] },
]

/** The two cow pens by the big barn, west of the house (Ivan, 2026-12-06): closed outlines for the herds in Animals.tsx. */
export const COW_PENS: { id: string; outline: Vec2[] }[] = [
  { id: 'west-paddock', outline: FARMSTEAD_FENCES.find((f) => f.id === 'yard-west-paddock')!.points.slice(0, -1) },
  { id: 'snake-pen', outline: FARMSTEAD_FENCES.find((f) => f.id === 'yard-pen')!.points },
]
