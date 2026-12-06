/**
 * Checkpoint courses: gates on the ground (racing) and rings in the air (drone).
 * You pass a gate by crossing its plane, in the direction of travel, within its
 * opening. Works for anything that moves: the player, a vehicle, a drone.
 *
 *   const run = new CourseRun(course, hm)
 *   each frame: const e = run.update(prevPos, pos)   // 'gate' | 'lap' | 'finish' | null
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
  update(prev: THREE.Vector3, cur: THREE.Vector3): 'gate' | 'lap' | 'finish' | null {
    if (this.done) return null
    const g = this.course.gates[this.next]
    if (!crosses(g, this.centres[this.next], prev, cur)) return null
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

/** Did the move prev -> cur pass through gate g (centre c) in its direction? */
export function crosses(g: Gate, c: THREE.Vector3, prev: THREE.Vector3, cur: THREE.Vector3): boolean {
  const n = v.n.copy(travelDir(g.heading))
  if (g.kind === 'ring') {
    // Rings can face up or down a little in the future; for now they stand upright.
  }
  const s0 = v.a.subVectors(prev, c).dot(n)
  const s1 = v.b.subVectors(cur, c).dot(n)
  if (!(s0 < 0 && s1 >= 0)) return false
  const f = s0 / (s0 - s1)
  const p = v.p.copy(prev).lerp(cur, f).sub(c)
  const side = v.side.set(-n.z, 0, n.x)
  const lateral = p.dot(side)
  if (g.kind === 'ring') return Math.hypot(lateral, p.y) <= g.width / 2
  return Math.abs(lateral) <= g.width / 2 && p.y >= -1 && p.y <= (g.height ?? 4)
}

/** The course <CourseView/> draws. */
export const shownCourse: { run: CourseRun | null } = { run: null }
export function showCourse(run: CourseRun | null) {
  shownCourse.run = run
}
