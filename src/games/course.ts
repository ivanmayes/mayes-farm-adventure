/**
 * Checkpoint courses: gates on the ground (racing) and rings in the air (drone).
 * You pass a gate by crossing its plane, in the direction of travel, within its
 * opening; rings count from either side, with a little slack (see crosses()).
 * Works for anything that moves: the player, a vehicle, a drone.
 *
 *   const run = new CourseRun(course, hm)
 *   each frame: const e = run.update(prevPos, pos)   // 'gate' | 'lap' | 'finish' | 'miss' | null
 *   showCourse(run) to draw it (next gate highlighted); showCourse(null) when done.
 */
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { emitGameEvent } from './events'

export interface Gate {
  x: number
  z: number
  /** Direction of travel through it, radians (0 = north, PI/2 = west, like the camera yaw). */
  heading: number
  /** Opening width (gate) or ring diameter, metres. */
  width: number
  /** Gate: opening height (default 4). Ring: ignored. */
  height?: number
  /** Centre height above the ground (rings; default 0 for gates = on the ground). */
  above?: number
  kind: 'gate' | 'ring'
}

export interface Course {
  id: string
  name: string
  gates: Gate[]
  /** Laps (default 1). The last gate of a lap course is usually the first. */
  laps?: number
}

/** World position of a gate's centre (rings) or the middle of its opening at ground level (gates). */
export function gateCentre(hm: Heightmap, g: Gate): THREE.Vector3 {
  return new THREE.Vector3(g.x, sampleHeight(hm, g.x, g.z) + (g.above ?? 0), g.z)
}
export const travelDir = (heading: number) => new THREE.Vector3(-Math.sin(heading), 0, -Math.cos(heading))

export class CourseRun {
  readonly course: Course
  next = 0
  lap = 0
  done = false
  private readonly centres: THREE.Vector3[]

  constructor(course: Course, hm: Heightmap) {
    this.course = course
    this.centres = course.gates.map((g) => gateCentre(hm, g))
  }

  get total() {
    return this.course.gates.length * (this.course.laps ?? 1)
  }
  get passed() {
    return this.lap * this.course.gates.length + this.next
  }
  centre(i: number) {
    return this.centres[i]
  }

  /** Feed the mover's previous and current position; returns what happened. */
  update(prev: THREE.Vector3, cur: THREE.Vector3): 'gate' | 'lap' | 'finish' | 'miss' | null {
    if (this.done) return null
    const g = this.course.gates[this.next]
    if (!crosses(g, this.centres[this.next], prev, cur)) {
      // Close, but around the outside: say so, so nobody flies on thinking it counted.
      const h = g.kind === 'ring' ? planeHit(g, this.centres[this.next], prev, cur) : null
      return h && h.off <= g.width * 1.5 ? 'miss' : null
    }
    this.next++
    emitGameEvent('course:gate', { course: this.course.id, index: this.passed, total: this.total })
    if (this.next < this.course.gates.length) return 'gate'
    this.next = 0
    this.lap++
    if (this.lap >= (this.course.laps ?? 1)) { this.done = true; return 'finish' }
    return 'lap'
  }
}

const v = { n: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), p: new THREE.Vector3(), side: new THREE.Vector3() }

/**
 * Rings count when any part of a small flyer gets through the hole, not only its centre: the
 * drawn tube is thin, and from a chase camera "I went through" means the body overlapped the hole.
 */
export const RING_SLACK = 0.5

/**
 * Where the move prev -> cur meets gate g's plane (centre c), or null if it doesn't.
 * `off` is the distance from the centre in the plane (rings) or sideways along the opening (gates);
 * `forward` is whether it went the course's way.
 */
export function planeHit(g: Gate, c: THREE.Vector3, prev: THREE.Vector3, cur: THREE.Vector3): { off: number; up: number; forward: boolean } | null {
  const n = v.n.copy(travelDir(g.heading))
  const s0 = v.a.subVectors(prev, c).dot(n)
  const s1 = v.b.subVectors(cur, c).dot(n)
  const forward = s0 < 0 && s1 >= 0
  if (!forward && !(s0 >= 0 && s1 < 0)) return null
  const f = s0 / (s0 - s1)
  const p = v.p.copy(prev).lerp(cur, f).sub(c)
  const lateral = p.dot(v.side.set(-n.z, 0, n.x))
  return g.kind === 'ring' ? { off: Math.hypot(lateral, p.y), up: p.y, forward } : { off: Math.abs(lateral), up: p.y, forward }
}

/**
 * Did the move prev -> cur pass through gate g (centre c)? Ground gates only count in the course's
 * direction. Rings count from either side (a ring is a ring: if you turned round and came back
 * through it, you went through it), with RING_SLACK for the flyer's body.
 */
export function crosses(g: Gate, c: THREE.Vector3, prev: THREE.Vector3, cur: THREE.Vector3): boolean {
  const h = planeHit(g, c, prev, cur)
  if (!h) return false
  if (g.kind === 'ring') return h.off <= g.width / 2 + RING_SLACK
  return h.forward && h.off <= g.width / 2 && h.up >= -1 && h.up <= (g.height ?? 4)
}

/** The course <CourseView/> draws. */
export const shownCourse: { run: CourseRun | null; line: [number, number][] | null } = { run: null, line: null }
/** `line` (optional): the path to draw on the maps; without it the maps join the gates. */
export function showCourse(run: CourseRun | null, line: [number, number][] | null = null) {
  shownCourse.run = run
  shownCourse.line = run ? line : null
}
