/**
 * Egg Raid: be the rat snake from the rocks by the little red barn and steal the
 * hens' eggs. Registers the game with the activity framework (start card,
 * countdown, clock, a best per level) and runs one EggSession (rules.ts) per
 * round, fed from the snake's position, coil (C / X), strike (Space / A) and
 * tasting the air (Q / B). The nest boxes, eggs and chickens are drawn by
 * EggScene.tsx, which reads `eggRaid.session`.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, setScore, setStatus, shout, type Difficulty, type Run } from '../activities'
import { freezePlayer, playerRequests } from '../playerApi'
import { fx } from '../fx'
import { sfx } from '../../audio/sfx'
import { player, type BodySpec } from '../../player/motor'
import { animalState, becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { ANIMALS } from '../../animals/animals'
import { SNAKE_LENGTH, snakeLook } from '../../animals/snakeModel'
import { TEST_MODE } from '../../debug/testHooks'
import { BELLY_MAX, COOP, DEN, EGG_ID, LEAVE_RADIUS, LEVELS, LEVEL_ORDER, ROUND, START, EggSession, starsFor, type LevelId, type SnakeIn } from './rules'
import { eggSpots } from './spots'

const KEY = 'farm-adventure:eggs:level'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
function load(): LevelId {
  const v = storage()?.getItem(KEY)
  return v === 'hatchling' || v === 'rat' || v === 'king' ? v : 'rat'
}
let level: LevelId = load()

/** Hatchling, Rat snake, King of the coop: a best per level, X on the card changes it. */
export const EGG_DIFFICULTY: Difficulty = {
  label: 'Which snake',
  levels: LEVEL_ORDER.map((id) => ({ id, name: LEVELS[id].name })),
  current: () => level,
  set: (id) => {
    level = id as LevelId
    try { storage()?.setItem(KEY, level) } catch { /* storage blocked */ }
  },
}

/** The running round, for the scene and the test hooks. */
export const eggRaid = {
  session: null as EggSession | null,
  hm: null as Heightmap | null,
  /** Node tests drive the session with this instead of the character. */
  testSnake: null as SnakeIn | null,
  /** Seconds left of the last callout's cooldown, per kind, so a hen's squawks don't pile up. */
  quiet: new Map<string, number>(),
}

/** The snake gets this much longer for every egg banked, up to MAX_LENGTH. */
const GROW = 0.08
const MAX_LENGTH = 2.6

// Slower snakes for a full belly: the snake's own body with its speeds scaled (cached, so setBody sees the same object).
const slowBodies = new Map<number, BodySpec>()
function snakeBody(factor: number): BodySpec {
  const base = ANIMALS.snake.body
  const k = Math.round(factor * 100) / 100
  if (k >= 0.995) return base
  let b = slowBodies.get(k)
  if (!b) {
    const m = base.move
    slowBodies.set(k, (b = { ...base, move: { ...m, walk: m.walk * k, jog: m.jog * k, sprint: m.sprint * k, swim: m.swim * k, swimSprint: m.swimSprint * k, jumpForward: m.jumpForward * k } }))
  }
  return b
}

function snakeNow(): SnakeIn | null {
  if (eggRaid.testSnake) return eggRaid.testSnake
  const m = player.motor
  if (!m || animalState.id !== 'snake') return null
  return { x: m.pos.x, y: m.pos.y, z: m.pos.z, coiled: m.crouching, striking: !m.grounded && !m.swimming, sensing: animalState.senseT > 0 }
}

/** A callout at most this often for a kind of thing (hens squawking, a full belly). */
function once(kind: string, seconds: number) {
  if ((eggRaid.quiet.get(kind) ?? 0) > 0) return false
  eggRaid.quiet.set(kind, seconds)
  return true
}

const EGG_WORDS = ['Gulp!', 'Down it goes!', 'Slurp!', 'Mmm, egg!']

/** Sounds, effects and callouts for what the rules did this frame. */
function play(s: EggSession, snake: SnakeIn | null) {
  const m = player.motor
  for (const e of s.events) {
    switch (e.kind) {
      case 'gulp':
        sfx.gulp()
        fx.pop(e.x, e.y + 0.08, e.z, e.egg === 'gold' ? '#ffd23f' : e.egg === 'rotten' ? '#9aa74a' : '#fff6dc', e.egg === 'gold' ? 0.6 : 0.3)
        if (e.egg === 'gold') { sfx.fanfare(); shout('Golden egg! The chickens run!') }
        else if (e.egg === 'rotten') { sfx.fail(); shout('Yuck! A rotten egg. So slow...') }
        else if (e.egg === 'blue') shout('A blue egg: worth 2!')
        else shout(e.belly >= BELLY_MAX ? 'Belly full! Back to the rocks!' : EGG_WORDS[s.gulps % EGG_WORDS.length])
        break
      case 'full':
        if (once('full', 3)) shout('Belly full! Back to the rocks!')
        break
      case 'bank':
        if (e.eggs >= 3) sfx.fanfare()
        else sfx.ding(0.8)
        fx.pop(DEN.x, (eggRaid.hm ? sampleHeight(eggRaid.hm, DEN.x, DEN.z) : 0) + 0.4, DEN.z, '#ffd23f', 0.7)
        shout(`Safe home! ${e.eggs} ${e.eggs === 1 ? 'egg' : 'eggs'}, +${e.points}`)
        snakeLook.length = Math.min(MAX_LENGTH, SNAKE_LENGTH + GROW * s.banked)
        break
      case 'lay':
        if (snake && Math.hypot(snake.x - COOP.x, snake.z - COOP.z) < 30) { sfx.bawk(0.8); if (once('lay', 6)) shout('Bawk! A new egg in the nest boxes') }
        break
      case 'refill':
        break
      case 'gold':
        sfx.ding(1)
        shout(`A golden egg by ${e.name}!`)
        fx.pop(e.x, e.y + 0.3, e.z, '#ffd23f', 0.6)
        break
      case 'alert':
        if (once(`alert${e.chicken}`, 2.5)) sfx.squawk(s.chickens[e.chicken]?.kind === 'rooster' ? 1.2 : 0.9)
        if (s.level.chase && once('alertShout', 4)) shout(s.chickens[e.chicken]?.kind === 'rooster' ? 'The rooster saw you!' : 'A hen saw you! Hide or run!')
        break
      case 'giveUp':
        sfx.cluck(0.7)
        break
      case 'peck': {
        sfx.squawk(1)
        sfx.thunk(0.5)
        if (m && !eggRaid.testSnake) {
          // Knocked back away from the hen, with a little hop.
          const dx = m.pos.x - e.fromX, dz = m.pos.z - e.fromZ, d = Math.hypot(dx, dz) || 1
          m.vel.set((dx / d) * 3.2, 2.2, (dz / d) * 3.2)
          freezePlayer(0.45)
          fx.pop(m.pos.x, m.pos.y + 0.25, m.pos.z, '#f4efe6', 0.45)
        }
        shout(e.lost ? 'Peck! You coughed up an egg' : 'Peck! Shoo!')
        break
      }
      case 'chasedHome': {
        sfx.crow(1)
        if (m && !eggRaid.testSnake && eggRaid.hm) {
          fx.pop(m.pos.x, m.pos.y + 0.25, m.pos.z, '#c4622d', 0.6)
          const y = sampleHeight(eggRaid.hm, DEN.x + 1.2, DEN.z + 1.2) + 0.05
          m.teleport(new THREE.Vector3(DEN.x + 1.2, y, DEN.z + 1.2))
        }
        shout(`The rooster ran you home! Lost ${e.lost} ${e.lost === 1 ? 'egg' : 'eggs'}`)
        break
      }
      case 'flee':
        break
      case 'fleeOver':
        shout('The chickens are brave again!')
        break
    }
  }
  s.events.length = 0
}

function statusLine(s: EggSession, snake: SnakeIn | null) {
  const parts = [`Belly ${s.belly.length}/${BELLY_MAX}`]
  if (s.belly.length >= BELLY_MAX) parts.push('back to the rocks!')
  else if (snake && (s.level.guide || snake.sensing)) {
    const e = nearestEgg(s, snake)
    if (e) parts.push(`egg ${Math.max(1, Math.round(e.d))} m`)
  }
  if (s.flee > 0) parts.push(`chickens running ${Math.ceil(s.flee)}s`)
  else if (s.slow > 0) parts.push('yucky tummy')
  return parts.join(' · ')
}

/** The nearest egg still in a nest (not rotten), and how far. */
export function nearestEgg(s: EggSession, p: { x: number; z: number }) {
  let best: { i: number; d: number } | null = null
  s.eggs.forEach((e, i) => {
    if (!e.alive || e.kind === 'rotten') return
    const d = Math.hypot(e.x - p.x, e.z - p.z)
    if (!best || d < best.d) best = { i, d }
  })
  return best as { i: number; d: number } | null
}

function onStart(run: Run) {
  const hm = eggRaid.hm!
  becomeAnimal('snake')
  const s = new EggSession(level, TEST_MODE ? 11 : (Math.random() * 2 ** 31) | 0, eggSpots(hm))
  eggRaid.session = s
  eggRaid.quiet.clear()
  run.data.session = s
  snakeLook.length = SNAKE_LENGTH
  snakeLook.bulges = []
  // Look from the rocks over to the hen house.
  const vx = COOP.x - START.x, vz = COOP.z - START.z
  playerRequests.view = { yaw: Math.atan2(-vx, -vz), pitch: -0.32 }
  sfx.crow(0.6)
}

function onTick(run: Run, dt: number) {
  const s = run.data.session as EggSession | undefined
  if (!s) return
  for (const [k, v] of eggRaid.quiet) eggRaid.quiet.set(k, v - dt)
  const snake = snakeNow()
  // Something turned you back into you (shouldn't happen mid-game): be the snake again.
  if (!snake && !eggRaid.testSnake && animalState.id !== 'snake') becomeAnimal('snake')
  if (!snake) return
  s.tick(dt, run.elapsed, snake)
  play(s, snake)
  // Lumps: each egg slides from behind the head to the middle of the body and waits there.
  snakeLook.bulges = s.bellyAge.map((age, i) => Math.min(0.12 + age * 0.3, 0.52 - i * 0.075))
  const m = player.motor
  if (m && !eggRaid.testSnake && animalState.id === 'snake') m.setBody(snakeBody(s.speedFactor()))
  setScore(s.score)
  setStatus(statusLine(s, snake))
}

function onEnd(run: Run) {
  const s = run.data.session as EggSession | undefined
  if (eggRaid.session === s) eggRaid.session = null
  snakeLook.length = SNAKE_LENGTH
  snakeLook.bulges = []
  if (!eggRaid.testSnake) becomeHuman()
}

export function registerEggRaid(hm: Heightmap): () => void {
  eggRaid.hm = hm
  return registerActivity({
    id: EGG_ID,
    name: 'Egg Raid',
    blurb: "Be the chicken snake. Steal the hens' eggs and get home!",
    place: 'snake-den',
    start: { x: START.x, z: START.z, radius: START.radius },
    leaveRadius: LEAVE_RADIUS,
    scoring: 'points',
    units: 'eggs',
    duration: ROUND,
    difficulty: EGG_DIFFICULTY,
    goal: 'Swallow eggs and bring them back to the rocks. 2½ minutes.',
    rules: [
      'Eggs count when you bring them home to the rocks.',
      'Each egg in your belly slows you down. Five is full.',
      'A hen that sees you will chase and peck. Coil (C) in long grass to hide.',
      'Blue egg 2, golden egg 3 and the chickens run. Rotten eggs: yuck!',
    ],
    controls: animalGameControls('snake'),
    onStart,
    onTick,
    onEnd,
    resultNote: (run) => {
      const s = run.data.session as EggSession | undefined
      if (!s) return ''
      const stars = starsFor(s.levelId, run.score)
      const bits = [`${s.banked} ${s.banked === 1 ? 'egg' : 'eggs'} home`]
      if (s.lost) bits.push(`${s.lost} lost to pecks`)
      bits.push(stars ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}` : `${LEVELS[s.levelId].stars[0] - run.score} more for a star`)
      return bits.join(' · ')
    },
  })
}

/** For test hooks: what a player can see around the hen house. */
export function eggRaidState() {
  const s = eggRaid.session
  if (!s) return null
  const r = (v: number) => Math.round(v * 100) / 100
  return {
    level: s.levelId,
    belly: s.belly.length,
    banked: s.banked,
    score: s.score,
    pecks: s.pecks,
    flee: r(s.flee),
    slow: s.slow > 0,
    length: r(snakeLook.length),
    eggs: s.eggs.map((e) => ({ x: r(e.x), y: r(e.y), z: r(e.z), kind: e.kind, alive: e.alive, box: e.nest < s.spots.boxes.length })),
    chickens: s.chickens.map((c) => ({ kind: c.kind, x: r(c.x), z: r(c.z), mode: c.mode })),
    den: { x: DEN.x, z: DEN.z, r: DEN.r },
  }
}
