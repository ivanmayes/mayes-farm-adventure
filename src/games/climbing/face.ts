/**
 * The climbable bluff face: a surface you can ask for a point on, by metres along the bluff (s)
 * and metres up from its foot (y). It runs foot to (stretched) top edge at every lidar station of
 * src/world/bluffFaces.json, with limestone beds that stick out as small ledges. The cliff mesh
 * (ClimbingView.tsx), the routes' holds and the climber's body all use it, so they always agree.
 *
 * Call initFace(hm) once after stretchBluffs(hm) (registerClimbing does), before anything else here.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { CLIMB_FACE } from '../../world/bluffStretch'

export interface FaceColumn {
  /** Metres along the bluff's foot line. */
  s: number
  foot: THREE.Vector3
  top: THREE.Vector3
  /** Out of the hill, horizontal unit vector. */
  n: THREE.Vector3
  /** Extra push out of the hill at OUT_BINS heights, so the 2 m terrain never pokes through the rock. */
  out: number[]
}

const OUT_BINS = 9

export const face = {
  cols: [] as FaceColumn[],
  length: 0,
  ready: false,
}

export function initFace(hm: Heightmap) {
  const cols: FaceColumn[] = []
  let s = 0
  CLIMB_FACE.forEach((st, i) => {
    if (i > 0) s += Math.hypot(st.foot[0] - CLIMB_FACE[i - 1].foot[0], st.foot[2] - CLIMB_FACE[i - 1].foot[2])
    const n = new THREE.Vector3(st.nx, 0, st.nz).normalize()
    // Heights from the game's own ground: the top on the raised edge. The 2 m ground smears the cliff into a talus slope past the lidar foot. The rock starts where it comes
    // out of that slope: up the foot-to-top line until the ground is clearly below it (half a metre buried).
    const tx0 = st.top[0] - n.x * 0.5, tz0 = st.top[2] - n.z * 0.5
    const ty0 = sampleHeight(hm, tx0 - n.x * 1.5, tz0 - n.z * 1.5) + 0.15
    const lidarY = sampleHeight(hm, st.foot[0], st.foot[2]) - 0.6
    let ff = 0
    for (; ff < 0.45; ff += 0.01) {
      const x = st.foot[0] + (tx0 - st.foot[0]) * ff, z = st.foot[2] + (tz0 - st.foot[2]) * ff, y = lidarY + (ty0 - lidarY) * ff
      let clear = true
      for (let d = 0; d <= 4 && clear; d += 0.5) if (sampleHeight(hm, x + n.x * d, z + n.z * d) > y - 0.2 - d * 0.05) clear = false
      if (clear) break
    }
    const fx = st.foot[0] + (tx0 - st.foot[0]) * ff, fz = st.foot[2] + (tz0 - st.foot[2]) * ff
    const fy = lidarY + (ty0 - lidarY) * ff - 0.5
    cols.push({ s, foot: new THREE.Vector3(fx, fy, fz), top: new THREE.Vector3(tx0, ty0, tz0), n, out: new Array(OUT_BINS).fill(0) })
  })
  face.cols = cols
  face.length = s
  face.ready = true
  // The terrain is 2 m cells, so its slope bulges past the straight foot-to-top rock here and there.
  // Push the rock out where it does (checked with the beds' own bumps), then smooth up and along. Each bin
  // clears a whole bin either side, so the blend between two bins is clear too.
  const p = new THREE.Vector3()
  for (const c of cols) {
    for (let k = 0; k < OUT_BINS; k++) {
      let off = 0
      for (; off < 6; off += 0.1) {
        let clear = true
        for (let dk = -1; dk <= 1; dk += 0.125) {
          const f = THREE.MathUtils.clamp((k + dk) / (OUT_BINS - 1), 0, 1)
          p.copy(c.foot).lerp(c.top, f)
          const lo = p.y
          p.addScaledVector(c.n, off - 0.05)
          if (sampleHeight(hm, p.x, p.z) > lo - 0.15) { clear = false; break }
        }
        if (clear) break
      }
      c.out[k] = off
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    const prev = cols.map((c) => c.out.slice())
    cols.forEach((c, i) => {
      for (let k = 0; k < OUT_BINS; k++) {
        const nb = [prev[i][k], prev[i][Math.max(0, k - 1)], prev[i][Math.min(OUT_BINS - 1, k + 1)], prev[Math.max(0, i - 1)][k], prev[Math.min(cols.length - 1, i + 1)][k]]
        c.out[k] = Math.max(prev[i][k], nb.reduce((a, b) => a + b, 0) / nb.length)
      }
    })
  }
}

function outAt(c: FaceColumn, f: number) {
  const x = THREE.MathUtils.clamp(f, 0, 1) * (OUT_BINS - 1)
  const k = Math.min(OUT_BINS - 2, Math.floor(x))
  return THREE.MathUtils.lerp(c.out[k], c.out[k + 1], x - k)
}

const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3()

function columnAt(s: number) {
  const c = face.cols
  let i = 0
  while (i < c.length - 2 && c[i + 1].s < s) i++
  const t = THREE.MathUtils.clamp((s - c[i].s) / (c[i + 1].s - c[i].s || 1), 0, 1)
  return { a: c[i], b: c[i + 1], t }
}

/** The face's height (foot to top edge) at s, metres. */
export function faceHeight(s: number) {
  const { a, b, t } = columnAt(s)
  return THREE.MathUtils.lerp(a.top.y - a.foot.y, b.top.y - b.foot.y, t)
}

/** Out-of-the-wall direction at s (horizontal). */
export function faceNormal(s: number, out = new THREE.Vector3()) {
  const { a, b, t } = columnAt(s)
  return out.copy(a.n).lerp(b.n, t).normalize()
}

/** Along the bluff, horizontal: the climber's right when facing the wall. */
export function faceTangent(s: number, out = new THREE.Vector3()) {
  faceNormal(s, out)
  return out.set(out.z, 0, -out.x)
}

/** How far the rock sticks out at s, height y above the foot: a ledge at the bottom of each bed. */
export function bedBump(s: number, worldY: number) {
  const k = worldY / 1.05 + 0.35 * Math.sin(s * 0.045)
  const f = k - Math.floor(k)
  const bed = Math.floor(k)
  const ledge = 0.22 * Math.pow(1 - f, 4) * (0.6 + 0.4 * Math.sin(bed * 12.9898))
  return ledge + 0.06 * Math.sin(s * 1.7 + worldY * 0.9) + 0.04 * Math.sin(s * 0.43 - worldY * 2.3)
}

/** A point on the rock: s metres along, y metres up from the foot, `off` metres out from the surface. */
export function facePoint(s: number, y: number, off = 0, out = new THREE.Vector3()) {
  const { a, b, t } = columnAt(s)
  const foot = tmpA.copy(a.foot).lerp(b.foot, t)
  const top = tmpB.copy(a.top).lerp(b.top, t)
  const h = top.y - foot.y || 1
  const f = THREE.MathUtils.clamp(y / h, -0.2, 1.2)
  out.copy(foot).lerp(top, f)
  const n = a.n.clone().lerp(b.n, t).normalize()
  const push = THREE.MathUtils.lerp(outAt(a, f), outAt(b, f), t)
  return out.addScaledVector(n, push + bedBump(s, out.y) + off)
}

/** Metres along the foot line of the point on the bluff nearest (x, z). */
export function sAt(x: number, z: number) {
  let best = 0, bd = Infinity
  const c = face.cols
  for (let i = 0; i < c.length - 1; i++) {
    const ax = c[i].foot.x, az = c[i].foot.z, dx = c[i + 1].foot.x - ax, dz = c[i + 1].foot.z - az
    const l2 = dx * dx + dz * dz || 1
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1)
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t)
    if (d < bd) { bd = d; best = c[i].s + (c[i + 1].s - c[i].s) * t }
  }
  return best
}
