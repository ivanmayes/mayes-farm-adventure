/**
 * Where the fences run and where they open.
 *
 * Fences follow the property line plus the cross fences in layout.fences
 * (clipped to the property). Wherever a road or track crosses a fence, the
 * fence stops: gravel roads get a cattle guard, farm tracks a pipe gate.
 * Pure data, no three.js, so physics and tests can use it too.
 */
import { layout, type Vec2 } from './layout'
import { pointInPolygon } from './geometry'

export interface Gap {
  at: Vec2
  /** Direction along the fence (radians, atan2(dz, dx)). */
  angle: number
  width: number
  kind: 'gate' | 'cattleGuard'
  /** Direction of the road through the gap (radians). */
  roadAngle: number
}

export interface FenceLayout {
  /** Continuous stretches of fence between gaps. */
  runs: Vec2[][]
  gaps: Gap[]
  /** Points that get a braced wooden corner post (sharp turns and gap ends). */
  braces: { at: Vec2; angle: number }[]
}

const closed = (pts: Vec2[]) => {
  const a = pts[0], b = pts[pts.length - 1]
  return a[0] === b[0] && a[1] === b[1] ? pts : [...pts, a]
}

function segIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2): { t: number; u: number } | null {
  const den = (a[0] - b[0]) * (c[1] - d[1]) - (a[1] - b[1]) * (c[0] - d[0])
  if (Math.abs(den) < 1e-9) return null
  const t = ((a[0] - c[0]) * (c[1] - d[1]) - (a[1] - c[1]) * (c[0] - d[0])) / den
  const u = -((a[0] - b[0]) * (a[1] - c[1]) - (a[1] - b[1]) * (a[0] - c[0])) / den
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null
}

/** Parts of a straight-ish polyline that lie inside the property, pulled in by `inset` metres. */
function clipToBoundary(line: Vec2[], inset = 1): Vec2[][] {
  const poly = closed(layout.boundary)
  const out: Vec2[][] = []
  let cur: Vec2[] = []
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const cuts = [0, 1]
    for (let k = 0; k < poly.length - 1; k++) {
      const hit = segIntersect(a, b, poly[k], poly[k + 1])
      if (hit) cuts.push(hit.t)
    }
    cuts.sort((x, y) => x - y)
    for (let k = 0; k < cuts.length - 1; k++) {
      const t0 = cuts[k], t1 = cuts[k + 1]
      const mid: Vec2 = [a[0] + (b[0] - a[0]) * (t0 + t1) / 2, a[1] + (b[1] - a[1]) * (t0 + t1) / 2]
      const at = (t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
      if (pointInPolygon(mid, layout.boundary)) {
        const d = inset / len
        if (!cur.length) cur.push(at(Math.min(t0 + (t0 > 0 ? d : 0), t1)))
        cur.push(at(Math.max(t1 - (t1 < 1 ? d : 0), t0)))
      } else if (cur.length) {
        out.push(cur)
        cur = []
      }
    }
  }
  if (cur.length > 1) out.push(cur)
  return out.filter((r) => r.length > 1)
}

/** Cumulative length at each vertex. */
const lengths = (pts: Vec2[]) => {
  const s = [0]
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  return s
}

/** Point and direction at arc length `d`. */
function pointAt(pts: Vec2[], cum: number[], d: number): { p: Vec2; angle: number } {
  let i = 1
  while (i < pts.length - 1 && cum[i] < d) i++
  const a = pts[i - 1], b = pts[i]
  const t = (d - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1])
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], angle: Math.atan2(b[1] - a[1], b[0] - a[0]) }
}

/** The part of a polyline between two arc lengths. */
function slice(pts: Vec2[], cum: number[], d0: number, d1: number): Vec2[] {
  const out: Vec2[] = [pointAt(pts, cum, d0).p]
  for (let i = 0; i < pts.length; i++) if (cum[i] > d0 && cum[i] < d1) out.push(pts[i])
  out.push(pointAt(pts, cum, d1).p)
  return out
}

let cache: FenceLayout | null = null

export function fenceLayout(): FenceLayout {
  if (cache) return cache
  const lines: Vec2[][] = [closed(layout.boundary), ...layout.fences.flatMap((f) => clipToBoundary(f.points))]
  const runs: Vec2[][] = []
  const gaps: Gap[] = []
  const braces: FenceLayout['braces'] = []

  for (const line of lines) {
    const cum = lengths(line)
    const total = cum[cum.length - 1]
    // Gaps where any road or track crosses this fence.
    const cuts: { d0: number; d1: number }[] = []
    for (const path of layout.paths) {
      for (let i = 0; i < line.length - 1; i++) {
        for (let k = 0; k < path.points.length - 1; k++) {
          const hit = segIntersect(line[i], line[i + 1], path.points[k], path.points[k + 1])
          if (!hit) continue
          const d = cum[i] + (cum[i + 1] - cum[i]) * hit.t
          const road = path.kind === 'gravel' || path.kind === 'paved'
          const fence = pointAt(line, cum, d)
          const pa = path.points[k], pb = path.points[k + 1]
          const roadAngle = Math.atan2(pb[1] - pa[1], pb[0] - pa[0])
          // Opening measured along the fence: wider when the road crosses at a slant.
          const slant = Math.max(0.5, Math.abs(Math.sin(roadAngle - fence.angle)))
          const width = road ? (path.width + 1.5) / slant : Math.max(4.9, (path.width + 1) / slant)
          cuts.push({ d0: d - width / 2, d1: d + width / 2 })
          gaps.push({ at: fence.p, angle: fence.angle, width, kind: road ? 'cattleGuard' : 'gate', roadAngle })
        }
      }
    }
    cuts.sort((a, b) => a.d0 - b.d0)
    const own: Vec2[][] = []
    let start = 0
    for (const c of cuts) {
      if (c.d0 > start + 1) own.push(slice(line, cum, start, c.d0))
      start = Math.max(start, c.d1)
    }
    if (total > start + 1) own.push(slice(line, cum, start, total))
    // The property line is a loop: its last and first stretches meet at the start vertex.
    if (line === lines[0] && own.length > 1 && cuts.length && cuts[0].d0 > 1 && total - cuts[cuts.length - 1].d1 > 1) {
      const first = own.shift()!
      own.push([...own.pop()!, ...first.slice(1)])
    }
    runs.push(...own)
    // Braced posts at sharp corners.
    for (let i = 1; i < line.length - 1; i++) {
      const a = Math.atan2(line[i][1] - line[i - 1][1], line[i][0] - line[i - 1][0])
      const b = Math.atan2(line[i + 1][1] - line[i][1], line[i + 1][0] - line[i][0])
      let turn = Math.abs(b - a)
      if (turn > Math.PI) turn = 2 * Math.PI - turn
      if (turn > 0.35 && !cuts.some((c) => cum[i] > c.d0 - 3 && cum[i] < c.d1 + 3)) braces.push({ at: line[i], angle: a })
    }
  }
  // Gap ends get braced posts too (that's what the gate hangs on).
  for (const g of gaps) {
    for (const s of [-1, 1]) {
      braces.push({ at: [g.at[0] + Math.cos(g.angle) * (g.width / 2) * s, g.at[1] + Math.sin(g.angle) * (g.width / 2) * s], angle: g.angle })
    }
  }
  cache = { runs, gaps, braces }
  return cache
}
