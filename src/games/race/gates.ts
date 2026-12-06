/**
 * Race gates, friendlier than course.ts's strict plane test (Ivan 2026-12-06: Farm Tour gates
 * didn't register, like the drone's rings). A gate counts when:
 *  - any part of the ride gets between the posts (the body's half-width is slack), going
 *    either way through, at any height (hills tilt the gate's plane, jumps fly over it); or
 *  - on Easy and Normal, you pass close by its middle (inside a circle as wide as the gate):
 *    cutting a corner still counts.
 * Hard keeps the plane test only, the course's way through.
 * Missing one says so ("Missed gate 4! Go back through it"); on Easy, getting the next gate
 * forgives one you skipped.
 */
import * as THREE from 'three'
import type { CourseRun, Gate } from '../course'
import { travelDir } from '../course'
import type { RaceLevel } from './courses'

export type GateEvent = 'gate' | 'lap' | 'finish' | 'miss' | 'skip' | null

const v = { a: new THREE.Vector3(), b: new THREE.Vector3(), n: new THREE.Vector3() }

/** Distance from point c to the segment a-b, in plan (x, z). */
function segDist(ax: number, az: number, bx: number, bz: number, cx: number, cz: number) {
  const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez
  const t = l2 ? Math.max(0, Math.min(1, ((cx - ax) * ex + (cz - az) * ez) / l2)) : 0
  return Math.hypot(ax + ex * t - cx, az + ez * t - cz)
}

/** Where the move prev -> cur crosses gate g's line in plan (off: metres from its middle), or null. */
function planeCross(g: Gate, prev: THREE.Vector3, cur: THREE.Vector3): { off: number; forward: boolean } | null {
  const n = v.n.copy(travelDir(g.heading))
  const s0 = (prev.x - g.x) * n.x + (prev.z - g.z) * n.z
  const s1 = (cur.x - g.x) * n.x + (cur.z - g.z) * n.z
  const forward = s0 < 0 && s1 >= 0
  if (!forward && !(s0 >= 0 && s1 < 0)) return null
  const f = s0 / (s0 - s1)
  const px = prev.x + (cur.x - prev.x) * f - g.x, pz = prev.z + (cur.z - prev.z) * f - g.z
  return { off: Math.abs(px * -n.z + pz * n.x), forward }
}

/** Does the move prev -> cur get gate g, for a ride `half` metres wide either side of its middle? */
export function gateHit(g: Gate, prev: THREE.Vector3, cur: THREE.Vector3, level: RaceLevel, half: number): boolean {
  const x = planeCross(g, prev, cur)
  if (x && x.off <= g.width / 2 + half && (level !== 'hard' || x.forward)) return true
  if (level === 'hard') return false
  return segDist(prev.x, prev.z, cur.x, cur.z, g.x, g.z) <= g.width / 2
}

/** A near miss: across the gate's line, but outside it by less than another gate width. */
export function gateNearMiss(g: Gate, prev: THREE.Vector3, cur: THREE.Vector3, half: number): boolean {
  const x = planeCross(g, prev, cur)
  return !!x && x.off > g.width / 2 + half && x.off <= g.width * 1.5 + half
}

/**
 * One step of a race through cr (CourseRun keeps next / lap / done for the gate display).
 * 'skip': Easy let you off a gate you went round, and counted the next one too.
 */
export function stepGates(cr: CourseRun, prev: THREE.Vector3, cur: THREE.Vector3, level: RaceLevel, half: number): GateEvent {
  if (cr.done) return null
  const gates = cr.course.gates
  const advance = (): GateEvent => {
    cr.next++
    if (cr.next < gates.length) return 'gate'
    cr.next = 0
    cr.lap++
    if (cr.lap >= (cr.course.laps ?? 1)) { cr.done = true; return 'finish' }
    return 'lap'
  }
  const g = gates[cr.next]
  if (gateHit(g, prev, cur, level, half)) return advance()
  // Easy: through the one after, having gone round this one? Count both.
  const lastOfAll = cr.next === gates.length - 1 && cr.lap === (cr.course.laps ?? 1) - 1
  if (level === 'easy' && !lastOfAll) {
    const after = gates[(cr.next + 1) % gates.length]
    if (gateHit(after, prev, cur, level, half)) {
      const e = advance()
      if (e === 'finish') return e
      const e2 = advance()
      return e2 === 'gate' ? 'skip' : e2
    }
  }
  return gateNearMiss(g, prev, cur, half) ? 'miss' : null
}
