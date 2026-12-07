/**
 * Haw's drone courses: the rings over the real farm, as plain data, plus the
 * flight corridors the tree scatter keeps clear (src/scene/Trees.tsx).
 *
 * Gates come from the pitch (heights are metres above the ground under each
 * ring). Low legs through the creek and bluff woods get a corridor with no
 * trunks in it; the crowns around it still close over the top, so the creek
 * still flies like a tunnel. No games or React imports here: Trees.tsx loads it.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import type { Course, Gate } from '../course'

/** The launch pad on the north hay field. */
export const PAD = { x: 95, z: -455, radius: 2.5 }

/** Ring radius by assist level, metres. */
export const RING_RADIUS = { easy: 3, pro: 2.5 }
/** Half-width of the trunk-free lane along low legs: the biggest ring plus room for a trunk. */
export const CORRIDOR_HALF_WIDTH = RING_RADIUS.easy + 1.5
/** Legs (or stretches of legs) lower than this above the ground get a corridor; higher ones fly over the canopy. */
export const CORRIDOR_BELOW = 16

/** [x, z, metres above ground] per ring, in flying order. The pad is the start of every course. */
type Point = [x: number, z: number, above: number]

export interface DroneCourseSpec {
  id: 'hay' | 'creek' | 'bluff'
  name: string
  blurb: string
  rings: Point[]
  /** Fly the rings, then land back on the pad to stop the clock. */
  land?: boolean
}

export const DRONE_COURSES: DroneCourseSpec[] = [
  {
    id: 'hay', name: 'Hay Field Hop', blurb: 'Eight rings over the hay field, then land on the pad', land: true,
    rings: [[125, -475, 3], [170, -495, 5], [195, -455, 8], [165, -415, 2.5], [110, -395, 6], [55, -410, 3], [20, -450, 9], [45, -485, 4]],
  },
  {
    // Ring 5 sits 3 m east of the pitched spot to clear a boulder on the bank.
    id: 'creek', name: 'Creek Tunnel', blurb: 'Down the creek under the trees, up to the middle pasture',
    rings: [[108, -372, 7], [96, -328, 3], [32, -306, 3], [-32, -280, 3], [-91, -278, 4], [-160, -298, 3], [-198, -248, 3],
      [-164, -184, 3], [-142, -150, 3], [-118, -112, 26], [10, -150, 12], [130, -125, 4]],
  },
  {
    id: 'bluff', name: 'Bluff Line', blurb: 'Weave high and low along the west bluff',
    // The pitched slalom sat in the talus under the rock face. These rings are nudged sideways (and
    // some raised) until every ring and leg clears the drawn bluff rocks by 1 m. The rocks never move.
    // Ring 2 (Ivan 2026-12-06) breaks up the long straight transit out to the bluff.
    rings: [[-40, -330, 18], [-170, -245, 12], [-300, -160, 14], [-325, -120, 3], [-322, -100, 14], [-286, -80, 13], [-280, -60, 15], [-253, -51, 3],
      [-256, -20, 16], [-235, -11, 3], [-236, 16, 16], [-211, 40, 3], [-214, 60, 16], [-195, 80, 3], [-150, 60, 22], [-120, -112, 6]],
  },
]

/** Heading of travel (0 = north, PI/2 = west) from a direction on the map. */
const headingOf = (dx: number, dz: number) => Math.atan2(-dx, -dz)

/** Centre height above the ground: never so low that the ring cuts the ground. */
export const ringAbove = (above: number, radius: number) => Math.max(above, radius + 0.5)

/** How far each ring faces round (0 = north): between the leg in and the leg out. */
function ringHeadings(spec: DroneCourseSpec): number[] {
  const pts: Point[] = [[PAD.x, PAD.z, 0], ...spec.rings]
  return spec.rings.map(([x, z], i) => {
    const [px, pz] = pts[i]
    let dx = x - px, dz = z - pz
    const l0 = Math.hypot(dx, dz) || 1
    dx /= l0; dz /= l0
    const next = pts[i + 2]
    if (next) {
      const ox = next[0] - x, oz = next[1] - z, l1 = Math.hypot(ox, oz) || 1
      dx += ox / l1; dz += oz / l1
    }
    return headingOf(dx, dz)
  })
}

/** Ground clearance kept under every part of a ring and a few metres either side of it. */
export const RING_CLEAR = 0.5
const RING_DEPTH = [-4, -2, 0, 2, 4]

/**
 * Centre height above the ground at (x, z), lifted until the whole ring (and 4 m in front and
 * behind it) clears the loaded terrain by RING_CLEAR. Follows whatever terrain the game has,
 * so a ring is never buried in a slope or a bluff that grew under it.
 */
export function ringAboveOn(hm: Heightmap, x: number, z: number, heading: number, above: number, radius: number): number {
  let need = ringAbove(above, radius)
  const g0 = sampleHeight(hm, x, z)
  const sx = Math.cos(heading), sz = -Math.sin(heading), fx = -Math.sin(heading), fz = -Math.cos(heading)
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2, side = Math.cos(ang) * radius, up = Math.sin(ang) * radius
    for (const f of RING_DEPTH) {
      const ground = sampleHeight(hm, x + sx * side + fx * f, z + sz * side + fz * f) - g0
      need = Math.max(need, ground - up + RING_CLEAR)
    }
  }
  return need
}

/** A course for the shared CourseRun: upright rings facing between the leg in and the leg out. */
export function droneCourse(spec: DroneCourseSpec, radius: number, hm?: Heightmap): Course {
  const headings = ringHeadings(spec)
  const gates: Gate[] = spec.rings.map(([x, z, above], i) => {
    const heading = headings[i]
    return { x, z, heading, width: radius * 2, above: hm ? ringAboveOn(hm, x, z, heading, above, radius) : ringAbove(above, radius), kind: 'ring' }
  })
  return { id: `drone-${spec.id}`, name: spec.name, gates }
}

export interface Leg {
  ax: number; az: number; ay: number
  bx: number; bz: number; by: number
}

/** The straight legs from ring to ring (absolute heights), starting at the pad. */
export function courseLegs(hm: Heightmap, spec: DroneCourseSpec): Leg[] {
  const headings = ringHeadings(spec)
  const pts: Point[] = [[PAD.x, PAD.z, 2], ...spec.rings.map(([x, z, a], i): Point => [x, z, ringAboveOn(hm, x, z, headings[i], a, RING_RADIUS.easy)])]
  const legs: Leg[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az, aa] = pts[i], [bx, bz, ba] = pts[i + 1]
    legs.push({ ax, az, ay: sampleHeight(hm, ax, az) + aa, bx, bz, by: sampleHeight(hm, bx, bz) + ba })
  }
  return legs
}

/** Closest point on a leg to (x, z) on the map: fraction along it and sideways distance. */
export function nearestOnLeg(l: Leg, x: number, z: number): { t: number; side: number } {
  const dx = l.bx - l.ax, dz = l.bz - l.az
  const len2 = dx * dx + dz * dz || 1
  const t = Math.min(1, Math.max(0, ((x - l.ax) * dx + (z - l.az) * dz) / len2))
  return { t, side: Math.hypot(l.ax + dx * t - x, l.az + dz * t - z) }
}

/** Height of the flight line above the ground at a fraction along a leg. */
export function legAboveGround(hm: Heightmap, l: Leg, t: number) {
  const x = l.ax + (l.bx - l.ax) * t, z = l.az + (l.bz - l.az) * t
  return l.ay + (l.by - l.ay) * t - sampleHeight(hm, x, z)
}

const corridorCache = new WeakMap<Heightmap, (x: number, z: number) => boolean>()

/**
 * True when (x, z) is inside a flight corridor: within CORRIDOR_HALF_WIDTH of
 * a stretch of a leg that flies lower than CORRIDOR_BELOW above the ground.
 * Trees.tsx keeps trunks out of these.
 */
export function inFlightCorridor(hm: Heightmap, x: number, z: number): boolean {
  let fn = corridorCache.get(hm)
  if (!fn) {
    const w = CORRIDOR_HALF_WIDTH
    const legs = DRONE_COURSES.flatMap((c) => courseLegs(hm, c)).map((l) => ({
      l, minX: Math.min(l.ax, l.bx) - w, maxX: Math.max(l.ax, l.bx) + w, minZ: Math.min(l.az, l.bz) - w, maxZ: Math.max(l.az, l.bz) + w,
    }))
    fn = (px, pz) => {
      for (const b of legs) {
        if (px < b.minX || px > b.maxX || pz < b.minZ || pz > b.maxZ) continue
        const { t, side } = nearestOnLeg(b.l, px, pz)
        if (side < w && legAboveGround(hm, b.l, t) < CORRIDOR_BELOW) return true
      }
      return false
    }
    corridorCache.set(hm, fn)
  }
  return fn(x, z)
}
