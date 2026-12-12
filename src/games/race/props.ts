/**
 * Dirt Rally's built pieces in the big south pasture: kicker ramps, washboard and rollers,
 * the bale wall on the outside of the right-hander and the old cattle gate. They are props
 * with their own colliders (the terrain stays as it is), there all the time like any farm
 * track, and the same shapes feed the physics (here) and the meshes (RaceView.tsx).
 */
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { GROUP_WORLD, groups } from '../../physics/colliders'
import { COURSES, drivenLine, type Feature } from './courses'

type Rapier = typeof RAPIER
type V3 = [number, number, number]
type P = [number, number]

/** A solid piece: a convex hull (ramps, humps) or a box (bales, posts, rails). */
export type Piece =
  | { kind: 'hull'; what: 'ramp' | 'hump'; points: V3[] }
  | { kind: 'box'; what: 'bale' | 'post' | 'rail'; at: V3; half: V3; yaw: number }

/** How wide the ramps and humps are across the track, metres. */
export const TRACK_WIDTH = 7
/** The jumps are wider than the track, so a wobbly line still lands on them. */
export const RAMP_WIDTH = 10

/** The nearest point on the driven line to (x, z) and the way the line runs there (unit vector). */
export function nearestOnLine(line: P[], x: number, z: number): { x: number; z: number; dx: number; dz: number; d: number } {
  let best = { x, z, dx: 0, dz: -1, d: Infinity }
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i]
    const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2))
    const px = ax + ex * t, pz = az + ez * t, d = Math.hypot(px - x, pz - z)
    if (d < best.d) { const l = Math.sqrt(l2); best = { x: px, z: pz, dx: ex / l, dz: ez / l, d } }
  }
  return best
}

/** How far the bale wall stands outside the middle of the track, metres. */
export const BALE_OFFSET = 8.5

/** Every solid piece of the rally track, in world space. */
export function rallyPieces(hm: Heightmap): Piece[] {
  const spec = COURSES.find((c) => c.id === 'rally')!
  const line = drivenLine(spec)
  const out: Piece[] = []
  const g = (x: number, z: number) => sampleHeight(hm, x, z)
  for (const feature of spec.features ?? []) {
    // Ramps and bumps sit square across the track where it really runs (the smoothed line).
    // A launch is placed as given and faces its own heading (0 = north, -z).
    const on = feature.kind === 'launch'
      ? { x: feature.x, z: feature.z, dx: -Math.sin(feature.heading ?? 0), dz: -Math.cos(feature.heading ?? 0) }
      : nearestOnLine(line, feature.x, feature.z)
    const f = feature.kind === 'bales' ? feature : { ...feature, x: on.x, z: on.z }
    const { dx, dz } = on
    const sx = -dz, sz = dx // across the track
    // A profile along the track (s from the start, height above ground), extruded across it.
    const hull = (what: 'ramp' | 'hump', s0: number, prof: [number, number][], width = TRACK_WIDTH) => {
      const pts: V3[] = []
      for (const [s, h] of prof) for (const w of [-width / 2, width / 2]) {
        const x = f.x + dx * (s0 + s) + sx * w, z = f.z + dz * (s0 + s) + sz * w
        const y = g(x, z)
        pts.push([x, y + h, z], [x, y - 0.35, z])
      }
      out.push({ kind: 'hull', what, points: pts })
    }
    if (f.kind === 'kicker') kicker(f, hull)
    else if (f.kind === 'launch') launch(f, hull)
    else if (f.kind === 'bumps') {
      const n = f.n ?? 4, len = f.len ?? 20, step = len / n, base = step * 0.9, h = f.h ?? 0.3
      for (let i = 0; i < n; i++) {
        const prof: [number, number][] = [[0, 0], [base * 0.25, h * 0.8], [base * 0.5, h], [base * 0.75, h * 0.8], [base, 0]]
        hull('hump', -len / 2 + i * step, prof)
      }
    } else if (f.kind === 'bales') {
      for (const [bx, bz] of f.pts ?? []) {
        const n = nearestOnLine(line, bx, bz)
        const k = BALE_OFFSET / (n.d || 1), x = n.x + (bx - n.x) * k, z = n.z + (bz - n.z) * k
        out.push({ kind: 'box', what: 'bale', at: [x, g(x, z) + 0.72, z], half: [0.75, 0.75, 0.62], yaw: Math.atan2(n.dx, n.dz) })
      }
    } else if (f.kind === 'cattle-gate') {
      const half = (f.len ?? 6) / 2
      for (const side of [-1, 1]) {
        const px = f.x + sx * half * side, pz = f.z + sz * half * side
        out.push({ kind: 'box', what: 'post', at: [px, g(px, pz) + 0.8, pz], half: [0.12, 0.8, 0.12], yaw: 0 })
        // The old fence carries on 12 m each side of the gateway.
        const fx = f.x + sx * (half + 6) * side, fz = f.z + sz * (half + 6) * side
        out.push({ kind: 'box', what: 'rail', at: [fx, g(fx, fz) + 0.55, fz], half: [0.05, 0.55, 6], yaw: Math.atan2(sx, sz) })
      }
    }
  }
  return out
}

function kicker(f: Feature, hull: (what: 'ramp', s0: number, prof: [number, number][], width?: number) => void) {
  const up = f.len ?? 8, h = f.h ?? 2, top = f.table ?? 0, down = f.down ?? h * 5
  // A table-top: a take-off face that steepens to the lip, a flat top and a long landing.
  // Fast, you fly the top and land on the down slope; slow, you roll over it. One convex hull.
  const total = up + top + down
  hull('ramp', -total / 2, [[0, 0], [up * 0.5, h * 0.4], [up, h], [up + top, h], [up + top + down, 0]], RAMP_WIDTH)
}

function launch(f: Feature, hull: (what: 'ramp', s0: number, prof: [number, number][], width?: number) => void) {
  const len = f.len ?? 30, h = f.h ?? 10, down = f.down ?? h * 2, width = f.width ?? RAMP_WIDTH
  // The face curves up, h * (s / len)^2, steepest at the lip: a hollow curve isn't convex, so it is 10 slabs.
  const n = 10, y = (s: number) => h * (s / len) ** 2
  for (let i = 0; i < n; i++) {
    const a = (len * i) / n, b = (len * (i + 1)) / n
    hull('ramp', 0, [[a, y(a)], [b, y(b)]], width)
  }
  // A short deck at the lip, then the long landing slope back to the ground.
  hull('ramp', len, [[0, h], [1.5, h], [1.5 + down, 0]], width)
}

/** Adds the rally pieces to a physics world as static colliders; returns a function that takes them out. */
export function buildRallyColliders(R: Rapier, world: RAPIER.World, hm: Heightmap): () => void {
  const body = world.createRigidBody(R.RigidBodyDesc.fixed())
  const grp = groups(GROUP_WORLD, 0xffff & ~GROUP_WORLD)
  for (const p of rallyPieces(hm)) {
    let desc: RAPIER.ColliderDesc | null
    if (p.kind === 'hull') desc = R.ColliderDesc.convexHull(new Float32Array(p.points.flat()))
    else {
      const [hx, hy, hz] = p.half
      desc = R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(...p.at).setRotation({ x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) })
    }
    if (desc) world.createCollider(desc.setCollisionGroups(grp).setFriction(0.9), body)
  }
  return () => world.removeRigidBody(body)
}
