/**
 * The four race courses, traced on the 0.4 m aerial mosaic (pitch: race thread, 2026-12-06),
 * and the rides you can race them on. Pure data and geometry: no scene, no physics.
 *
 *   Hay Field Dash  298 m   a lap of the hay field south of the county road
 *   Creek Splash    688 m   down the valley track, through the real ford and back
 *   Dirt Rally     ~1.3 km  two laps of a winding dirt loop in the big south pasture
 *   Farm Tour      ~2.1 km  the house to the south tip of the farm
 *
 * Points are [x, z] in metres (x east, z south). Heading 0 = north (-z), like course.ts.
 */
import type { Course, Gate } from '../course'

export type RideId = 'foot' | 'atv' | 'pickup' | 'tractor'
export type RaceLevel = 'easy' | 'normal' | 'hard'
export type CourseId = 'dash' | 'creek' | 'rally' | 'tour'
type P = [number, number]

export interface Ride {
  id: RideId
  name: string
  /** The vehicle kind in src/vehicles/specs.ts, or null on foot. */
  vehicle: 'atv' | 'pickup' | 'tractor' | null
  /** Half the gate opening on Normal, metres (Easy is wider, Hard narrower). */
  gate: number
  /** Half the ride's width, metres: any part of it between the posts counts (gates.ts). */
  half: number
}
export const RIDES: Ride[] = [
  { id: 'foot', name: 'On foot', vehicle: null, gate: 6, half: 0.5 },
  { id: 'atv', name: 'ATV', vehicle: 'atv', gate: 8, half: 0.7 },
  { id: 'pickup', name: 'Pickup', vehicle: 'pickup', gate: 9, half: 1 },
  { id: 'tractor', name: 'Tractor', vehicle: 'tractor', gate: 9, half: 1.2 },
]
export const rideById = (id: RideId) => RIDES.find((r) => r.id === id)!

/** Gate opening per level, times the ride's half-width: Easy forgives a wide line, Hard wants it tidy. */
export const GATE_SCALE: Record<RaceLevel, number> = { easy: 2.6, normal: 2, hard: 1.4 }

export interface Feature {
  kind: 'kicker' | 'bales' | 'bumps' | 'cattle-gate' | 'launch'
  name: string
  x: number
  z: number
  /** Kicker / bumps: length along the track; cattle gate: opening width. */
  len?: number
  /** Kicker lip height, bump height. */
  h?: number
  /** Table jumps: flat top length and landing slope length, metres (len is the take-off face). */
  table?: number
  down?: number
  /** Bumps: how many. */
  n?: number
  /** Bales: where each one sits. */
  pts?: P[]
  /** Launch: the way it faces (0 = north) and how wide it is, metres. It is placed as given, not snapped to the line. */
  heading?: number
  width?: number
}

/**
 * Big Air: a 12 m launch ramp off its own straight run-in, south to north through the middle of the
 * rally loop. (x, z) is the foot of the face; the face curves up over `len` to the lip, then a short
 * deck and a long landing slope. A free-ride toy: it is not on any race line.
 */
export const BIG_AIR = { x: 250, z: 545, heading: 0, len: 32, h: 12, down: 24, width: 16 }
/** The straight dirt run-in to Big Air and the run-out past it (kept clear of trees). */
export const BIG_AIR_LANE: { points: P[]; half: number } = { points: [[250, 628], [250, 395]], half: 10 }

export interface CourseSpec {
  id: CourseId
  name: string
  blurb: string
  /** The line you race, start to finish (one lap for a lap course). */
  line: P[]
  /** Which points of `line` get a gate (default every one after the start). */
  gateAt?: number[]
  laps?: number
  /** Seconds before the run is called off. */
  cutoff: number
  /** Where the ring sits that opens its card, if not just behind the start. */
  ring?: P
  features?: Feature[]
}

/** Catmull-Rom through a closed loop of points (last = first), a point every ~`step` metres. */
export function catmull(pts: P[], step = 3): P[] {
  const q = pts.slice(0, -1), n = q.length, out: P[] = []
  for (let i = 0; i < n; i++) {
    const p0 = q[(i - 1 + n) % n], p1 = q[i], p2 = q[(i + 1) % n], p3 = q[(i + 2) % n]
    const m = Math.max(2, Math.floor(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step))
    for (let k = 0; k < m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t
      const c = (j: 0 | 1) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)
      out.push([c(0), c(1)])
    }
  }
  out.push([...out[0]] as P)
  return out
}

/** Dirt Rally's shape: a winding loop through the big south pasture, run clockwise from its start. */
export const RALLY_POINTS: P[] = [[150, 345], [185, 362], [215, 385], [250, 395], [290, 405], [312, 440], [300, 475], [272, 505], [282, 540], [276, 580], [248, 585], [232, 555], [224, 520], [219, 492], [215, 476], [206, 458], [186, 440], [172, 424], [156, 410], [146, 385], [150, 345]]
const along = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const R = RALLY_POINTS

export const COURSES: CourseSpec[] = [
  {
    id: 'dash', name: 'Hay Field Dash', blurb: 'A quick lap of the hay field by the county road',
    line: [[-82, -388], [-40, -425], [5, -440], [27, -425], [25, -400], [-15, -362], [-55, -345], [-82, -388]],
    cutoff: 240,
  },
  {
    id: 'creek', name: 'Creek Splash', blurb: 'Down the valley track, through the creek ford and back',
    line: [[-82, -388], [-97, -372], [-104, -338], [-122, -299], [-112, -250], [-88, -182], [-60, -165], [-30, -150], [-45, -128], [-70, -128], [-83, -129], [-130, -150], [-140, -225], [-125, -268], [-122, -299], [-104, -338], [-97, -372], [-82, -388]],
    cutoff: 480,
    ring: [-78, -397],
  },
  {
    id: 'rally', name: 'Dirt Rally', blurb: 'Two laps of jumps, bumps and bales in the big south pasture',
    line: R,
    gateAt: [2, 3, 4, 5, 7, 8, 9, 11, 12, 13, 14, 15, 17, 18, 19, 20],
    laps: 2,
    cutoff: 600,
    features: [
      { kind: 'kicker', name: 'Crest jump', ...xz(along(R[1], R[2], 0.5)), len: 10, h: 2.6, table: 6, down: 13 },
      { kind: 'bales', name: 'Bale wall', x: 306.5, z: 412.8, pts: [[296.6, 401.9], [301.8, 407.0], [306.5, 412.8], [310.8, 419.1], [314.2, 425.7]] },
      { kind: 'bumps', name: 'Washboard', ...xz(along(R[5], R[6], 0.2)), len: 24, n: 8, h: 0.22 },
      { kind: 'cattle-gate', name: 'Cattle gate', ...xz(along(R[7], R[8], 0.15)), len: 7 },
      { kind: 'kicker', name: 'Water bar', ...xz(along(R[11], R[12], 0.45)), len: 8, h: 2, table: 4, down: 11 },
      { kind: 'bumps', name: 'Rollers', ...xz(along(R[3], R[4], 0.45)), len: 24, n: 3, h: 0.25 },
      { kind: 'kicker', name: 'Hilltop hop', ...xz(along(R[4], R[5], 0.5)), len: 7, h: 1.5, table: 3, down: 9 },
      { kind: 'kicker', name: 'Pasture jump', ...xz(along(R[8], R[9], 0.5)), len: 8, h: 1.8, table: 4, down: 10 },
      { kind: 'kicker', name: 'Little kicker', ...xz(along(R[15], R[16], 0.5)), len: 5, h: 1, table: 2, down: 6 },
      { kind: 'kicker', name: 'Home straight jump', ...xz(along(R[19], R[20], 0.45)), len: 7, h: 1.6, table: 3, down: 9 },
      { kind: 'launch', name: 'Big Air', ...BIG_AIR },
    ],
  },
  {
    id: 'tour', name: 'Farm Tour', blurb: 'The whole farm: from the house to the south tip',
    line: [[-126, -541], [-118, -548], [-80, -553], [-52, -555], [-35, -562], [20, -576], [80, -588], [108, -597], [121, -591], [117, -574], [108, -552], [101, -530], [36, -504], [-49, -443], [-97, -398], [-102, -340], [-122, -299], [-121, -270], [-96, -210], [-69, -131], [-41, -81], [0, -25], [55, 25], [80, 82], [100, 145], [120, 186], [126, 202], [112, 222], [135, 300], [150, 345], [215, 385], [250, 395], [300, 475], [272, 505], [282, 540], [276, 580], [250, 590], [213, 605], [205, 612], [204, 632], [205, 650], [203, 675], [200, 700], [195, 760], [220, 820], [229, 872]],
    cutoff: 1200,
    // Out on the gravel yard, clear of the lodge porch (Ivan, 2026-12-07) and the parked row.
    ring: [-131, -545],
  },
]
function xz(p: P) { return { x: p[0], z: p[1] } }
export const courseById = (id: CourseId) => COURSES.find((c) => c.id === id)!

/** The line as you drive it: Dirt Rally smoothed into curves, the rest straight between points. */
export function drivenLine(spec: CourseSpec): P[] {
  return spec.id === 'rally' ? catmull(spec.line) : spec.line
}

/** Heading (0 = north, PI/2 = west) of travel from a to b. */
export const headingOf = (a: P, b: P) => Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]))

/** Length of one lap of the line, metres. */
export function lineLength(line: P[]) {
  let d = 0
  for (let i = 1; i < line.length; i++) d += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])
  return d
}

/** The course gates for a ride and level: a gate across the line at each gate point, square to the way you go. */
export function raceCourse(spec: CourseSpec, ride: Ride, level: RaceLevel): Course {
  const L = spec.line
  const idx = spec.gateAt ?? L.map((_, i) => i).slice(1)
  const width = ride.gate * GATE_SCALE[level]
  const gates: Gate[] = idx.map((i) => {
    const p = L[i]
    // Square to the bend: halfway between the way in and the way out (the finish faces the way in).
    const prev = L[i - 1]
    const next = i + 1 < L.length ? L[i + 1] : spec.laps && spec.laps > 1 ? L[1] : null
    const hin = headingOf(prev, p)
    const h = next ? hin + angleDiff(headingOf(p, next), hin) / 2 : hin
    return { x: p[0], z: p[1], heading: h, width, height: 6, kind: 'gate' }
  })
  return { id: `race-${spec.id}`, name: spec.name, gates, laps: spec.laps ?? 1 }
}
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))

/** Where you line up: on the start point, facing the first leg. */
export function startPose(spec: CourseSpec) {
  const [a, b] = spec.line
  return { x: a[0], z: a[1], heading: headingOf(a, b) }
}

/** The ring that opens the course's card: `ring`, else 8 m behind the start line. */
export function ringSpot(spec: CourseSpec): P {
  if (spec.ring) return spec.ring
  const s = startPose(spec)
  return [s.x + Math.sin(s.heading) * 8, s.z + Math.cos(s.heading) * 8]
}

/** Ground the grass leaves bare (Grass.tsx): the Dirt Rally loop, a little wider than its ramps. */
export function bareTracks(): { points: P[]; half: number }[] {
  return [{ points: drivenLine(courseById('rally')), half: 4 }, { points: BIG_AIR_LANE.points, half: 5 }]
}
