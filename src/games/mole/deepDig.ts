/**
 * The deep dig: a side-on slice of the ground under the spot where the mole
 * went down, as a grid of 0.5 m cells you dig one push at a time. Pure data;
 * DeepDigView.tsx draws it.
 *
 * Rows from the top: 0 sky, 1 grass, then topsoil, red clay, chert gravel and
 * a limestone floor. Near a creek: sandy topsoil, then sand and gravel with the
 * water table close (more seeps), limestone below.
 */
import { cellHash } from './digMap'

export const COLS = 24
export const ROWS = 14
export const CELL = 0.5

export type Layer = 'grass' | 'topsoil' | 'clay' | 'chert' | 'sand' | 'lime'
export type CellKind = 'soil' | 'rock' | 'lime'
export interface DeepCell { layer: Layer; kind: CellKind; dug: boolean; root: boolean; tone: number; chewed?: boolean }

export const TREASURES = ['arrowhead', 'marble', 'horseshoe'] as const
export type Treasure = (typeof TREASURES)[number]
export const TREASURE_NAME: Record<Treasure, string> = { arrowhead: 'An arrowhead knapped from Ozark chert', marble: 'An old glass marble', horseshoe: 'A rusty horseshoe' }

export type MoveResult = 'dug' | 'moved' | 'blocked' | 'roots' | 'exit' | 'edge'

const TREASURE_KEY = 'farm-adventure:mole-treasures'
export function foundTreasures(): Treasure[] {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(TREASURE_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((t): t is Treasure => (TREASURES as readonly string[]).includes(t)) : []
  } catch {
    return []
  }
}
function saveTreasure(t: Treasure) {
  const all = new Set(foundTreasures())
  all.add(t)
  try {
    globalThis.localStorage?.setItem(TREASURE_KEY, JSON.stringify([...all]))
  } catch {
    /* storage blocked */
  }
}

export class DeepDig {
  readonly cells: DeepCell[][] = []
  mole = { r: 2, c: Math.floor(COLS / 2) }
  worms: { r: number; c: number }[] = []
  treasure: { r: number; c: number; kind: Treasure } | null
  /** Flooded cells, "r,c". */
  readonly water = new Set<string>()
  eaten = 0
  floods = 0
  found: Treasure | null = null
  exited = false
  /** The latest thing to tell the player. */
  message = ''
  private seepT = 0
  private seed: number

  /**
   * @param x, z  where the mole went down (picks the treasure and the layout)
   * @param rootCol  column under the nearest tree, or -1 for none
   * @param creek  near a creek: sand and gravel, wetter
   */
  readonly creek: boolean

  constructor(x: number, z: number, rootCol: number, creek: boolean) {
    this.creek = creek
    this.seed = 1 + Math.floor(cellHash(Math.floor(x), Math.floor(z), 3) * 2147483000)
    for (let r = 0; r < ROWS; r++) {
      const row: DeepCell[] = []
      for (let c = 0; c < COLS; c++) {
        const layer = this.layerOf(r)
        let kind: CellKind = layer === 'lime' ? 'lime' : 'soil'
        if (kind === 'soil' && r > 2) {
          const p = layer === 'chert' ? 0.22 : layer === 'sand' ? 0.1 : layer === 'clay' ? 0.07 : 0.03
          if (this.rnd() < p) kind = 'rock'
        }
        row.push({ layer, kind, dug: r <= 1, root: false, tone: this.rnd() })
      }
      this.cells.push(row)
    }
    // Roots hang down from the tree above, three strands.
    if (rootCol >= 0) {
      for (let k = -1; k <= 1; k++) {
        let c = rootCol
        for (let r = 2; r < 7; r++) {
          const cell = this.cells[r][c]
          if (cell.kind === 'soil') cell.root = true
          if (this.rnd() < 0.6) c = Math.min(COLS - 1, Math.max(0, c + k))
        }
      }
    }
    // The mole's first cell is open.
    const m = this.cells[this.mole.r][this.mole.c]
    m.kind = 'soil'
    m.dug = true
    m.root = false
    for (let i = 0; i < 12; i++) {
      const at = this.freeSoil(2, creek ? 8 : 10)
      if (at) this.worms.push(at)
    }
    const kind = TREASURES[Math.floor(cellHash(Math.floor(x / 30), Math.floor(z / 30), 5) * TREASURES.length)]
    const at = this.freeSoil(creek ? 6 : 8, ROWS - 3)
    this.treasure = at ? { ...at, kind } : null
    // A water seep or two, away from the mole.
    for (let i = 0; i < (creek ? 3 : 1); i++) {
      const s = this.freeSoil(5, ROWS - 4, 6)
      if (s) this.water.add(`${s.r},${s.c}`)
    }
  }

  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647
    return this.seed / 2147483647
  }

  layerOf(r: number): Layer {
    if (r <= 1) return 'grass'
    if (this.creek) return r <= 3 ? 'topsoil' : r <= ROWS - 4 ? 'sand' : 'lime'
    return r <= 4 ? 'topsoil' : r <= 8 ? 'clay' : r <= ROWS - 3 ? 'chert' : 'lime'
  }

  /** A random undug soil cell between rows r0..r1, at least `away` columns from the mole. */
  private freeSoil(r0: number, r1: number, away = 2) {
    for (let k = 0; k < 80; k++) {
      const r = r0 + Math.floor(this.rnd() * (r1 - r0 + 1)), c = Math.floor(this.rnd() * COLS)
      const cell = this.cells[r]?.[c]
      if (!cell || cell.kind !== 'soil' || cell.dug || Math.abs(c - this.mole.c) < away && Math.abs(r - this.mole.r) < away) continue
      if (this.worms.some((w) => w.r === r && w.c === c)) continue
      return { r, c }
    }
    return null
  }

  /** One push of the stick: dr, dc in -1..1. */
  move(dr: number, dc: number): MoveResult {
    const r = this.mole.r + dr, c = this.mole.c + dc
    if (c < 0 || c >= COLS || r >= ROWS) return 'edge'
    if (r <= 1) {
      this.exited = true
      this.message = 'Back up to the grass'
      return 'exit'
    }
    const cell = this.cells[r][c]
    if (cell.kind === 'rock') { this.message = 'Clink! A chert rock. Dig around it.'; return 'blocked' }
    if (cell.kind === 'lime') { this.message = 'Limestone: too hard for any mole'; return 'blocked' }
    if (cell.root && !cell.dug && !cell.chewed) {
      cell.chewed = true
      this.message = 'Tree roots: push again to chew through'
      return 'roots'
    }
    const fresh = !cell.dug
    cell.dug = true
    this.mole = { r, c }
    this.message = ''
    const wi = this.worms.findIndex((w) => w.r === r && w.c === c)
    if (wi >= 0) {
      this.worms.splice(wi, 1)
      this.eaten++
      this.message = 'Slurp!'
    }
    const t = this.treasure
    if (t && !this.found && t.r === r && t.c === c) {
      this.found = t.kind
      saveTreasure(t.kind)
      this.message = `${TREASURE_NAME[t.kind]}! ${foundTreasures().length} of ${TREASURES.length} kinds found`
    }
    return fresh ? 'dug' : 'moved'
  }

  /** Water creeps into open tunnels next to it, one step every 0.6 s. */
  tick(dt: number) {
    this.seepT += dt
    if (this.seepT < 0.6) return
    this.seepT = 0
    const add: string[] = []
    for (const k of this.water) {
      const [r, c] = k.split(',').map(Number)
      for (const [dr, dc] of [[1, 0], [0, -1], [0, 1], [-1, 0]]) {
        const R = r + dr, C = c + dc
        if (R < 2 || R >= ROWS || C < 0 || C >= COLS) continue
        if (dr === -1 && this.rnd() < 0.7) continue // water mostly runs down and along
        if (this.cells[R][C].dug && !this.water.has(`${R},${C}`)) add.push(`${R},${C}`)
      }
    }
    for (const k of add) this.water.add(k)
    if (this.water.has(`${this.mole.r},${this.mole.c}`)) {
      this.floods++
      this.message = 'Your tunnel flooded! Back up to the top.'
      this.mole = { r: 2, c: this.mole.c }
      const top = this.cells[2][this.mole.c]
      top.kind = 'soil'
      top.dug = true
      this.water.delete(`2,${this.mole.c}`)
    }
  }
}
