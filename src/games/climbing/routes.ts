/**
 * The climbing routes on the climbing bluff (north of the east pasture). Each is a strip of the face (src/games/climbing/face.ts)
 * about 6 m wide with holds laid out by a seeded generator to suit its grade, then checked to be
 * climbable (a search over hand positions with the same reach rules the climber uses). Spots are the
 * ones from the pitch (Ivan approved the plan 2026-12-06), moved with the game to Ivan's pin on 2026-12-07:
 * Phoebe Ledge is at the pin, Big Face on the tallest rock just south, The Notch in the low dip.
 *
 * Holds are in route coordinates: u metres to the climber's right of the route's centre line,
 * y metres up from the foot of the face.
 */
import * as THREE from 'three'
import { mulberry32 } from '../../world/geometry'
import { face, faceHeight, faceNormal, facePoint, faceTangent, sAt } from './face'

export type HoldType = 'jug' | 'pocket' | 'crimp' | 'ledge' | 'loose' | 'top'
export interface Hold { u: number; y: number; type: HoldType; fossil?: boolean; nest?: boolean }

export type Grade = 'green' | 'blue' | 'red' | 'black'
export interface RouteDef {
  id: string
  name: string
  grade: Grade
  /** Roughly where its foot is on the map (the nearest point of the bluff is used). */
  at: [number, number]
  blurb: string
  /** Gaps you have to jump (dyno) across, metres up the face. */
  cruxes?: number[]
  nest?: boolean
  seed: number
}

export const ROUTES: RouteDef[] = [
  { id: 'notch', name: 'The Notch', grade: 'green', at: [512.7, 17], seed: 3, blurb: 'The low dip in the wall. Big holds and lots of rests: learn to climb here.' },
  { id: 'phoebe', name: 'Phoebe Ledge', grade: 'blue', at: [518.6, 43], seed: 11, nest: true, cruxes: [12.5], blurb: 'Six rest ledges, a loose block, and a phoebe nest under the top.' },
  { id: 'crinoid', name: 'Crinoid Wall', grade: 'blue', at: [487.4, -19.4], seed: 21, blurb: 'Steep and pocketed. Fossils hide in the pockets.' },
  { id: 'cedar', name: 'Cedar Root', grade: 'red', at: [484.3, -40.8], seed: 31, cruxes: [9, 17], blurb: 'Small crimps all the way. Top out on the roots of the cedar.' },
  { id: 'bigface', name: 'Big Face', grade: 'black', at: [521, 63.9], seed: 41, cruxes: [7, 14, 21], blurb: 'The tallest part of the bluff. Few rests and three jumps.' },
]

export const GRADE_COLOUR: Record<Grade, string> = { green: '#3c8a4a', blue: '#2f6fb2', red: '#c8442b', black: '#1c1c1c' }
export const GRADE_NAME: Record<Grade, string> = { green: 'Green', blue: 'Blue', red: 'Red', black: 'Black' }

/** Reach rules shared by the generator's check, the climber and the bots. */
export const REACH = 1.1
export const DYNO_REACH = 1.85
/** A hand can't reach down more than this below the other hand. */
export const REACH_DOWN = 0.9
export const HALF_WIDTH = 1.7

export interface Route extends RouteDef {
  /** Metres along the bluff of the route's centre line. */
  s: number
  /** +1 when the climber's right is the way s grows. */
  dir: 1 | -1
  /** Face height here, metres. */
  height: number
  holds: Hold[]
  /** Pairs of ledge holds you can rest on with both hands (checkpoints), lowest first; the start is [0, 1]. */
  rests: [number, number][]
  /** Fewest hand moves to the top (with jumps). */
  moves: number
  /** Small footholds (route coordinates) the feet step onto. Hand holds count as footholds too. */
  feet: { u: number; y: number; chip?: boolean }[]
}

export function canReach(from: Hold, to: Hold, dyno = false) {
  if (to.y < from.y - REACH_DOWN) return 0
  const d = Math.hypot(to.u - from.u, to.y - from.y)
  return d <= REACH ? 1 : dyno && d <= DYNO_REACH && to.y > from.y ? 2 : 0
}

/** The holds of one shortest way up, in the order they're grabbed (the Kid's chalk-dot path), or []. */
export function solvePath(holds: Hold[], opts: { dyno: boolean; loose: boolean }) {
  const key = (l: number, r: number) => l * 1000 + r
  const parent = new Map<number, { from: number; hold: number }>()
  parent.set(key(0, 1), { from: -1, hold: -1 })
  let frontier: [number, number][] = [[0, 1]]
  for (let depth = 1; depth < 400 && frontier.length; depth++) {
    const next: [number, number][] = []
    for (const [l, r] of frontier) {
      for (let i = 0; i < holds.length; i++) {
        if (i === l || i === r) continue
        if (!opts.loose && holds[i].type === 'loose') continue
        for (const hand of [0, 1]) {
          if (!canReach(holds[hand === 0 ? r : l], holds[i], opts.dyno)) continue
          if (holds[i].type === 'top') {
            const path = [i]
            for (let k = key(l, r); ; ) { const p = parent.get(k)!; if (p.hold < 0) break; path.push(p.hold); k = p.from }
            return path.reverse()
          }
          const pair: [number, number] = hand === 0 ? [i, r] : [l, i]
          const k = key(...pair)
          if (!parent.has(k)) { parent.set(k, { from: key(l, r), hold: i }); next.push(pair) }
        }
      }
    }
    frontier = next
  }
  return []
}

/** Fewest moves from the start pair to a top hold (BFS over hand pairs), or -1. */
export function solve(holds: Hold[], opts: { dyno: boolean; loose: boolean }) {
  const key = (l: number, r: number) => l * 1000 + r
  const seen = new Set<number>([key(0, 1)])
  let frontier: [number, number][] = [[0, 1]]
  for (let depth = 1; depth < 400 && frontier.length; depth++) {
    const next: [number, number][] = []
    for (const [l, r] of frontier) {
      for (let i = 0; i < holds.length; i++) {
        if (i === l || i === r) continue
        if (!opts.loose && holds[i].type === 'loose') continue
        for (const hand of [0, 1]) {
          const from = holds[hand === 0 ? r : l]
          if (!canReach(from, holds[i], opts.dyno)) continue
          if (holds[i].type === 'top') return depth
          const pair: [number, number] = hand === 0 ? [i, r] : [l, i]
          const k = key(...pair)
          if (!seen.has(k)) { seen.add(k); next.push(pair) }
        }
      }
    }
    frontier = next
  }
  return -1
}

const MIX: Record<Grade, [HoldType, number][]> = {
  green: [['jug', 0.7], ['pocket', 0.2], ['crimp', 0.1]],
  blue: [['jug', 0.4], ['pocket', 0.3], ['crimp', 0.3]],
  red: [['jug', 0.15], ['pocket', 0.3], ['crimp', 0.55]],
  black: [['jug', 0.1], ['pocket', 0.25], ['crimp', 0.65]],
}
/** Rest ledges every this many metres. */
const REST_EVERY: Record<Grade, number> = { green: 2.6, blue: 3.6, red: 5.5, black: 7.5 }

function layout(def: RouteDef, height: number, seed: number): Hold[] {
  const rand = mulberry32(seed)
  const pick = () => {
    let r = rand()
    for (const [t, w] of MIX[def.grade]) { if ((r -= w) <= 0) return t }
    return 'jug' as HoldType
  }
  const holds: Hold[] = [{ u: -0.3, y: 1.6, type: 'jug' }, { u: 0.3, y: 1.7, type: 'jug' }]
  const top = height - 0.35
  let y = 2.3, nextRest = REST_EVERY[def.grade], row = 0
  const cruxes = def.cruxes ?? []
  while (y < top - 0.5) {
    const crux = cruxes.find((c) => y > c - 0.2 && y < c + 1.2)
    if (crux !== undefined) {
      // A blank band: jump it, or take the one loose block at the side (Blue) or nothing (Red, Black).
      if (def.grade === 'blue') holds.push({ u: (rand() < 0.5 ? -1 : 1) * (0.9 + rand() * 0.3), y: crux + 0.55, type: 'loose' })
      y = crux + 1.25
      continue
    }
    if (y >= nextRest) {
      holds.push({ u: -0.45 + (rand() - 0.5) * 0.2, y, type: 'ledge' }, { u: 0.45 + (rand() - 0.5) * 0.2, y: y + 0.05, type: 'ledge' })
      nextRest += REST_EVERY[def.grade]
      y += 0.6 + rand() * 0.15
      row++
      continue
    }
    const n = def.grade === 'green' ? 3 : 2 + (rand() < 0.5 ? 1 : 0)
    const shift = row % 2 ? 0.25 : -0.25
    for (let k = 0; k < n; k++) {
      const u = THREE.MathUtils.clamp(((k + 0.5) / n - 0.5) * 2.4 + shift + (rand() - 0.5) * 0.4, -HALF_WIDTH + 0.2, HALF_WIDTH - 0.2)
      holds.push({ u, y: y + (rand() - 0.5) * 0.25, type: pick() })
    }
    y += def.grade === 'green' ? 0.55 + rand() * 0.15 : 0.62 + rand() * 0.2
    row++
  }
  holds.push({ u: -0.25, y: top - 0.45, type: 'jug' }, { u: 0.35, y: top - 0.3, type: 'jug' })
  holds.push({ u: 0, y: height + 0.25, type: 'top' })
  // Three crinoid fossils, low, middle and high, on pockets or jugs.
  const fossilAt = [0.25, 0.55, 0.85]
  for (const f of fossilAt) {
    const want = height * f
    const c = holds.filter((h) => h.type === 'pocket' || h.type === 'jug').sort((a, b) => Math.abs(a.y - want) - Math.abs(b.y - want))[0]
    if (c) c.fossil = true
  }
  if (def.nest) {
    const ledges = holds.filter((h) => h.type === 'ledge')
    const hi = ledges[ledges.length - 1]
    if (hi) hi.nest = true
  }
  return holds
}

/** Footholds: small edges in two staggered columns up the route, plus every hand hold. Their own seed, so
 *  the hand holds (and the grade check) never change because of them. */
function footholds(def: RouteDef, height: number, holds: Hold[]) {
  const rand = mulberry32(def.seed * 7919 + 3)
  const feet: { u: number; y: number; chip?: boolean }[] = []
  let y = 0.25, side = rand() < 0.5 ? -1 : 1
  while (y < height - 0.6) {
    feet.push({ u: side * (0.18 + rand() * 0.3), y, chip: true })
    if (rand() < 0.55) feet.push({ u: -side * (0.18 + rand() * 0.3), y: y + 0.08 + rand() * 0.12, chip: true })
    y += 0.3 + rand() * 0.14
    side = -side
  }
  for (const h of holds) if (h.type !== 'top' && h.type !== 'loose') feet.push({ u: h.u, y: h.y })
  return feet
}

export const routes: Route[] = []

/** Build every route on the face (initFace first). Each layout is regenerated until it is climbable as its grade promises. */
export function buildRoutes(): Route[] {
  routes.length = 0
  if (!face.ready) return routes
  for (const def of ROUTES) {
    const s = sAt(def.at[0], def.at[1])
    const height = faceHeight(s)
    const tan = faceTangent(s), a = facePoint(s - 1, 2), b = facePoint(s + 1, 2)
    const dir: 1 | -1 = tan.dot(b.sub(a)) >= 0 ? 1 : -1
    let holds: Hold[] = [], moves = -1
    for (let k = 0; k < 40; k++) {
      holds = layout(def, height, def.seed * 101 + k)
      // Green and Blue must go without a jump (Blue may use its loose block); Red and Black need their jumps.
      const easy = def.grade === 'green' || def.grade === 'blue'
      moves = solve(holds, { dyno: !easy, loose: def.grade === 'blue' })
      if (moves > 0) break
    }
    const rests: [number, number][] = [[0, 1]]
    for (let i = 2; i < holds.length - 1; i++) if (holds[i].type === 'ledge' && holds[i + 1].type === 'ledge') rests.push([i, i + 1])
    routes.push({ ...def, s, dir, height, holds, rests, moves, feet: footholds(def, height, holds) })
  }
  return routes
}

export const routeById = (id: string) => routes.find((r) => r.id === id)

/** World position of a spot on a route: u metres right of its centre, y up from its foot, off metres out of the rock. */
export function routePoint(r: Route, u: number, y: number, off = 0, out = new THREE.Vector3()) {
  return facePoint(r.s + r.dir * u, y, off, out)
}
export const routeNormal = (r: Route, out = new THREE.Vector3()) => faceNormal(r.s, out)
/** Where the start ring goes: out from the foot of the face, on the ground. */
export function routeStart(r: Route) {
  const n = routeNormal(r)
  const p = routePoint(r, 0, 0)
  return { x: p.x + n.x * 3.2, z: p.z + n.z * 3.2 }
}
