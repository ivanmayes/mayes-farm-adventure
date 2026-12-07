import { sampleHeight, slopeDegrees, type Heightmap } from '../../terrain/heightmap'
import { waterLevelAt } from '../../world/water'
import { roadField, EDGE_IN, EDGE_OUT } from '../../world/roads'
import { nav, trackedTarget } from './nav'
import { registerGameState } from '../../debug/testHooks'

/**
 * The route line to the tracked target: a walkable path that prefers roads and
 * lanes, crosses creeks at the fords, and goes around bluffs and ponds.
 * A* on a coarse cost grid, planned again only when the target changes or the
 * player wanders off the line, so it costs nothing most frames.
 */

const CELL = 6 // metres
const BLOCKED = 255

interface Grid {
  hm: Heightmap
  cols: number
  rows: number
  x0: number
  z0: number
  /** Cost to step into a cell, x10 (10 = open pasture), BLOCKED = no way. */
  cost: Uint8Array
}

let grid: Grid | null = null
let building: { hm: Heightmap; steps: Generator<void, Grid> } | null = null

function finishGrid(hm: Heightmap): Grid {
  if (building?.hm !== hm) building = { hm, steps: buildGrid(hm) }
  let r = building.steps.next()
  while (!r.done) r = building.steps.next()
  building = null
  return r.value
}

/** Builds the route grid in small slices between frames, so the first route doesn't hitch. */
export function prewarmRoutes(hm: Heightmap) {
  if (grid?.hm === hm) return
  if (building?.hm !== hm) building = { hm, steps: buildGrid(hm) }
  const slice = () => {
    if (grid?.hm === hm || building?.hm !== hm) return
    const end = performance.now() + 8
    let r = building.steps.next()
    while (!r.done && performance.now() < end) r = building.steps.next()
    if (r.done) { grid = r.value; building = null; return }
    setTimeout(slice, 0)
  }
  setTimeout(slice, 0)
}

function* buildGrid(hm: Heightmap): Generator<void, Grid> {
  const cols = Math.floor(hm.meta.sizeX / CELL), rows = Math.floor(hm.meta.sizeZ / CELL)
  const x0 = -hm.meta.sizeX / 2 + CELL / 2, z0 = -hm.meta.sizeZ / 2 + CELL / 2
  const cost = new Uint8Array(cols * rows)
  const rf = roadField(hm)
  const roadEdge = Math.round((EDGE_IN / (EDGE_IN + EDGE_OUT)) * 255) // signed distance 0 = the road's edge
  for (let r = 0; r < rows; r++) {
    if ((r & 7) === 7) yield
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * CELL, z = z0 + r * CELL
      let k = 10
      const deep = waterLevelAt(x, z) - sampleHeight(hm, x, z)
      if (deep > 1.6) k = BLOCKED // ponds
      else if (deep > 0.35) k = 160 // the creek away from a ford: wade only if there's no other way
      else {
        const s = slopeDegrees(hm, x, z, 4)
        if (s > 34) k = BLOCKED // bluffs
        else if (s > 24) k = 60
        else if (s > 16) k = 18
        const fx = Math.round(x - rf.x0), fz = Math.round(z - rf.z0)
        if (fx >= 0 && fz >= 0 && fx < rf.width && fz < rf.depth) {
          const i = (fz * rf.width + fx) * 4
          if (rf.data[i] <= roadEdge || rf.data[i + 1] <= roadEdge) k = Math.min(k, 4)
          else if (rf.data[i + 2] < 120) k = Math.min(k, 6)
        }
      }
      cost[r * cols + c] = k
    }
  }
  return { hm, cols, rows, x0, z0, cost }
}

/** Min-heap of cell indices keyed by f. */
class Heap {
  private ids: number[] = []
  private keys: number[] = []
  get size() { return this.ids.length }
  push(id: number, key: number) {
    const ids = this.ids, keys = this.keys
    let i = ids.length
    ids.push(id); keys.push(key)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (keys[p] <= key) break
      ids[i] = ids[p]; keys[i] = keys[p]; i = p
    }
    ids[i] = id; keys[i] = key
  }
  pop(): number {
    const ids = this.ids, keys = this.keys
    const top = ids[0]
    const id = ids.pop()!, key = keys.pop()!
    const n = ids.length
    if (n) {
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        if (l >= n) break
        const m = l + 1 < n && keys[l + 1] < keys[l] ? l + 1 : l
        if (keys[m] >= key) break
        ids[i] = ids[m]; keys[i] = keys[m]; i = m
      }
      ids[i] = id; keys[i] = key
    }
    return top
  }
}

const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const

function nearestOpen(g: Grid, c: number, r: number): number {
  for (let rad = 0; rad < 12; rad++) {
    for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
      if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue
      const cc = c + dc, rr = r + dr
      if (cc < 0 || rr < 0 || cc >= g.cols || rr >= g.rows) continue
      if (g.cost[rr * g.cols + cc] !== BLOCKED) return rr * g.cols + cc
    }
  }
  return -1
}

/** A* from (ax, az) to (bx, bz); world points, start to end. */
export function findPath(hm: Heightmap, ax: number, az: number, bx: number, bz: number): [number, number][] | null {
  if (grid?.hm !== hm) grid = finishGrid(hm)
  const g = grid
  const cellOf = (x: number, z: number) => {
    const c = Math.min(g.cols - 1, Math.max(0, Math.round((x - g.x0) / CELL)))
    const r = Math.min(g.rows - 1, Math.max(0, Math.round((z - g.z0) / CELL)))
    return nearestOpen(g, c, r)
  }
  const start = cellOf(ax, az), goal = cellOf(bx, bz)
  if (start < 0 || goal < 0) return null
  const n = g.cols * g.rows
  const gs = new Float32Array(n).fill(Infinity)
  const from = new Int32Array(n).fill(-1)
  const closed = new Uint8Array(n)
  const gc = goal % g.cols, gr = (goal / g.cols) | 0
  // Cheapest cell costs 4 (road), so the heuristic stays admissible.
  const h = (i: number) => {
    const dc = Math.abs((i % g.cols) - gc), dr = Math.abs(((i / g.cols) | 0) - gr)
    return 4 * (Math.max(dc, dr) + 0.414 * Math.min(dc, dr))
  }
  const open = new Heap()
  gs[start] = 0
  open.push(start, h(start))
  let found = false
  let budget = 120_000
  while (open.size && budget-- > 0) {
    const cur = open.pop()
    if (closed[cur]) continue
    if (cur === goal) { found = true; break }
    closed[cur] = 1
    const c = cur % g.cols, r = (cur / g.cols) | 0
    for (const [dc, dr] of N8) {
      const cc = c + dc, rr = r + dr
      if (cc < 0 || rr < 0 || cc >= g.cols || rr >= g.rows) continue
      const ni = rr * g.cols + cc
      const k = g.cost[ni]
      if (k === BLOCKED || closed[ni]) continue
      // No corner cutting past a blocked cell.
      if (dc && dr && (g.cost[r * g.cols + cc] === BLOCKED || g.cost[rr * g.cols + c] === BLOCKED)) continue
      const step = (dc && dr ? 1.414 : 1) * k
      const ng = gs[cur] + step
      if (ng < gs[ni]) {
        gs[ni] = ng
        from[ni] = cur
        open.push(ni, ng + h(ni))
      }
    }
  }
  if (!found) return null
  const cells: number[] = []
  for (let i = goal; i >= 0; i = from[i]) cells.push(i)
  cells.reverse()
  let pts: [number, number][] = cells.map((i) => [g.x0 + (i % g.cols) * CELL, g.z0 + ((i / g.cols) | 0) * CELL])
  pts[0] = [ax, az]
  pts[pts.length - 1] = [bx, bz]
  // Round off the grid's stair steps.
  for (let pass = 0; pass < 2; pass++) {
    if (pts.length < 3) break
    const out: [number, number][] = [pts[0]]
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[i + 1]
      out.push([x1 * 0.75 + x2 * 0.25, z1 * 0.75 + z2 * 0.25], [x1 * 0.25 + x2 * 0.75, z1 * 0.25 + z2 * 0.75])
    }
    out.push(pts[pts.length - 1])
    pts = out
  }
  return pts
}

// ---- The live route ----

let live: { key: string; pts: [number, number][]; at: number } | null = null
let lastPlan = 0

registerGameState('route', () => {
  if (!live) return null
  let length = 0
  for (let i = 1; i < live.pts.length; i++) length += Math.hypot(live.pts[i][0] - live.pts[i - 1][0], live.pts[i][1] - live.pts[i - 1][1])
  return { points: live.pts.length, length: Math.round(length) }
})

/**
 * The route from the player to the tracked target, trimmed to what's still ahead.
 * Null when nothing is tracked or the target is close enough to just see.
 */
export function currentRoute(hm: Heightmap): [number, number][] | null {
  const t = trackedTarget()
  if (!t || Math.hypot(t[0] - nav.x, t[1] - nav.z) < 30) { live = null; return null }
  const key = `${t[0].toFixed(1)},${t[1].toFixed(1)}`
  const now = performance.now()
  let near = -1
  if (live && live.key === key) {
    // Closest point on the planned line, near its start.
    let best = Infinity
    const lim = Math.min(live.pts.length, 240)
    for (let i = 0; i < lim; i++) {
      const d = Math.hypot(live.pts[i][0] - nav.x, live.pts[i][1] - nav.z)
      if (d < best) { best = d; near = i }
    }
    if (best > 20 && now - lastPlan > 1200) near = -1
    else if (near > 0) live.pts = live.pts.slice(near)
  }
  if (!live || live.key !== key || near < 0) {
    if (live?.key === key && now - lastPlan < 1200) return live.pts
    lastPlan = now
    const pts = findPath(hm, nav.x, nav.z, t[0], t[1])
    live = pts ? { key, pts, at: now } : null
  }
  return live ? [[nav.x, nav.z], ...live.pts] : null
}

/** Draws a route as a gold dashed line through toScreen. */
export function drawRoute(ctx: CanvasRenderingContext2D, pts: [number, number][], toScreen: (x: number, z: number) => [number, number], width: number) {
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.beginPath()
  pts.forEach(([x, z], i) => {
    const [sx, sy] = toScreen(x, z)
    if (i) ctx.lineTo(sx, sy)
    else ctx.moveTo(sx, sy)
  })
  ctx.strokeStyle = 'rgba(52, 36, 18, 0.55)'
  ctx.lineWidth = width + 2.5
  ctx.stroke()
  ctx.setLineDash([width * 2.2, width * 1.6])
  ctx.strokeStyle = '#f0c86a'
  ctx.lineWidth = width
  ctx.stroke()
  ctx.restore()
}
