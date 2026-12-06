/**
 * Following a course's line: the check bot (tools/check-race.ts) and Easy's drive help
 * (race.ts) both steer at a point a little way along it and ease off before bends.
 */
import { angleDiff, drivenLine, type CourseSpec } from './courses'

type P = [number, number]

/** The nearest point of the line to (x, z) between indices from..to. */
export function nearestIndex(line: P[], x: number, z: number, from = 0, to = line.length - 1) {
  let best = from, bd = Infinity
  for (let j = Math.max(0, from); j <= Math.min(line.length - 1, to); j++) {
    const d = Math.hypot(line[j][0] - x, line[j][1] - z)
    if (d < bd) { bd = d; best = j }
  }
  return best
}

/** Corner speed: how fast to take a bend that turns this much (radians) in the next stretch. */
export const cornerSpeed = (bend: number, top: number) => Math.min(top, bend > 1.2 ? 7 : bend > 0.7 ? 10 : bend > 0.35 ? 15 : top)

export function lookahead(line: P[], i: number, x: number, z: number, dist: number): { i: number; p: P } {
  // Advance i to the nearest point ahead, then walk `dist` along.
  while (i + 1 < line.length && Math.hypot(line[i + 1][0] - x, line[i + 1][1] - z) < Math.hypot(line[i][0] - x, line[i][1] - z) + 0.5) i++
  let left = dist, j = i, p: P = line[i]
  while (j + 1 < line.length) {
    const seg = Math.hypot(line[j + 1][0] - p[0], line[j + 1][1] - p[1])
    if (seg >= left) { const t = left / seg; p = [p[0] + (line[j + 1][0] - p[0]) * t, p[1] + (line[j + 1][1] - p[1]) * t]; break }
    left -= seg; p = line[j + 1]; j++
  }
  return { i, p }
}
/** How sharp the line turns over the next `span` metres from point i (radians). */
export function bendAhead(line: P[], i: number, span: number) {
  const h = (j: number) => Math.atan2(line[j + 1][0] - line[j][0], line[j + 1][1] - line[j][1])
  if (i + 1 >= line.length) return 0
  const h0 = h(i)
  let turn = 0, d = 0
  for (let j = i + 1; j + 1 < line.length && d < span; j++) {
    turn = Math.max(turn, Math.abs(angleDiff(h(j), h0)))
    d += Math.hypot(line[j + 1][0] - line[j][0], line[j + 1][1] - line[j][1])
  }
  return turn
}
/** The lap line repeated for each lap. */
export function fullLine(c: CourseSpec): P[] {
  const l = drivenLine(c)
  const out: P[] = [...l]
  for (let k = 1; k < (c.laps ?? 1); k++) out.push(...l.slice(1))
  // Every ~2 m, so "the nearest point ahead" is never far behind on a long straight.
  const dense: P[] = [out[0]]
  for (let i = 1; i < out.length; i++) {
    const [ax, az] = out[i - 1], [bx, bz] = out[i]
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2))
    for (let k = 1; k <= n; k++) dense.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n])
  }
  return dense
}

