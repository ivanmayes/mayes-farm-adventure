/**
 * Moomoo's Flea Market: the puzzle as pure data and rules (no three.js, no React),
 * shared by the game (flea.ts), its scene, the headless check and the room generator.
 *
 * The room is a grid W wide and H deep. The door is in the left wall (x = -1) over
 * rows door[0]..door[1]. Furniture pieces are fixed shapes that slide one square at a
 * time and never turn. Piece 0 is the treasure: push it left out of the door to sell it.
 *
 * Moomoo walks the free squares. Walking into a piece pushes it if the squares beyond
 * are free. Grab latches onto the piece she faces (or, with hands out, the next piece
 * she steps toward); walking away then pulls it and walking sideways scoots it along.
 * Holding one piece and stepping toward another moves her grip to that one.
 */

export type ShapeId = 'box' | 'bench' | 'dresser' | 'couch' | 'shelf' | 'table' | 'sofaL' | 'sofaJ' | 'piano'
export type LevelId = 'little' | 'normal' | 'pro'

/** Squares each shape covers, [x, y] from its top-left. */
export const SHAPES: Record<ShapeId, readonly (readonly [number, number])[]> = {
  box: [[0, 0]],
  bench: [[0, 0], [1, 0]],
  dresser: [[0, 0], [0, 1]],
  couch: [[0, 0], [1, 0], [2, 0]],
  shelf: [[0, 0], [0, 1], [0, 2]],
  table: [[0, 0], [1, 0], [0, 1], [1, 1]],
  sofaL: [[0, 0], [0, 1], [1, 1]],
  sofaJ: [[1, 0], [0, 1], [1, 1]],
  piano: [[0, 0], [1, 0], [2, 0], [1, 1]],
}

export interface PieceDef { s: ShapeId; n: string; x: number; y: number }
export interface Room { W: number; H: number; door: readonly [number, number]; par: number; pieces: PieceDef[] }

export interface Piece extends PieceDef { gone: boolean }

export type Dir = readonly [number, number]
export const DIRS: readonly Dir[] = [[1, 0], [-1, 0], [0, 1], [0, -1]]

export type FleaEvent =
  | { kind: 'walk' }
  | { kind: 'slide'; piece: number; dx: number; dy: number; how: 'push' | 'pull' | 'scoot' }
  | { kind: 'sold'; piece: number }
  | { kind: 'bonk'; piece: number }
  | { kind: 'wall' }
  | { kind: 'grab'; piece: number }
  | { kind: 'hands' }
  | { kind: 'release' }
  | { kind: 'undo' }

/** Coins for one sold order: 100 at par, 2 fewer per move over par, never below 40. */
export function orderCoins(moves: number, par: number) {
  return Math.max(40, 100 - 2 * Math.max(0, moves - par))
}

/** Stars for one order: 3 at par or under, 2 within half again, 1 for any finish. */
export function orderStars(moves: number, par: number) {
  return moves <= par ? 3 : moves <= par * 1.5 ? 2 : 1
}

const shapeHeight = (s: ShapeId) => Math.max(...SHAPES[s].map((c) => c[1])) + 1

/** Moomoo starts on the free square nearest the door (ties: the door's middle row). */
export function mooStart(room: Room): { x: number; y: number } {
  const occ = occupancy(room.W, room.H, room.pieces)
  const mid = (room.door[0] + room.door[1]) / 2
  let best = { x: 0, y: 0, d: Infinity }
  for (let y = 0; y < room.H; y++) for (let x = 0; x < room.W; x++) {
    if (occ[y * room.W + x] >= 0) continue
    const d = x * 3 + Math.abs(y - mid)
    if (d < best.d) best = { x, y, d }
  }
  return { x: best.x, y: best.y }
}

/** Grid of piece indices (-1 = free) for pieces that are still in the room. */
export function occupancy(W: number, H: number, pieces: readonly (PieceDef & { gone?: boolean })[]): Int16Array {
  const occ = new Int16Array(W * H).fill(-1)
  pieces.forEach((p, i) => {
    if (p.gone) return
    for (const [a, b] of SHAPES[p.s]) occ[(p.y + b) * W + p.x + a] = i
  })
  return occ
}

/** One order: the room as Moomoo rearranges it. */
export class FleaSession {
  readonly room: Room
  pieces: Piece[] = []
  moo = { x: 0, y: 0, fx: 1, fy: 0 }
  /** The latched piece, or -1. */
  grab = -1
  /** Hands out: the next piece Moomoo steps toward gets latched instead of pushed. */
  hands = false
  moves = 0
  sold = false
  events: FleaEvent[] = []
  private history: { pieces: [number, number, boolean][]; moo: [number, number]; moves: number }[] = []

  constructor(room: Room) {
    this.room = room
    this.restart()
  }

  restart() {
    this.pieces = this.room.pieces.map((p) => ({ ...p, gone: false }))
    const s = mooStart(this.room)
    this.moo = { x: s.x, y: s.y, fx: 1, fy: 0 }
    this.grab = -1
    this.hands = false
    this.moves = 0
    this.sold = false
    this.history = []
  }

  inside(x: number, y: number) { return x >= 0 && y >= 0 && x < this.room.W && y < this.room.H }
  pieceAt(x: number, y: number, skip = -1) {
    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i]
      if (i === skip || p.gone) continue
      for (const [a, b] of SHAPES[p.s]) if (p.x + a === x && p.y + b === y) return i
    }
    return -1
  }
  cells(i: number, dx = 0, dy = 0): [number, number][] {
    const p = this.pieces[i]
    return SHAPES[p.s].map(([a, b]) => [p.x + a + dx, p.y + b + dy])
  }
  /** Can piece i move by (dx, dy)? Moomoo's square counts as taken unless she's moving off it. */
  private fits(i: number, dx: number, dy: number, mooLeaving: boolean) {
    for (const [x, y] of this.cells(i, dx, dy)) {
      if (!this.inside(x, y) || this.pieceAt(x, y, i) >= 0) return false
      if (!mooLeaving && x === this.moo.x && y === this.moo.y) return false
    }
    return true
  }
  /** Moving the treasure left out of column 0 within the door rows sells it. */
  exits(i: number, dx: number, dy: number) {
    const p = this.pieces[i]
    return i === 0 && dx === -1 && dy === 0 && p.x === 0 && p.y >= this.room.door[0] && p.y + shapeHeight(p.s) - 1 <= this.room.door[1]
  }

  private snapshot() {
    this.history.push({ pieces: this.pieces.map((p) => [p.x, p.y, p.gone]), moo: [this.moo.x, this.moo.y], moves: this.moves })
  }

  private slide(i: number, dx: number, dy: number, how: 'push' | 'pull' | 'scoot') {
    this.snapshot()
    this.moves++
    const p = this.pieces[i]
    if (this.exits(i, dx, dy)) {
      p.x -= 1
      p.gone = true
      this.sold = true
      this.grab = -1
      this.hands = false
      this.events.push({ kind: 'slide', piece: i, dx, dy, how }, { kind: 'sold', piece: i })
      return
    }
    p.x += dx
    p.y += dy
    this.events.push({ kind: 'slide', piece: i, dx, dy, how })
  }

  /** Grab button: latch the piece she faces, put hands out, or let go. */
  toggleGrab() {
    if (this.sold) return
    if (this.grab >= 0 || this.hands) {
      this.grab = -1
      this.hands = false
      this.events.push({ kind: 'release' })
      return
    }
    const o = this.pieceAt(this.moo.x + this.moo.fx, this.moo.y + this.moo.fy)
    if (o >= 0) { this.grab = o; this.events.push({ kind: 'grab', piece: o }) }
    else { this.hands = true; this.events.push({ kind: 'hands' }) }
  }

  /** One step in a direction. Returns true when a piece slid. */
  step(dx: number, dy: number): boolean {
    if (this.sold) return false
    const m = this.moo
    m.fx = dx
    m.fy = dy
    const nx = m.x + dx, ny = m.y + dy
    if (this.grab >= 0) {
      const g = this.grab
      const ahead = this.cells(g).some(([x, y]) => x === nx && y === ny)
      if (ahead) {
        if (this.exits(g, dx, dy) || this.fits(g, dx, dy, true)) { this.slide(g, dx, dy, 'push'); m.x = nx; m.y = ny; return true }
        this.events.push({ kind: 'bonk', piece: g })
        return false
      }
      // Reaching toward another piece moves her grip to it (that's how she turns to hold something beside her).
      const other = this.inside(nx, ny) ? this.pieceAt(nx, ny) : -1
      if (other >= 0) { this.grab = other; this.events.push({ kind: 'grab', piece: other }); return false }
      const behind = this.cells(g).some(([x, y]) => x === m.x - dx && y === m.y - dy)
      if (this.inside(nx, ny) && this.pieceAt(nx, ny) < 0 && (this.exits(g, dx, dy) || this.fits(g, dx, dy, true))) {
        m.x = nx; m.y = ny
        this.slide(g, dx, dy, behind ? 'pull' : 'scoot')
        return true
      }
      this.events.push({ kind: 'bonk', piece: g })
      return false
    }
    if (!this.inside(nx, ny)) { this.events.push({ kind: 'wall' }); return false }
    const o = this.pieceAt(nx, ny)
    if (o < 0) { m.x = nx; m.y = ny; this.events.push({ kind: 'walk' }); return false }
    if (this.hands) { this.hands = false; this.grab = o; this.events.push({ kind: 'grab', piece: o }); return false }
    if (this.exits(o, dx, dy) || this.fits(o, dx, dy, true)) { this.slide(o, dx, dy, 'push'); m.x = nx; m.y = ny; return true }
    this.events.push({ kind: 'bonk', piece: o })
    return false
  }

  /** Take back the last slide (free: it doesn't count as a move). */
  undo(): boolean {
    const h = this.history.pop()
    if (!h) return false
    h.pieces.forEach(([x, y, gone], i) => { const p = this.pieces[i]; p.x = x; p.y = y; p.gone = gone })
    this.moo.x = h.moo[0]
    this.moo.y = h.moo[1]
    this.moves = h.moves
    this.sold = false
    this.grab = -1
    this.hands = false
    this.events.push({ kind: 'undo' })
    return true
  }

  /** The best next move from here (for the hint and the bots), or null. */
  hint(cap?: number) {
    return solve(this.room, this.pieces, this.moo, cap)
  }
}

/** Fewest slides, the first move, and the whole way (each move as Moomoo makes it). */
export interface Solution { par: number; next: SolverMove; moves: SolverMove[] }

/** A move the solver found: Moomoo stands on `stand` and moves (dx, dy), taking piece `piece` with her. */
export interface SolverMove { piece: number; dx: number; dy: number; stand: { x: number; y: number }; how: 'push' | 'pull' | 'scoot' }

/**
 * Fewest slides to sell the treasure, counting only slides Moomoo can really make:
 * she walks freely between slides (walking is not a move), pushes from behind,
 * and pulls or scoots a piece she holds. State = piece positions + the area she can reach.
 * Returns null when it can't be done (or the search passes `cap` states).
 */
export function solve(room: Room, pieces: readonly (PieceDef & { gone?: boolean })[], moo: { x: number; y: number }, cap = 400_000): Solution | null {
  if (pieces[0]?.gone) return null
  const r = search(room, pieces, moo, cap, true)
  return r && 'par' in r ? r : null
}

/**
 * Every arrangement Moomoo can reach from here without selling, breadth first: the furthest
 * ones (most slides away) and how far. The room generator starts from a sold-ready room and
 * takes a furthest arrangement as a hard puzzle. Slides undo each other (push and pull), so
 * "far from a sellable room" also means "far to sell".
 */
export function furthest(room: Room, pieces: readonly PieceDef[], moo: { x: number; y: number }, cap = 1_000_000): { depth: number; rooms: { pieces: PieceDef[]; moo: number }[] } {
  const r = search(room, pieces, moo, cap, false)
  if (!r || 'par' in r) return { depth: 0, rooms: [] }
  return {
    depth: r.depth,
    rooms: r.states.map((st) => ({ pieces: pieces.map((p, i) => ({ ...p, x: st[i] % room.W, y: (st[i] / room.W) | 0 })), moo: st[pieces.length] })),
  }
}

/** The breadth-first search behind solve() (sell = stop at the first sale) and furthest(). */
function search(room: Room, pieces: readonly PieceDef[], moo: { x: number; y: number }, cap: number, sell: boolean):
  Solution | { depth: number; states: Int32Array[] } | null {
  const { W, H, door } = room
  const n = pieces.length
  const shapes = pieces.map((p) => SHAPES[p.s])
  const th = shapeHeight(pieces[0].s)
  const occ = new Int16Array(W * H)
  const reach = new Uint8Array(W * H)
  const after = new Uint8Array(W * H)
  const queue = new Int32Array(W * H)
  const fill = (st: Int32Array) => {
    occ.fill(-1)
    for (let i = 0; i < n; i++) { const ox = st[i] % W, oy = (st[i] / W) | 0; for (const [a, b] of shapes[i]) occ[(oy + b) * W + ox + a] = i }
  }
  /** Flood Moomoo's area from square m; returns its smallest square (the region's name). */
  const flood = (m: number, reach: Uint8Array) => {
    reach.fill(0)
    let head = 0, tail = 0, min = m
    queue[tail++] = m; reach[m] = 1
    while (head < tail) {
      const c = queue[head++]; if (c < min) min = c
      const x = c % W, y = (c / W) | 0
      if (x > 0 && !reach[c - 1] && occ[c - 1] < 0) { reach[c - 1] = 1; queue[tail++] = c - 1 }
      if (x < W - 1 && !reach[c + 1] && occ[c + 1] < 0) { reach[c + 1] = 1; queue[tail++] = c + 1 }
      if (y > 0 && !reach[c - W] && occ[c - W] < 0) { reach[c - W] = 1; queue[tail++] = c - W }
      if (y < H - 1 && !reach[c + W] && occ[c + W] < 0) { reach[c + W] = 1; queue[tail++] = c + W }
    }
    return min
  }
  const free = (x: number, y: number, self: number) => x >= 0 && y >= 0 && x < W && y < H && (occ[y * W + x] < 0 || occ[y * W + x] === self)
  const sellable = (st: Int32Array) => st[0] % W === 0 && ((st[0] / W) | 0) >= door[0] && ((st[0] / W) | 0) + th - 1 <= door[1]

  // State: n piece origins, then Moomoo's square (the region's smallest square once canonical).
  const start = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) start[i] = pieces[i].y * W + pieces[i].x
  fill(start)
  start[n] = flood(moo.y * W + moo.x, reach)
  const key = (st: Int32Array) => String.fromCharCode(...st)
  const seen = new Map<string, { prev: string; mv: SolverMove } | null>([[key(start), null]])
  /** The moves that led to state k, first move first. */
  const movesTo = (k: string) => {
    const out: SolverMove[] = []
    for (let e = seen.get(k); e; e = seen.get(e.prev)) out.push(e.mv)
    return out.reverse()
  }
  let frontier: Int32Array[] = [start]
  let depth = 0
  while (frontier.length) {
    const next: Int32Array[] = []
    for (const st of frontier) {
      fill(st)
      flood(st[n], reach)
      const sk = key(st)
      for (let i = 0; i < n; i++) {
        const ox = st[i] % W, oy = (st[i] / W) | 0
        const cs = shapes[i].map(([a, b]) => [ox + a, oy + b] as const)
        const has = (x: number, y: number) => cs.some(([a, b]) => a === x && b === y)
        for (const [dx, dy] of DIRS) {
          const out = i === 0 && dx === -1 && sellable(st)
          if (out && !sell) continue
          if (!out && !cs.every(([x, y]) => free(x + dx, y + dy, i))) continue
          // Where can Moomoo stand to make this slide? Push: behind a cell. Pull: in front, with room to back up.
          // Scoot: beside a cell, with the square ahead of her free.
          let stand = -1, how: SolverMove['how'] = 'push', to = -1
          for (const [x, y] of cs) {
            const bx = x - dx, by = y - dy
            if (bx >= 0 && by >= 0 && bx < W && by < H && reach[by * W + bx] && !has(bx, by)) { stand = by * W + bx; to = y * W + x; how = 'push'; break }
          }
          if (stand < 0 && !out) for (const [x, y] of cs) {
            const fx = x + dx, fy = y + dy
            if (has(fx, fy) || fx < 0 || fy < 0 || fx >= W || fy >= H || !reach[fy * W + fx]) continue
            const tx = fx + dx, ty = fy + dy
            if (tx < 0 || ty < 0 || tx >= W || ty >= H || occ[ty * W + tx] >= 0) continue
            stand = fy * W + fx; to = ty * W + tx; how = 'pull'; break
          }
          if (stand < 0) for (const [x, y] of cs) {
            for (const [ex, ey] of [[dy, dx], [-dy, -dx]] as const) {
              const sx = x + ex, sy = y + ey
              if (has(sx, sy) || sx < 0 || sy < 0 || sx >= W || sy >= H || !reach[sy * W + sx]) continue
              const tx = sx + dx, ty = sy + dy
              if (tx < 0 || ty < 0 || tx >= W || ty >= H || occ[ty * W + tx] >= 0) continue
              stand = sy * W + sx; to = ty * W + tx; how = 'scoot'; break
            }
            if (stand >= 0) break
          }
          if (stand < 0) continue
          const mv: SolverMove = { piece: i, dx, dy, stand: { x: stand % W, y: (stand / W) | 0 }, how }
          if (out) {
            const moves = [...movesTo(sk), mv]
            return { par: moves.length, next: moves[0], moves }
          }
          const m = st.slice()
          m[i] = (oy + dy) * W + ox + dx
          // Name Moomoo's new area: move the piece in the grid, flood into a second buffer, move it back.
          const d = dy * W + dx
          for (const [x, y] of cs) occ[y * W + x] = -1
          for (const [x, y] of cs) occ[y * W + x + d] = i
          m[n] = flood(to, after)
          for (const [x, y] of cs) occ[y * W + x + d] = -1
          for (const [x, y] of cs) occ[y * W + x] = i
          const k = key(m)
          if (seen.has(k)) continue
          seen.set(k, { prev: sk, mv })
          next.push(m)
        }
      }
      if (seen.size > cap) return sell ? null : { depth: depth + (next.length ? 1 : 0), states: next.length ? next : frontier }
    }
    if (!next.length) return sell ? null : { depth, states: frontier }
    frontier = next
    depth++
  }
  return null
}
