/**
 * The climbing bluff, stretched for drama (Ivan, 2026-12-06: "stretch for drama"). It is the rock band
 * in the woods north of the east pasture, off the farm (Ivan moved the game there 2026-12-07 so the
 * west bluff and the views from the farm stay true). The real rock is a 5-10 m limestone ledge; the
 * climbing game wants 15-30 m. The bluff line itself never moves: the
 * ground on the hill side of the top edge is raised by (STRETCH - 1) x the real face height and blends
 * back to the survey height over FADE metres uphill. The foot of the bluff, the hollow below and the
 * hollow are untouched. The Notch (the low dip in the wall) only gets NOTCH_STRETCH, so it stays the
 * easy way up and down.
 *
 * Raised only while a climb is on (Ivan, 2026-12-07: the open world keeps the real bluff). stretchBluffs
 * gets it ready once (App.tsx, and every tool that builds the world); setStretched raises and lowers it
 * in place, trees on top going with it; the climbing games call it, behind a screen fade. Data: src/world/bluffFaces.json (scripts/bluff-faces.ts, 1 m lidar).
 */
import type { Heightmap } from '../terrain/heightmap'
import { treeSpots, type TreeSpot } from '../scene/Trees'
import { bluffRocks } from '../scene/Bluffs'
import faces from './bluffFaces.json'
import * as THREE from 'three'
import { create } from 'zustand'

export const STRETCH = 3
export const NOTCH = { x: 512.7, z: 17, radius: 14, stretch: 2.2 }
/** Metres uphill over which the raise blends back to the real ground. */
export const FADE = 130
/** Metres at each end of the bluff over which the raise tapers to nothing. */
const END_TAPER = 45

export interface FaceStation {
  x: number; z: number
  /** Out of the hill (the way the face looks), horizontal unit vector. */
  nx: number; nz: number
  foot: [number, number, number]
  top: [number, number, number]
  /** Real face height (lidar), metres. */
  height: number
}
export const CLIMB_FACE: FaceStation[] = (faces.faces[0].stations as unknown as FaceStation[])

const smooth = (t: number) => t * t * (3 - 2 * t)

/** Metres along the top edge at each station, and the edge's length. */
const ALONG: number[] = [0]
for (let i = 1; i < CLIMB_FACE.length; i++) ALONG.push(ALONG[i - 1] + Math.hypot(CLIMB_FACE[i].top[0] - CLIMB_FACE[i - 1].top[0], CLIMB_FACE[i].top[2] - CLIMB_FACE[i - 1].top[2]))
const TOTAL = ALONG[ALONG.length - 1]

/** How much the top edge is raised at each station: (stretch - 1) x real height, tapered at the ends and in the Notch. */
const RAISE: number[] = (() => {
  const st = CLIMB_FACE
  return st.map((s, i) => {
    const end = smooth(Math.min(1, Math.min(ALONG[i], TOTAL - ALONG[i]) / END_TAPER))
    const dn = Math.hypot(s.x - NOTCH.x, s.z - NOTCH.z)
    const notch = smooth(Math.min(1, Math.max(0, (dn - NOTCH.radius * 0.5) / (NOTCH.radius * 0.5))))
    const k = NOTCH.stretch + (STRETCH - NOTCH.stretch) * notch
    return (k - 1) * s.height * end
  })
})()

export interface EdgeHit {
  /** Horizontal distance to the top edge line, metres. */
  dist: number
  /** Signed: > 0 out in front of the edge (over the face and below), < 0 behind it on the hill. */
  side: number
  /** Raise at the nearest point of the edge, metres. */
  raise: number
  /** Index and fraction of the nearest segment. */
  i: number; t: number
}

/** Nearest point on the top edge of the climbing bluff. */
export function nearestEdge(x: number, z: number): EdgeHit {
  const st = CLIMB_FACE
  let best: EdgeHit = { dist: Infinity, side: 0, raise: 0, i: 0, t: 0 }
  for (let i = 0; i < st.length - 1; i++) {
    const ax = st[i].top[0], az = st[i].top[2], bx = st[i + 1].top[0], bz = st[i + 1].top[2]
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2))
    const qx = ax + dx * t, qz = az + dz * t
    const d = Math.hypot(x - qx, z - qz)
    if (d < best.dist) {
      const nx = st[i].nx * (1 - t) + st[i + 1].nx * t, nz = st[i].nz * (1 - t) + st[i + 1].nz * t
      best = { dist: d, side: (x - qx) * nx + (z - qz) * nz, raise: RAISE[i] * (1 - t) + RAISE[i + 1] * t, i, t }
    }
  }
  return best
}

/**
 * How much the stretch raises the ground at (x, z), from the edge line (no heightmap needed).
 * The most any one stretch of the edge asks for, so the field has no seams where the nearest
 * point jumps from one part of a bending edge to another; nothing in front of the nearest edge.
 */
export function raiseAt(x: number, z: number): number {
  const near = nearestEdge(x, z)
  if (near.dist > FADE || near.side > 0.5) return 0
  const st = CLIMB_FACE
  let most = 0
  for (let i = 0; i < st.length - 1; i++) {
    const ax = st[i].top[0], az = st[i].top[2], bx = st[i + 1].top[0], bz = st[i + 1].top[2]
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1
    const raw = ((x - ax) * dx + (z - az) * dz) / l2
    const t = Math.min(1, Math.max(0, raw))
    const qx = ax + dx * t, qz = az + dz * t
    const d = Math.hypot(x - qx, z - qz)
    if (d > FADE) continue
    // Toward the ends of the bluff, and past them, the raise dies away (measured along this part's own line).
    const along = ALONG[i] + raw * (ALONG[i + 1] - ALONG[i])
    const endF = smooth(Math.min(1, Math.max(0, Math.min(along, TOTAL - along) / END_TAPER)))
    if (endF <= 0) continue
    const nx = st[i].nx * (1 - t) + st[i + 1].nx * t, nz = st[i].nz * (1 - t) + st[i + 1].nz * t
    const side = (x - qx) * nx + (z - qz) * nz
    // Behind this part of the edge: full; 0.5 m out in front: none.
    const behind = side <= -1 ? 1 : side >= 0.5 ? 0 : smooth((0.5 - side) / 1.5)
    const fade = d <= 1 ? 1 : 1 - smooth(Math.min(1, (d - 1) / (FADE - 1)))
    most = Math.max(most, (RAISE[i] * (1 - t) + RAISE[i + 1] * t) * fade * behind * endF)
  }
  return most
}

/** Near the new wall: between the foot and the top edge, or within `margin` of either. Trees and rocks there are cleared. */
export function inWall(x: number, z: number, margin = 3) {
  const e = nearestEdge(x, z)
  if (e.dist > 30) return false
  const s0 = CLIMB_FACE[e.i], s1 = CLIMB_FACE[Math.min(e.i + 1, CLIMB_FACE.length - 1)]
  const fx = s0.foot[0] * (1 - e.t) + s1.foot[0] * e.t, fz = s0.foot[2] * (1 - e.t) + s1.foot[2] * e.t
  const tx = s0.top[0] * (1 - e.t) + s1.top[0] * e.t, tz = s0.top[2] * (1 - e.t) + s1.top[2] * e.t
  const dx = fx - tx, dz = fz - tz, l2 = dx * dx + dz * dz || 1
  const u = Math.min(1, Math.max(0, ((x - tx) * dx + (z - tz) * dz) / l2))
  return Math.hypot(x - (tx + dx * u), z - (tz + dz * u)) < margin
}

/** The bounding box of every ground cell the stretch can touch. */
export function stretchBounds() {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const s of CLIMB_FACE) {
    minX = Math.min(minX, s.top[0], s.foot[0]); maxX = Math.max(maxX, s.top[0], s.foot[0])
    minZ = Math.min(minZ, s.top[2], s.foot[2]); maxZ = Math.max(maxZ, s.top[2], s.foot[2])
  }
  return { minX: minX - FADE - 4, maxX: maxX + FADE + 4, minZ: minZ - FADE - 4, maxZ: maxZ + FADE + 4 }
}

/** Whether the climbing bluff is raised right now; `version` bumps on every change (terrain, physics and
 *  forest rebuild what the raise touches). Raised only while a climb is on (Ivan, 2026-12-07). */
export const useStretch = create<{ on: boolean; version: number }>(() => ({ on: false, version: 0 }))

interface Prepared {
  /** Ground cells the raise touches and how much each goes up. */
  cells: Int32Array
  raise: Float32Array
  saved: Float32Array
  /** Trees behind the edge (lifted with the ground) and in the new wall (hidden while raised). */
  lift: { t: TreeSpot; dy: number }[]
  wall: TreeSpot[]
  on: boolean
}
const prepared = new WeakMap<Heightmap, Prepared>()

/**
 * Get the climbing bluff's raise ready (once per heightmap), without raising anything: the open world
 * keeps the survey ground. Rocks that would stick out of the wall go deep underground for good (they keep
 * their place in the list: Bluffs.tsx picks each rock's kit model by its index). Call after the forest and
 * the bluff rocks are scattered (App.tsx, and every tool that builds the world). setStretched raises it.
 */
export function stretchBluffs(hm: Heightmap): number {
  if (prepared.has(hm)) return 0
  const { width, depth, sizeX, sizeZ } = hm.meta
  const cx = sizeX / (width - 1), cz = sizeZ / (depth - 1)
  const b = stretchBounds()
  const j0 = Math.max(0, Math.floor((b.minX + sizeX / 2) / cx)), j1 = Math.min(width - 1, Math.ceil((b.maxX + sizeX / 2) / cx))
  const i0 = Math.max(0, Math.floor((b.minZ + sizeZ / 2) / cz)), i1 = Math.min(depth - 1, Math.ceil((b.maxZ + sizeZ / 2) / cz))
  const cells: number[] = [], raise: number[] = []
  let most = 0
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const r = raiseAt(-sizeX / 2 + j * cx, -sizeZ / 2 + i * cz)
    if (r > 0) { cells.push(i * width + j); raise.push(r); most = Math.max(most, r) }
  }
  const lift: Prepared['lift'] = [], wall: TreeSpot[] = []
  for (const t of treeSpots(hm)) {
    if (t.x < b.minX || t.x > b.maxX || t.z < b.minZ || t.z > b.maxZ) continue
    if (inWall(t.x, t.z, 3.5)) { wall.push(t); continue }
    const r = raiseAt(t.x, t.z)
    if (r > 0) lift.push({ t, dy: r })
  }
  const rocks = bluffRocks(hm)
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3()
  for (let k = rocks.matrices.length - 1; k >= 0; k--) {
    rocks.matrices[k].decompose(p, q, sc)
    if (p.x < b.minX || p.x > b.maxX || p.z < b.minZ || p.z > b.maxZ) continue
    if (inWall(p.x, p.z, 2.5)) rocks.matrices[k].compose(p.set(p.x, -500, p.z), q, sc.setScalar(0.01))
  }
  prepared.set(hm, { cells: Int32Array.from(cells), raise: Float32Array.from(raise), saved: new Float32Array(cells.length), lift, wall, on: false })
  return most
}

/**
 * Raise (on) or lower the climbing bluff: the ground behind its edge, the trees on it (the ones in the
 * new wall hide). The heightmap is changed in place, so everything that samples it follows; the terrain
 * mesh, the physics ground and the forest rebuild on useStretch's version. Returns false if nothing changed.
 */
export function setStretched(hm: Heightmap, on: boolean): boolean {
  const pr = prepared.get(hm)
  if (!pr || pr.on === on) return false
  const sgn = on ? 1 : -1
  // Up: keep the ground as it was, so coming down puts back exactly that.
  if (on) for (let k = 0; k < pr.cells.length; k++) { pr.saved[k] = hm.heights[pr.cells[k]]; hm.heights[pr.cells[k]] += pr.raise[k] }
  else for (let k = 0; k < pr.cells.length; k++) hm.heights[pr.cells[k]] = pr.saved[k]
  for (const { t, dy } of pr.lift) t.y += sgn * dy
  for (const t of pr.wall) t.hidden = on
  pr.on = on
  useStretch.setState((s) => ({ on, version: s.version + 1 }))
  return true
}

/** Is (x, z) on ground the raise touches (so a body there moves with it)? */
export const stretchedAt = (x: number, z: number) => raiseAt(x, z)
