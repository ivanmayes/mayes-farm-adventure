/**
 * Hay Bale Range: a county-fair target range north of the big barn. Two
 * minutes with a slingshot or a foam blaster: cans on a plank, bullseyes on
 * round bales and balloons on T-posts, then in round 2 a pie tin on the
 * clothesline, rising balloons and wind. Streaks double points, knocked cans
 * take the ones on top with them, and you win a fair ribbon.
 *
 * Game state lives in one RangeSession per run, kept on run.data. Shots are
 * bound to the session they were fired in, so a pellet still flying from an
 * earlier run scores nothing. The module handle is only for the scene and
 * test hooks; a second player can get their own session later.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { registerActivity, addPoints, setStatus, shout, type GameControl, type Run } from '../activities'
import { registerTarget, getTarget, hitTarget, resetTarget, type Target } from '../targets'
import { aimState, equipTool, type Tool } from '../aim'
import { slingshot, blaster } from '../tools'
import { liveProjectiles, removeProjectile, type Projectile, type ProjectileEvent } from '../projectiles'
import { fx } from '../fx'
import { sfx } from '../../audio/sfx'
import { RANGE_DIFFICULTY, helperLevel, registerHelperSign } from './helper'
import { rangeSpots, type RangeSpots } from './spots'
import {
  BALLOON, BLASTER, BOARD, BOARD_REST, CAN, CLAY, CRITTER, HELPERS, RANGE, clayAt, LAYOUT, POINTS, PYRAMID, ROUND_SECONDS, SCOPE, TIN,
  Streak, fallsWith, nextRibbon, ribbonFor, ringPoints, type HelperLevel,
} from './rules'

export const RANGE_ID = 'hay-bale-range'
export type RangeTool = 'slingshot' | 'blaster'

const CAN_COLOURS = ['#c8402f', '#2e6fd0']
const GOLD = '#e8b53e'
const BALLOON_COLOURS = ['#e74c3c', '#f1c40f', '#3498db', '#2ecc71', '#e67e22']
export const MARKS_KEPT = 8

export const RANGE_CONTROLS: GameControl[] = [
  { key: 'Right mouse', pad: 'LT', label: 'aim' },
  { key: 'Hold + let go', pad: 'Hold RT + let go', label: 'pull back, shoot' },
  { key: 'Click', pad: 'RT', label: 'blaster: fire' },
  { key: 'Shift', pad: 'L3', label: 'hold steady' },
  { key: 'Q', pad: 'B', label: 'slingshot / blaster' },
]

export class RangeSession {
  readonly level: HelperLevel
  readonly spots: RangeSpots
  streak = new Streak()
  round = 1
  wind = 0
  tool: RangeTool = 'slingshot'
  cansUp: boolean[] = PYRAMID.map(() => true)
  gold = 0
  /** Seconds until a fresh pyramid stands up (0: none due). */
  restock = 0
  balloonTimers: number[]
  tinHidden = 0
  /** Seconds until each bullseye scores again. */
  boardRest: Record<string, number> = {}
  darts = BLASTER.magazine
  reload = 0
  /** The critter that's up (index into spots.critters) or -1, how long it stays, and the wait for the next. */
  critter = -1
  critterLeft = 0
  critterWait: number = CRITTER.first
  lastCritter = -1
  /** Clay finale: on once round 2 reaches it; seconds to the next throw; each clay's flight time (-1: none). */
  finale = false
  clayWait = 0
  clayT = -1
  /** Hit marks on each bullseye, in the board's plane: x right, y up from the centre. */
  marks: Record<string, { x: number; y: number }[]> = {}
  /** Shots already counted as a hit or a miss. */
  resolved = new Set<number>()
  hits = 0
  misses = 0
  armed = false
  offs: (() => void)[] = []
  canOffs: (() => void)[] = []
  constructor(level: HelperLevel, spots: RangeSpots) {
    this.level = level
    this.spots = spots
    this.balloonTimers = spots.balloonPosts.map(() => 0)
    for (const b of spots.boards) this.marks[b.id] = []
  }
  get pad() { return HELPERS[this.level].pad }
}

let session: RangeSession | null = null
export const rangeSession = () => session

const canId = (i: number) => `range:can:${i}`
export const balloonId = (i: number) => `range:balloon:${i}`
const boardId = (id: string) => `range:board:${id}`
export const TIN_ID = 'range:tin'
export const critterId = (i: number) => `range:critter:${i}`
export const CLAY_ID = 'range:clay'

/** Points with the streak multiplier, shown in the middle of the screen. */
/** Scores, and floats the points up from `at` (where the hit was) when given. */
function score(s: RangeSession, base: number, label = '', at?: { x: number; y: number; z: number }) {
  const n = base * s.streak.multiplier
  addPoints(n, `${label ? `${label} ` : ''}+${n}`)
  if (at) fx.text(at.x, at.y + 0.3, at.z, `+${n}`, n >= 50 ? '#ffd23a' : '#fff7e0', n >= 50 ? 1.4 : 1)
}

function standPyramid(s: RangeSession) {
  s.canOffs.forEach((off) => off())
  s.cansUp = PYRAMID.map(() => true)
  s.gold = Math.floor(Math.random() * PYRAMID.length)
  s.canOffs = s.spots.cans.map((c, i) => registerTarget({
    id: canId(i), kind: 'can', x: c.x, y: c.y, z: c.z, radius: CAN.radius, height: CAN.height,
    points: i === s.gold ? POINTS.goldCan : POINTS.can, colour: i === s.gold ? GOLD : CAN_COLOURS[i % 2], hitPad: s.pad,
  }))
}

function knockCan(s: RangeSession, i: number, trick: boolean) {
  if (!s.cansUp[i]) return
  s.cansUp[i] = false
  score(s, i === s.gold ? POINTS.goldCan : POINTS.can, trick ? 'Trick!' : i === s.gold ? 'Gold can!' : '', getTarget(canId(i)) ?? undefined)
  sfx.clank(trick ? 0.5 : 0.8)
  const falls = fallsWith(i, s.cansUp)
  for (const j of falls) s.cansUp[j] = false
  for (const j of falls) {
    const t = getTarget(canId(j))
    if (!t) continue
    s.cansUp[j] = true // let knockCan score it
    hitTarget(t, { point: new THREE.Vector3(t.x, t.y, t.z), velocity: new THREE.Vector3((Math.random() - 0.5) * 3, 0, -2), by: 'topple' })
    knockCan(s, j, true)
  }
  if (s.cansUp.every((u) => !u) && s.restock === 0) {
    score(s, POINTS.pyramid, 'Pyramid!')
    s.restock = 1.5
  }
}

/** A shot met a target: score it by kind. */
function onTargetHit(s: RangeSession, t: Target, point: THREE.Vector3, p: Projectile) {
  if (t.id.startsWith('range:can:')) knockCan(s, Number(t.id.slice('range:can:'.length)), false)
  else if (t.id.startsWith('range:board:')) {
    const board = t.id.slice('range:board:'.length)
    // Where the shot crosses the board's face (the hit sphere's surface sits in front of it).
    const k0 = Math.abs(p.vel.z) > 1e-3 ? (t.z - point.z) / p.vel.z : 0
    const dx = point.x + p.vel.x * k0 - t.x, dy = point.y + p.vel.y * k0 - t.y
    const d = Math.hypot(dx, dy)
    if ((s.boardRest[t.id] ?? 0) > 0) shout('That board is resting')
    else {
      const pts = ringPoints(d)
      score(s, pts, pts === 50 ? 'Bullseye!' : '', t)
      if (pts === 50) fx.hit(true)
      s.boardRest[t.id] = BOARD_REST
    }
    const k = d > BOARD.radius ? BOARD.radius / d : 1
    const marks = s.marks[board]
    marks.push({ x: dx * k, y: dy * k })
    if (marks.length > MARKS_KEPT) marks.shift()
    resetTarget(t.id) // boards stay up
    removeProjectile(p) // the shot sticks in the board
    sfx.thunk(0.5)
  } else if (t.kind === 'balloon') {
    score(s, POINTS.balloon, '', t)
    fx.pop(t.x, t.y, t.z, t.colour)
    sfx.pop()
    s.balloonTimers[Number(t.id.slice('range:balloon:'.length))] = 2.5
  } else if (t.id.startsWith('range:critter:')) {
    score(s, POINTS.critter, 'Critter!', { x: t.x, y: t.y + CRITTER.height, z: t.z })
    sfx.thunk(0.8)
    s.critter = -1
    s.critterWait = gapFor(s)
  } else if (t.id === CLAY_ID) {
    score(s, POINTS.clay, 'Clay!', t)
    fx.pop(t.x, t.y, t.z, '#e8763a')
    sfx.clank(0.6)
    fx.hit(true)
    s.clayT = -1
  } else if (t.id === TIN_ID) {
    score(s, POINTS.tin, 'Tin!', t)
    fx.hit(true)
    fx.pop(t.x, t.y, t.z, '#dfe5e8')
    sfx.clank(1)
    s.tinHidden = 1.2
  }
}

/** Every event of the range's shots: the first target hit counts for the streak, ending with none is a miss. */
function onShot(s: RangeSession, e: ProjectileEvent, p: Projectile) {
  if (s !== session) return
  if (e.type === 'target') {
    // A shot into a resting bullseye sticks but neither scores nor counts for the streak.
    const resting = e.target.id.startsWith('range:board:') && (s.boardRest[e.target.id] ?? 0) > 0
    if (!s.resolved.has(p.id)) { s.resolved.add(p.id); if (!resting) { s.streak.hit(); s.hits++ } }
    onTargetHit(s, e.target, e.point, p)
  } else if (e.type === 'ground' || e.type === 'solid' || e.type === 'rest' || e.type === 'gone' || (e.type === 'water' && !e.skipped)) {
    if (!s.resolved.has(p.id)) { s.resolved.add(p.id); s.streak.miss(); s.misses++ }
  }
}

function makeTool(s: RangeSession): Tool {
  const { rangefinder, nearest, sway, assist } = HELPERS[s.level]
  const scope = { ...SCOPE, rangefinder, nearest, sway, assist }
  const onEvent = (e: ProjectileEvent, p: Projectile) => onShot(s, e, p)
  return s.tool === 'slingshot'
    ? { ...slingshot(onEvent), minSpeed: 14, speed: 34, chargeTime: 0.8, arc: false, scope }
    : { ...blaster(onEvent), arc: false, scope, ammo: s.darts }
}

/** Q / pad B at the line: swap slingshot and blaster. */
export function switchRangeTool() {
  const s = session
  if (!s) return
  if (!s.armed) return
  s.tool = s.tool === 'slingshot' ? 'blaster' : 'slingshot'
  equipTool(makeTool(s))
  shout(s.tool === 'slingshot' ? 'Slingshot' : 'Foam blaster')
  sfx.pickup()
}

function balloonSpot(s: RangeSession, i: number) {
  const post = s.spots.balloonPosts[i]
  return { x: post.x, y: post.y + LAYOUT.balloons.floatY, z: post.z }
}

function onStart(run: Run, hm: Heightmap) {
  const s = new RangeSession(helperLevel(), rangeSpots(hm))
  session = s
  run.data.session = s
  standPyramid(s)
  for (const b of s.spots.boards) {
    s.offs.push(registerTarget({ id: boardId(b.id), kind: 'bullseye', x: b.x, y: b.y, z: b.z, radius: BOARD.radius, points: 0, facing: 0, hitPad: s.pad }))
  }
  s.spots.balloonPosts.forEach((_, i) => {
    const at = balloonSpot(s, i)
    s.offs.push(registerTarget({ id: balloonId(i), kind: 'balloon', ...at, radius: BALLOON.radius, points: POINTS.balloon, colour: BALLOON_COLOURS[i % BALLOON_COLOURS.length], hitPad: s.pad }))
  })
  const c = s.spots.line.centre
  s.spots.critters.forEach((c, i) => s.offs.push(registerTarget({ id: critterId(i), kind: 'custom', x: c.x, y: c.y, z: c.z, radius: CRITTER.radius, height: CRITTER.height, points: POINTS.critter, hitPad: s.pad, up: false })))
  s.offs.push(registerTarget({ id: CLAY_ID, kind: 'custom', x: s.spots.trap.x, y: s.spots.trap.y, z: s.spots.trap.z, radius: CLAY.radius, points: POINTS.clay, hitPad: s.pad, up: false }))
  s.offs.push(registerTarget({ id: TIN_ID, kind: 'custom', x: c.x, y: c.y + LAYOUT.line.tinY, z: c.z, radius: TIN.radius, points: POINTS.tin, hitPad: s.pad, up: false }))
}

function onTick(run: Run, dt: number) {
  const s = run.data.session as RangeSession | undefined
  if (!s) return
  // The tool comes out at "Go!", so nothing can be knocked down during the countdown.
  if (!s.armed) { s.armed = true; equipTool(makeTool(s)) }
  // Round 2: things move.
  if (s.round === 1 && run.elapsed >= ROUND_SECONDS) {
    s.round = 2
    resetTarget(TIN_ID)
    s.wind = HELPERS[s.level].wind * (Math.random() < 0.5 ? -1 : 1)
    shout('Round 2: things move!')
    sfx.ding()
  }
  if (s.restock > 0) {
    s.restock -= dt
    if (s.restock <= 0) { s.restock = 0; standPyramid(s) }
  }
  s.spots.balloonPosts.forEach((_, i) => {
    const t = getTarget(balloonId(i))
    if (!t) return
    if (!t.up) {
      s.balloonTimers[i] -= dt
      if (s.balloonTimers[i] <= 0) {
        Object.assign(t, balloonSpot(s, i))
        resetTarget(t.id)
      }
    } else if (s.round === 2) {
      // Balloons drift up, and a fresh one starts low when one gets away.
      const floatY = s.spots.balloonPosts[i].y + LAYOUT.balloons.floatY
      t.y += 0.25 * dt
      if (t.y > floatY + 1.6) t.y = floatY - 0.3
    }
  })
  for (const id in s.boardRest) s.boardRest[id] = Math.max(0, s.boardRest[id] - dt)
  const held = aimState.tool
  if (s.tool === 'blaster' && held?.ammo !== undefined) {
    s.darts = held.ammo
    if (s.darts === 0 && s.reload <= 0) { s.reload = BLASTER.reload; shout('Reloading…') }
    if (s.reload > 0 && (s.reload -= dt) <= 0) { s.reload = 0; s.darts = held.ammo = BLASTER.magazine; sfx.pickup() }
  }
  const tin = getTarget(TIN_ID)
  if (tin && s.round === 2) {
    tin.x = s.spots.line.centre.x + Math.sin((run.elapsed - ROUND_SECONDS) * LAYOUT.line.speed) * LAYOUT.line.travel
    if (!tin.up) {
      s.tinHidden -= dt
      if (s.tinHidden <= 0) resetTarget(TIN_ID)
    }
  }
  tickCritters(s, dt)
  tickClays(s, run, dt)
  // Wind on slingshot pellets, gusting a little.
  const gust = s.wind * (0.75 + 0.25 * Math.sin(run.elapsed * 0.7))
  if (gust) for (const p of liveProjectiles()) if (p.kind === 'pellet' && !p.resting) p.vel.x += gust * dt
  setStatus(statusLine(s, run.score))
}

const gapFor = (_s: RangeSession) => CRITTER.gap[0] + Math.random() * (CRITTER.gap[1] - CRITTER.gap[0])

/** One plywood critter at a time flips up somewhere new, then drops if you're too slow. */
function tickCritters(s: RangeSession, dt: number) {
  if (s.critter >= 0) {
    const t = getTarget(critterId(s.critter))
    if (!t?.up) { s.critter = -1; s.critterWait = gapFor(s); return }
    s.critterLeft -= dt
    if (s.critterLeft <= 0) { t.up = false; t.downFor = 0; s.critter = -1; s.critterWait = gapFor(s) }
    return
  }
  s.critterWait -= dt
  if (s.critterWait > 0 || s.finale) return
  let i = Math.floor(Math.random() * s.spots.critters.length)
  if (i === s.lastCritter) i = (i + 1) % s.spots.critters.length
  s.critter = s.lastCritter = i
  s.critterLeft = CRITTER.up
  resetTarget(critterId(i))
  sfx.creak(0.4)
}

/** The clay finale at the end of round 2: clays thrown across the lane. */
function tickClays(s: RangeSession, run: Run, dt: number) {
  if (!s.finale && s.round === 2 && run.elapsed >= 2 * ROUND_SECONDS - CLAY.finale) {
    s.finale = true
    s.clayWait = 1
    shout('Clay finale!')
    sfx.ding(0.8)
  }
  if (!s.finale) return
  const t = getTarget(CLAY_ID)
  if (!t) return
  if (s.clayT >= 0 && t.up) {
    s.clayT += dt
    const c = clayAt(s.clayT)
    t.x = RANGE.x + c.dx; t.z = RANGE.z + c.dz; t.y = s.spots.trap.y + c.up
    if (s.clayT >= CLAY.flight) { t.up = false; s.clayT = -1 }
  } else if (s.clayT >= 0) s.clayT = -1
  s.clayWait -= dt
  if (s.clayWait <= 0 && s.clayT < 0) {
    s.clayWait = CLAY.every
    s.clayT = 0
    const c = clayAt(0)
    Object.assign(t, { x: RANGE.x + c.dx, y: s.spots.trap.y + c.up, z: RANGE.z + c.dz })
    resetTarget(CLAY_ID)
    sfx.whoosh(0.5)
  }
}

function statusLine(s: RangeSession, score: number) {
  const next = nextRibbon(score)
  const streak = s.streak.count >= 2 ? ` · streak ${s.streak.count}${s.streak.multiplier > 1 ? ' ×2' : ''}` : ''
  const ribbon = next ? `${next.need} to ${next.name.toLowerCase()}` : 'Grand Champion!'
  const darts = s.tool === 'blaster' ? (s.reload > 0 ? ' · reloading' : ` · darts ${s.darts}`) : ''
  return `Round ${s.round} · ${ribbon}${streak}${darts}`
}

function onEnd(run: Run) {
  const s = run.data.session as RangeSession | undefined
  if (session === s) session = null
  if (!s) return
  s.offs.forEach((off) => off())
  s.canOffs.forEach((off) => off())
  equipTool(null)
}

export function registerHayBaleRange(hm: Heightmap): () => void {
  const offSign = registerHelperSign()
  const offGame = registerActivity({
    difficulty: RANGE_DIFFICULTY,
    id: RANGE_ID,
    name: 'Hay Bale Range',
    blurb: 'Knock cans, pop balloons, hit the bullseye. Win a ribbon.',
    place: 'targets',
    scoring: 'points',
    units: 'points',
    duration: ROUND_SECONDS * 2,
    leaveRadius: 14,
    goal: 'Score as many points as you can in two minutes.',
    rules: [
      'Cans 10, the gold can 30. Cans on top fall too.',
      'Bullseye: 50 in the middle, once every 3 seconds per board. Balloons 20.',
      'The blaster holds 6 darts, then reloads.',
      'Five hits in a row and every point counts double.',
      'After one minute things start moving.',
    ],
    controls: RANGE_CONTROLS,
    onStart: (run) => onStart(run, hm),
    onTick,
    onEnd,
    resultNote: (run) => {
      const r = ribbonFor(run.score)
      if (r) return `${r.name}!`
      const next = nextRibbon(run.score)!
      return `${next.need} more for a ${next.name.toLowerCase()}`
    },
  })
  return () => { offGame(); offSign() }
}

/** For test hooks. */
export function rangeState() {
  const s = session
  return s ? {
    round: s.round, tool: s.tool, level: s.level, wind: s.wind, streak: s.streak.count,
    critter: s.critter, finale: s.finale, clay: s.clayT >= 0,
    cansUp: s.cansUp.filter(Boolean).length, hits: s.hits, misses: s.misses,
    tinUp: getTarget(TIN_ID)?.up ?? false, darts: s.darts, resting: Object.keys(s.boardRest).filter((id) => s.boardRest[id] > 0), marks: Object.fromEntries(Object.entries(s.marks).map(([k, v]) => [k, v.length])),
  } : null
}
