/**
 * A bot that plays Moomoo's Flea Market the way a player does: it asks the hint where to stand,
 * walks there square by square, and makes the move with the same step / grab presses.
 * Used by the headless check (every room in exactly par slides) and the activity check.
 */
import { DIRS, type FleaSession, type SolverMove } from './rules'

/** Shortest walk over free squares to (tx, ty) as a list of steps, or null. */
export function walkTo(s: FleaSession, tx: number, ty: number): [number, number][] | null {
  const { W } = s.room
  const start = s.moo.y * W + s.moo.x, goal = ty * W + tx
  const prev = new Map<number, number>([[start, -1]])
  const q = [start]
  while (q.length) {
    const c = q.shift()!
    if (c === goal) break
    for (const [dx, dy] of DIRS) {
      const x = (c % W) + dx, y = ((c / W) | 0) + dy, n = y * W + x
      if (!s.inside(x, y) || prev.has(n) || s.pieceAt(x, y) >= 0) continue
      prev.set(n, c); q.push(n)
    }
  }
  if (!prev.has(goal)) return null
  const path: [number, number][] = []
  for (let c = goal; prev.get(c) !== -1; c = prev.get(c)!) { const p = prev.get(c)!; path.unshift([(c % W) - (p % W), ((c / W) | 0) - ((p / W) | 0)]) }
  return path
}
const walk = (s: FleaSession, path: [number, number][]) => { for (const [dx, dy] of path) s.step(dx, dy) }

/** One hinted move. Returns false if the bot got stuck. */
export function botMove(s: FleaSession, cap?: number): boolean {
  const h = s.hint(cap)?.next
  return !!h && makeMove(s, h)
}

/** Walk to where the move starts and make it with real presses. Returns false if that didn't slide it. */
export function makeMove(s: FleaSession, h: SolverMove): boolean {
  if (s.grab >= 0 || s.hands) s.toggleGrab()
  const path = walkTo(s, h.stand.x, h.stand.y)
  if (!path) return false
  walk(s, path)
  const before = s.moves
  if (h.how === 'push') { s.step(h.dx, h.dy); return s.moves === before + 1 }
  // Pull or scoot: get hold of the piece first (grab, then reach toward it if she faces something else).
  const toPiece = DIRS.find(([ex, ey]) => s.pieceAt(s.moo.x + ex, s.moo.y + ey) === h.piece)!
  s.toggleGrab()
  if (s.grab !== h.piece) s.step(toPiece[0], toPiece[1])
  if (s.grab !== h.piece || s.moves !== before) return false
  s.step(h.dx, h.dy)
  s.toggleGrab()
  return s.moves === before + 1
}
/** Solve once and play the whole way. */
export function botPlay(s: FleaSession, cap?: number) {
  const sol = s.hint(cap)
  if (!sol) return false
  for (const mv of sol.moves) if (!makeMove(s, mv)) return false
  return s.sold
}
