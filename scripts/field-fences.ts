/**
 * Field fences from the sharp tree cover: every pasture inside the property is
 * fenced off from the woods, a few metres out from the tree line (the trees
 * along it are the hedgerow). Run after `npm run trees:sharp`.
 *
 *   npm run fences:fields
 *
 * Writes src/world/fieldFences.ts (layout.fences). The property line keeps its
 * own fence; gates and cattle guards are cut where roads cross (world/fences.ts),
 * and the lines are broken where they would cross a creek (water gaps).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { HeightmapMeta } from '../src/terrain/heightmap.ts'
import { CREEK_TREE_FLOW, layout, type Vec2 } from '../src/world/layout.ts'
import { distToPolyline, pointInPolygon } from '../src/world/geometry.ts'

const root = resolve(import.meta.dirname, '..')
const meta: HeightmapMeta = JSON.parse(readFileSync(resolve(root, 'public/terrain/meta.json'), 'utf8'))
const mos = JSON.parse(readFileSync(resolve(root, 'data/sharp-aerial-0.4m.json'), 'utf8'))
const TG = meta.treeGrid!
const trees = readFileSync(resolve(root, 'public/terrain/trees.bin'))

// 4 m working grid over the sharp mosaic.
const CELL = 4
const X0 = mos.x0, Z0 = mos.z0
const W = Math.floor((mos.width * mos.res) / CELL), H = Math.floor((mos.height * mos.res) / CELL)
const coverAt = (x: number, z: number) => {
  const c = Math.floor(((x + meta.sizeX / 2) / meta.sizeX) * TG), r = Math.floor(((z + meta.sizeZ / 2) / meta.sizeZ) * TG)
  return c < 0 || r < 0 || c >= TG || r >= TG ? 0 : trees[r * TG + c] / 255
}
const woods = new Uint8Array(W * H)
for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
  let s = 0
  for (let k = 0; k < 4; k++) s += coverAt(X0 + c * CELL + 1 + (k & 1) * 2, Z0 + r * CELL + 1 + (k >> 1) * 2)
  woods[r * W + c] = s / 4 > 0.5 ? 1 : 0
}
// Only real woods: hedgerow strips and clumps out in a pasture (under MIN_WOODS m²) stay unfenced.
const MIN_WOODS = 20000
const label = new Int32Array(W * H)
let next = 1
for (let i = 0; i < W * H; i++) {
  if (!woods[i] || label[i]) continue
  const stack = [i], cells: number[] = []
  label[i] = next
  while (stack.length) {
    const k = stack.pop()!
    cells.push(k)
    const r = Math.floor(k / W), c = k % W
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc
      if (rr < 0 || cc < 0 || rr >= H || cc >= W) continue
      const kk = rr * W + cc
      if (woods[kk] && !label[kk]) { label[kk] = next; stack.push(kk) }
    }
  }
  if (cells.length * CELL * CELL < MIN_WOODS) for (const k of cells) woods[k] = 0
  next++
}
// Close small gaps and soften: blur, then contour at a low level so the line sits out in the open.
let f = Float32Array.from(woods)
for (let pass = 0; pass < 2; pass++) {
  const g = new Float32Array(W * H)
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    let s = 0, n = 0
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = Math.min(H - 1, Math.max(0, r + dr)), cc = Math.min(W - 1, Math.max(0, c + dc))
      s += f[rr * W + cc]; n++
    }
    g[r * W + c] = s / n
  }
  f = g
}
const LEVEL = 0.2

// Marching squares -> segments -> chained polylines (cell-centre coordinates).
const P = (c: number, r: number): Vec2 => [X0 + (c + 0.5) * CELL, Z0 + (r + 0.5) * CELL]
const key = (p: Vec2) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`
const segs: [Vec2, Vec2][] = []
for (let r = 0; r < H - 1; r++) for (let c = 0; c < W - 1; c++) {
  const v = [f[r * W + c], f[r * W + c + 1], f[(r + 1) * W + c + 1], f[(r + 1) * W + c]]
  const corners = [P(c, r), P(c + 1, r), P(c + 1, r + 1), P(c, r + 1)]
  const pts: Vec2[] = []
  for (let e = 0; e < 4; e++) {
    const a = v[e], b = v[(e + 1) % 4]
    if ((a >= LEVEL) !== (b >= LEVEL)) {
      const t = (LEVEL - a) / (b - a), A = corners[e], B = corners[(e + 1) % 4]
      pts.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t])
    }
  }
  if (pts.length === 2) segs.push([pts[0], pts[1]])
  else if (pts.length === 4) { segs.push([pts[0], pts[1]]); segs.push([pts[2], pts[3]]) }
}
const ends = new Map<string, number[]>()
segs.forEach(([a, b], i) => { for (const p of [a, b]) ends.set(key(p), [...(ends.get(key(p)) ?? []), i]) })
const used = new Uint8Array(segs.length)
const lines: Vec2[][] = []
for (let i = 0; i < segs.length; i++) {
  if (used[i]) continue
  used[i] = 1
  const line: Vec2[] = [segs[i][0], segs[i][1]]
  for (const dir of [1, -1]) {
    for (;;) {
      const tip = dir === 1 ? line[line.length - 1] : line[0]
      const j = (ends.get(key(tip)) ?? []).find((k) => !used[k])
      if (j === undefined) break
      used[j] = 1
      const [a, b] = segs[j]
      const nxt = key(a) === key(tip) ? b : a
      if (dir === 1) line.push(nxt); else line.unshift(nxt)
    }
  }
  lines.push(line)
}

// Keep the parts that are fenceable: inside the property, off its line, out of the yard, off creeks and bluffs.
const creekSegs = layout.creeks.flatMap((cr) => cr.points.slice(0, -1).map((p, i) => ({ a: p, b: cr.points[i + 1], big: cr.flow[i] >= CREEK_TREE_FLOW })))
const boundaryLoop: Vec2[] = [...layout.boundary, layout.boundary[0]]
const ok = (p: Vec2) =>
  pointInPolygon(p, layout.boundary) &&
  distToPolyline(p, boundaryLoop) > 15 &&
  !layout.buildings.some((b) => Math.hypot(p[0] - b.position[0], p[1] - b.position[1]) < 45) &&
  !layout.ponds.some((pd) => Math.hypot((p[0] - pd.center[0]) / pd.radius[0], (p[1] - pd.center[1]) / pd.radius[1]) < 1.6) &&
  !creekSegs.some((s) => s.big && distToPolyline(p, [s.a, s.b]) < 8)
// Where a track runs along the tree line the fence steps aside (it would otherwise weave across it,
// gate after gate); where a track crosses the fence, the fence stays and gets a gate.
const alongTrack = (line: Vec2[], i: number) => {
  const a = line[Math.max(0, i - 2)], b = line[Math.min(line.length - 1, i + 2)]
  const fa = Math.atan2(b[1] - a[1], b[0] - a[0])
  const p = line[i]
  return layout.paths.some((path) => path.points.slice(0, -1).some((q, k) => {
    const r = path.points[k + 1]
    if (distToPolyline(p, [q, r]) > path.width / 2 + 6) return false
    const diff = Math.abs(Math.sin(Math.atan2(r[1] - q[1], r[0] - q[0]) - fa))
    return diff < 0.6
  }))
}
const pieces: Vec2[][] = []
for (const line of lines) {
  let cur: Vec2[] = []
  for (let i = 0; i < line.length; i++) {
    const p = line[i]
    if (ok(p) && !alongTrack(line, i)) cur.push(p)
    else { if (cur.length > 1) pieces.push(cur); cur = [] }
  }
  if (cur.length > 1) pieces.push(cur)
}

// Douglas-Peucker to fence-post straightness, then drop short bits.
function simplify(pts: Vec2[], tol: number): Vec2[] {
  if (pts.length < 3) return pts
  const [a, b] = [pts[0], pts[pts.length - 1]]
  let worst = 0, at = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToPolyline(pts[i], [a, b])
    if (d > worst) { worst = d; at = i }
  }
  return worst < tol ? [a, b] : [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)]
}
const len = (pts: Vec2[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0)
const MIN_RUN = 40
const fences = pieces
  .map((p) => simplify(p, 4).map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10] as Vec2))
  .filter((p) => len(p) >= MIN_RUN)
  // Little closed rings are clearings inside the woods, not pastures.
  .filter((p) => {
    const xs = p.map((q) => q[0]), zs = p.map((q) => q[1])
    return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) >= 45
  })
  .map((points, i) => ({ id: `field-${i + 1}`, points }))

writeFileSync(resolve(root, 'src/world/fieldFences.ts'),
  `// Generated by scripts/field-fences.ts: pasture fences a few metres out from the tree lines in the sharp aerial.\n` +
  `import type { Vec2 } from './layout'\n\n` +
  `export const FIELD_FENCES: { id: string; points: Vec2[] }[] = [\n${fences.map((f) => `  ${JSON.stringify(f)},`).join('\n')}\n]\n`)
console.log(`Wrote ${fences.length} field fences, ${Math.round(fences.reduce((s, f) => s + len(f.points), 0))} m in all`)
