import type { Field, Vec2 } from './layout'

/** Distance from point p to the segment a-b, plus the parameter t along it. */
export function distToSegment(p: Vec2, a: Vec2, b: Vec2): { dist: number; t: number } {
  const abx = b[0] - a[0]
  const abz = b[1] - a[1]
  const len2 = abx * abx + abz * abz || 1e-9
  let t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * abz) / len2
  t = Math.max(0, Math.min(1, t))
  const dx = p[0] - (a[0] + abx * t)
  const dz = p[1] - (a[1] + abz * t)
  return { dist: Math.hypot(dx, dz), t }
}

export function distToPolyline(p: Vec2, pts: Vec2[]): number {
  let best = Infinity
  for (let i = 0; i < pts.length - 1; i++) {
    best = Math.min(best, distToSegment(p, pts[i], pts[i + 1]).dist)
  }
  return best
}

export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]
    const [xj, zj] = poly[j]
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

/** Convert a world point into a field's local frame (origin at centre, unrotated). */
export function toFieldLocal(p: Vec2, f: Field): Vec2 {
  const dx = p[0] - f.center[0]
  const dz = p[1] - f.center[1]
  const c = Math.cos(-f.rotation)
  const s = Math.sin(-f.rotation)
  return [dx * c - dz * s, dx * s + dz * c]
}

export function fieldLocalToWorld(l: Vec2, f: Field): Vec2 {
  const c = Math.cos(f.rotation)
  const s = Math.sin(f.rotation)
  return [f.center[0] + l[0] * c - l[1] * s, f.center[1] + l[0] * s + l[1] * c]
}

/** Signed distance outside a field (negative inside): its traced outline if it has one, else its rectangle. */
export function fieldDistance(p: Vec2, f: Field): number {
  if (f.outline) {
    const d = distToPolyline(p, [...f.outline, f.outline[0]])
    return pointInPolygon(p, f.outline) ? -d : d
  }
  const [lx, lz] = toFieldLocal(p, f)
  const qx = Math.abs(lx) - f.size[0] / 2
  const qz = Math.abs(lz) - f.size[1] / 2
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qz, 0))
  return outside + Math.min(Math.max(qx, qz), 0)
}

/** World-space box around a field (its outline, or its rotated rectangle). */
export function fieldBounds(f: Field): { minX: number; maxX: number; minZ: number; maxZ: number } {
  if (f.outline) return polygonBounds(f.outline)
  const hx = f.size[0] / 2, hz = f.size[1] / 2
  return polygonBounds(([[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]] as Vec2[]).map((c) => fieldLocalToWorld(c, f)))
}

/** A random point at least `margin` metres inside a field (its outline if it has one), or null after 200 tries. */
export function randomInField(f: Field, rand: () => number, margin = 0): Vec2 | null {
  const b = fieldBounds(f)
  for (let i = 0; i < 200; i++) {
    const p: Vec2 = [b.minX + rand() * (b.maxX - b.minX), b.minZ + rand() * (b.maxZ - b.minZ)]
    if (fieldDistance(p, f) <= -margin) return p
  }
  return null
}

export function polygonBounds(poly: Vec2[]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const [x, z] of poly) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x)
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z)
  }
  return { minX, maxX, minZ, maxZ }
}

/** Small deterministic PRNG so scatter (trees, crops) is stable between reloads. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1)
  return t * t * (3 - 2 * t)
}
