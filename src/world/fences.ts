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
  /** 'opening': a plain gap in the roadside fence where a drive meets the county road. */
  kind: 'gate' | 'cattleGuard' | 'opening'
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

/** Resample a polyline every `step` metres. */
function resample(points: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [points[0]]
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]]
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  return out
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

/** Roadside fences stand this far (m) from the county road's centre line. */
export const ROADSIDE_OFFSET = 5.5
/** Field gates along the roadside fences, by arc length (m) along the county road and side (+1 = left). */
const ROADSIDE_GATES: [number, 1 | -1][] = [[260, 1], [520, -1], [900, 1], [1250, -1], [1600, 1], [1900, -1]]

/** Distance from p to the closest point on a closed polygon's edges. */
function distToRing(p: Vec2, ring: Vec2[]) {
  let best = Infinity
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1]
    const vx = b[0] - a[0], vz = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / (vx * vx + vz * vz || 1)))
    best = Math.min(best, Math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vz * t))
  }
  return best
}

/**
 * Barbed-wire fences down both sides of the county road, ROADSIDE_OFFSET off its centre line.
 * They stop where the property-line fence already runs alongside, at the map edge, and where a
 * drive or track joins the road (those openings are returned too).
 */
function roadsideFences(): { lines: Vec2[][]; openings: Gap[] } {
  const road = layout.paths.find((p) => p.id === 'county-road')
  if (!road) return { lines: [], openings: [] }
  const pts = resample(road.points, 3)
  const ring = closed(layout.boundary)
  const roadCum = lengths(pts)
  // Where other paths join the road: their end points within reach of it.
  const joins: { d: number; width: number; angle: number }[] = []
  for (const p of layout.paths) {
    if (p === road) continue
    for (const end of [p.points[0], p.points[p.points.length - 1]]) {
      let best = Infinity, bestD = 0
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1]
        const vx = b[0] - a[0], vz = b[1] - a[1]
        const t = Math.max(0, Math.min(1, ((end[0] - a[0]) * vx + (end[1] - a[1]) * vz) / (vx * vx + vz * vz || 1)))
        const dd = Math.hypot(end[0] - a[0] - vx * t, end[1] - a[1] - vz * t)
        if (dd < best) { best = dd; bestD = roadCum[i] + (roadCum[i + 1] - roadCum[i]) * t }
      }
      if (best < ROADSIDE_OFFSET + 8) joins.push({ d: bestD, width: p.width + (p.kind === 'gravel' ? 10 : 5), angle: 0 })
    }
  }
  const lines: Vec2[][] = []
  const openings: Gap[] = []
  for (const side of [1, -1] as const) {
    const off: Vec2[] = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      return [p[0] + (-(b[1] - a[1]) / len) * ROADSIDE_OFFSET * side, p[1] + ((b[0] - a[0]) / len) * ROADSIDE_OFFSET * side]
    })
    let cur: Vec2[] = []
    const flush = () => { if (cur.length > 3) lines.push(cur); cur = [] }
    for (let i = 0; i < off.length; i++) {
      const p = off[i], d = roadCum[i]
      const join = joins.find((j) => Math.abs(d - j.d) < j.width / 2)
      const skip = Math.abs(p[0]) > 1190 || Math.abs(p[1]) > 1190 || distToRing(p, ring) < 9 || !!join
      if (skip) {
        if (join && cur.length) {
          const a = Math.atan2(p[1] - cur[cur.length - 1][1], p[0] - cur[cur.length - 1][0])
          const c = pointAt(off, roadCum, join.d).p
          if (!openings.some((o) => Math.hypot(o.at[0] - c[0], o.at[1] - c[1]) < 2)) openings.push({ at: c, angle: a, width: join.width, kind: 'opening', roadAngle: a + Math.PI / 2 })
        }
        flush()
        continue
      }
      cur.push(p)
    }
    flush()
  }
  return { lines, openings }
}

/** Arc-length cuts for the hand-placed roadside field gates on one roadside line. */
function roadsideGates(line: Vec2[]): number[] {
  const road = layout.paths.find((p) => p.id === 'county-road')!
  const pts = resample(road.points, 3)
  const cum = lengths(pts)
  const out: number[] = []
  const lineCum = lengths(line)
  for (const [d, side] of ROADSIDE_GATES) {
    if (d > cum[cum.length - 1]) continue
    const { p, angle } = pointAt(pts, cum, d)
    const target: Vec2 = [p[0] - Math.sin(angle) * ROADSIDE_OFFSET * side, p[1] + Math.cos(angle) * ROADSIDE_OFFSET * side]
    // Closest vertex of this line to the gate spot.
    let best = Infinity, at = -1
    line.forEach((q, i) => { const dd = Math.hypot(q[0] - target[0], q[1] - target[1]); if (dd < best) { best = dd; at = i } })
    if (best < 2 && lineCum[at] > 6 && lineCum[lineCum.length - 1] - lineCum[at] > 6) out.push(lineCum[at])
  }
  return out
}

let cache: FenceLayout | null = null

export function fenceLayout(): FenceLayout {
  if (cache) return cache
  const roadside = roadsideFences()
  const lines: Vec2[][] = [closed(layout.boundary), ...layout.fences.flatMap((f) => clipToBoundary(f.points)), ...roadside.lines]
  const runs: Vec2[][] = []
  const gaps: Gap[] = [...roadside.openings]
  const braces: FenceLayout['braces'] = []

  for (const line of lines) {
    const cum = lengths(line)
    const total = cum[cum.length - 1]
    // Gaps where any road or track crosses this fence.
    const cuts: { d0: number; d1: number }[] = []
    const isRoadside = roadside.lines.includes(line)
    if (isRoadside) {
      for (const d of roadsideGates(line)) {
        const { p, angle } = pointAt(line, cum, d)
        cuts.push({ d0: d - 2.5, d1: d + 2.5 })
        gaps.push({ at: p, angle, width: 5, kind: 'gate', roadAngle: angle + Math.PI / 2 })
      }
    }
    for (const path of layout.paths) {
      if (isRoadside && path.id === 'county-road') continue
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
