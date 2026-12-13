/**
 * Moomoo's Flea Market: a furniture sliding puzzle on the workshop floor. You play as
 * Moomoo, the kids' grandmother: push and pull the furniture until the treasure at the back
 * slides out of the roll-up door. A run is a Market Day of three orders (rooms).
 * The rules are rules.ts; the board, the furniture, Moomoo and the camera are FleaScene.tsx.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { finishActivity, registerActivity, setScore, setStatus, shout, type ActivitySpec, type Difficulty, type GameControl, type Run } from '../activities'
import { juice, juiceState, pitchLadder } from '../fx'
import { sfx } from '../../audio/sfx'
import { frameInput } from '../../controls/frameInput'
import { TEST_MODE } from '../../debug/testHooks'
import { gameTimeout } from '../../debug/clock'
import { FleaSession, SHAPES, orderCoins, orderStars, type LevelId, type Room } from './rules'
import { ROOMS } from './levels'
import { RING, cellWorld } from './board'
import { flea } from './state'
import { askHint, dropHint } from './hint'

export const FLEA_ID = 'flea-market'
const ORDERS = 3
/**
 * Seconds for the whole Market Day per level (Little has no clock). A perfect run needs about
 * 260 presses on Normal and 530 on Pro (tools/check-fleamarket.ts counts them), so these leave time to think.
 */
const CLOCK: Record<LevelId, number | undefined> = { little: undefined, normal: 300, pro: 480 }
/** The hint is for Little and Normal; Pro works it out alone. */
const HINTS: Record<LevelId, boolean> = { little: true, normal: true, pro: false }
/** States the hint may search before it gives up. */
const HINT_CAP = 1_000_000
/** Seconds of SOLD before the next order comes in. */
const SOLD_PAUSE = 2.2
/** Holding a direction: first repeat after this, then every REPEAT seconds. */
const HOLD = 0.3
const REPEAT = 0.17
/** Seconds to hold Backspace / B to start the order again. */
const RESTART_HOLD = 0.8

const LEVEL_ORDER: LevelId[] = ['little', 'normal', 'pro']
const LEVEL_NAMES: Record<LevelId, string> = { little: 'Little', normal: 'Normal', pro: 'Pro' }
const KEY = 'farm-adventure:flea:level'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
function load(): LevelId {
  const v = storage()?.getItem(KEY)
  return v === 'little' || v === 'normal' || v === 'pro' ? v : 'little'
}
let level: LevelId = load()
let spec: ActivitySpec | null = null

export const FLEA_DIFFICULTY: Difficulty = {
  label: "Who's helping",
  levels: LEVEL_ORDER.map((id) => ({ id, name: LEVEL_NAMES[id] })),
  current: () => level,
  set: (id) => {
    level = id as LevelId
    if (spec) spec.duration = CLOCK[level]
    try { storage()?.setItem(KEY, level) } catch { /* storage blocked */ }
  },
}

const FLEA_CONTROLS: GameControl[] = [
  { key: 'WASD / arrows', pad: 'Left stick or D-pad', label: 'walk, push' },
  { key: 'Space', pad: 'A', label: 'grab / let go' },
  { key: 'Z or X', pad: 'X', label: 'undo (free)' },
  { key: 'F', pad: 'Y', label: 'hint' },
  { key: 'Hold Backspace', pad: 'Hold B', label: 'start order again' },
]

/** One sold (or unsold) order, for the results card. */
interface OrderResult { moves: number; par: number; coins: number; stars: number }
interface FleaRun { rooms: Room[]; orders: OrderResult[]; coins: number; bonus: number }

/** Each slide in a row (no bonk, no undo) plays one note higher. */
const ladder = pitchLadder(10)
/** Held direction and its repeat timer. */
const held = { dx: 0, dy: 0, t: 0, restart: 0 }

/** Take the hint off the board and forget any question still being thought about. */
function clearHint() {
  flea.hint = null
  dropHint()
}

/** Three rooms for the day, no repeats (in test mode the first three, in order). */
function pickRooms(lv: LevelId): Room[] {
  const pile = [...ROOMS[lv]]
  if (!TEST_MODE) for (let i = pile.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pile[i], pile[j]] = [pile[j], pile[i]] }
  return pile.slice(0, ORDERS)
}

function startOrder(fr: FleaRun, k: number) {
  flea.order = k
  flea.session = new FleaSession(fr.rooms[k])
  clearHint()
  flea.wobble = fr.rooms[k].pieces.map(() => 0)
  flea.soldPause = 0
  ladder.miss()
  held.dx = held.dy = 0
}

function onStart(run: Run) {
  const lv = (run.level as LevelId | null) ?? level
  flea.level = lv
  const fr: FleaRun = { rooms: pickRooms(lv), orders: [], coins: 0, bonus: 0 }
  run.data.flea = fr
  flea.active = true
  juice.clear()
  startOrder(fr, 0)
  setScore(0)
  shout(`Order 1: ${the(fr.rooms[0].pieces[0].n)}!`)
}

/** The direction held this frame, one axis only (the stronger one). */
function heldDir(): [number, number] {
  const { moveX: x, moveY: y } = frameInput
  if (Math.max(Math.abs(x), Math.abs(y)) < 0.5) return [0, 0]
  return Math.abs(x) >= Math.abs(y) ? [Math.sign(x), 0] : [0, -Math.sign(y)]
}

/**
 * A D-pad press on a controller: one square. The pad's D-pad sends actions, not movement
 * (up emote1, down animalPicker, left emote2, right emote3 in controls/input.ts).
 */
function dpadStep(a: ReadonlySet<string>): [number, number] | null {
  if (!frameInput.gamepad) return null
  if (a.has('emote1')) return [0, -1]
  if (a.has('animalPicker')) return [0, 1]
  if (a.has('emote2')) return [-1, 0]
  if (a.has('emote3')) return [1, 0]
  return null
}

/** A step on a fresh press, then repeats while the direction is held. */
function stepFromInput(dt: number): [number, number] | null {
  const [dx, dy] = heldDir()
  if (!dx && !dy) { held.dx = held.dy = 0; return null }
  if (dx !== held.dx || dy !== held.dy) { held.dx = dx; held.dy = dy; held.t = HOLD; return [dx, dy] }
  held.t -= dt
  if (held.t > 0) return null
  held.t += REPEAT
  return [dx, dy]
}

const groundY = () => (hmRef ? sampleHeight(hmRef, RING.x, RING.z) : 0)
let hmRef: Heightmap | null = null

/** Middle of piece i in the world (for dust and sparkles). */
function pieceWorld(s: FleaSession, i: number) {
  const p = s.pieces[i]
  const cs = SHAPES[p.s]
  const cx = p.x + cs.reduce((a, c) => a + c[0], 0) / cs.length
  const cy = p.y + cs.reduce((a, c) => a + c[1], 0) / cs.length
  return cellWorld(s.room.H, cx, cy)
}

/** Sounds, dust and callouts for what Moomoo did this frame. */
function play(s: FleaSession, fr: FleaRun, run: Run) {
  const y = groundY() + 0.2
  for (const e of s.events) {
    switch (e.kind) {
      case 'slide': {
        const size = SHAPES[s.pieces[e.piece].s].length
        sfx.thunk(0.35 + 0.12 * size)
        sfx.squeak(ladder.next())
        const w = pieceWorld(s, e.piece)
        juice.dust(w.x, y, w.z, 3 + size * 2, '#b59a76', 0.9, 0.1 + 0.03 * size)
        clearHint()
        break
      }
      case 'bonk':
        sfx.thunk(0.18)
        flea.wobble[e.piece] = 0.35
        ladder.miss()
        break
      case 'wall': sfx.thunk(0.1); break
      case 'grab': sfx.pickup(); break
      case 'hands': sfx.whoosh(0.25); break
      case 'release': sfx.pop(); break
      case 'undo': sfx.whoosh(0.35); ladder.miss(); clearHint(); break
      case 'sold': {
        const par = s.room.par
        const coins = orderCoins(s.moves, par)
        const stars = orderStars(s.moves, par)
        fr.orders.push({ moves: s.moves, par, coins, stars })
        fr.coins += coins
        setScore(fr.coins)
        const door = cellWorld(s.room.H, -1, (s.room.door[0] + s.room.door[1]) / 2)
        sfx.fanfare()
        juice.praise(stars === 3 ? 'SOLD! Perfect!' : 'SOLD!', 1, '#ffd23f')
        juice.flash(0.35, '#ffd23f')
        juice.sparkles(door.x, y + 0.6, door.z, 30, '#ffd23f', 3)
        juice.popup(door.x, y + 1.6, door.z, `+${coins}`, '★'.repeat(stars), '#ffe27a')
        for (let i = 0; i < 3; i++) gameTimeout(() => sfx.tally(i), 300 + i * 140)
        flea.soldPause = SOLD_PAUSE
        if (fr.orders.length >= ORDERS) {
          const left = run.spec.duration !== undefined ? Math.max(0, Math.floor(run.spec.duration - run.elapsed)) : 0
          if (left > 0) { fr.bonus = left; fr.coins += left; setScore(fr.coins); shout(`Time left: +${left} coins`) }
        }
        break
      }
    }
  }
  s.events.length = 0
}

function onTick(run: Run, dt: number) {
  const fr = run.data.flea as FleaRun | undefined
  const s = flea.session
  if (!fr || !s) return
  for (let i = 0; i < flea.wobble.length; i++) flea.wobble[i] = Math.max(0, flea.wobble[i] - dt)
  if (flea.soldPause > 0) {
    flea.soldPause -= dt
    if (flea.soldPause <= 0) {
      if (fr.orders.length >= ORDERS) { finishActivity(); return }
      startOrder(fr, fr.orders.length)
      shout(`Order ${flea.order + 1}: ${the(fr.rooms[flea.order].pieces[0].n)}!`)
    }
    setStatus(statusLine())
    return
  }
  const a = frameInput.actions
  if (a.has('jump')) s.toggleGrab()
  if (a.has('toggleWalk') || a.has('toggleCrouch') || a.has('driveMode')) s.undo()
  // Hold Backspace / pad B to start the order again (a hold, so a stray press can't wipe it).
  if (frameInput.letGo) {
    held.restart += dt
    if (held.restart >= RESTART_HOLD) { held.restart = -Infinity; s.restart(); clearHint(); ladder.miss(); shout('Order started again') }
  } else held.restart = 0
  if (a.has('toggleFly') && !a.has('doubleTap')) {
    if (!HINTS[flea.level]) shout('No hints on Pro!')
    else {
      shout('Moomoo is thinking…')
      askHint(s, HINT_CAP, (move) => {
        if (flea.session !== s) return
        flea.hint = move
        shout(move ? hintText() : 'Try undo (Z) or start again')
      })
    }
  }
  const step = dpadStep(a) ?? stepFromInput(dt)
  if (step) s.step(step[0], step[1])
  play(s, fr, run)
  setStatus(statusLine())
}

/** "the couch", but "Grandpa's radio" as it is. */
const the = (n: string) => (n.includes("'") ? n : `the ${n.toLowerCase()}`)

function hintText() {
  const h = flea.hint
  if (!h) return ''
  const way = h.dx < 0 ? 'toward the door' : h.dx > 0 ? 'to the back' : h.dy < 0 ? 'up' : 'down'
  const name = the(flea.session?.pieces[h.piece].n ?? 'it')
  return h.how === 'push' ? `Push ${name} ${way}` : `Grab ${name} and ${h.how === 'pull' ? 'pull' : 'slide'} it ${way}`
}

function statusLine() {
  const s = flea.session
  if (!s) return ''
  const parts = [`Order ${flea.order + 1}/${ORDERS}`, `moves ${s.moves} · par ${s.room.par}`]
  if (s.grab >= 0) parts.push(`holding ${the(s.pieces[s.grab].n)}`)
  else if (s.hands) parts.push('hands out')
  return parts.join(' · ')
}

function onEnd() {
  clearHint()
  flea.active = false
  flea.session = null
  flea.soldPause = 0
  held.dx = held.dy = 0
}

export function registerFleaMarket(hm: Heightmap): () => void {
  hmRef = hm
  spec = {
    id: FLEA_ID,
    name: "Moomoo's Flea Market",
    blurb: "Be Moomoo: shuffle the furniture and get the treasure out of the workshop door.",
    place: FLEA_ID,
    start: { x: RING.x, z: RING.z, radius: RING.radius },
    leaveRadius: 25,
    scoring: 'points',
    units: 'coins',
    duration: CLOCK[level],
    difficulty: FLEA_DIFFICULTY,
    goal: 'Slide the glowing treasure out of the door. Three orders make a Market Day.',
    rules: [
      'Walk into furniture to push it. Grab it to pull it or slide it along.',
      'Furniture never turns. Bumping costs nothing, and undo is free.',
      'Each order pays 100 coins, 2 less for every move over par.',
      'Normal and Pro: every second left is a coin. Pro has no hints.',
    ],
    controls: FLEA_CONTROLS,
    onStart,
    onTick,
    onEnd,
    resultNote: (run) => {
      const fr = run.data.flea as FleaRun | undefined
      if (!fr) return ''
      if (!fr.orders.length) return 'No orders sold this time'
      return fr.orders.map((o) => '★'.repeat(o.stars) + '☆'.repeat(3 - o.stars)).join('  ')
    },
    resultStats: (run) => {
      const fr = run.data.flea as FleaRun | undefined
      if (!fr) return []
      const stats = [
        { label: 'Orders sold', value: `${fr.orders.length}/${ORDERS}` },
        { label: 'Perfect orders', value: fr.orders.filter((o) => o.stars === 3).length },
      ]
      if (fr.bonus) stats.push({ label: 'Time bonus', value: `+${fr.bonus}` })
      return stats
    },
  }
  return registerActivity(spec)
}

/** For test hooks and bots: what a player can see on the board. */
export function fleaState() {
  const s = flea.session
  if (!flea.active || !s) return null
  return {
    level: flea.level,
    order: flea.order,
    W: s.room.W,
    H: s.room.H,
    door: s.room.door,
    par: s.room.par,
    moves: s.moves,
    sold: s.sold,
    soldPause: flea.soldPause > 0,
    moo: { ...s.moo },
    grab: s.grab,
    hands: s.hands,
    pieces: s.pieces.map((p) => ({ s: p.s, n: p.n, x: p.x, y: p.y, gone: p.gone })),
    hint: flea.hint,
    ladder: ladder.step,
    shown: { popups: juiceState.count.popup },
  }
}
