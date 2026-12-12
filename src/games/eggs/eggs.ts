/**
 * Egg Raid: be the rat snake from the rocks west of the farmyard and steal the
 * hens' eggs. Registers the game with the activity framework (start card,
 * countdown, clock, a best per level) and runs one EggSession (rules.ts) per
 * round, fed from the snake's position, coil (C / X), strike (Space / A) and
 * tasting the air (Q / B). The nest boxes, eggs and chickens are drawn by
 * EggScene.tsx, which reads `eggRaid.session`.
 */
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerActivity, setMission, setScore, setStatus, shout, type Difficulty, type Run } from '../activities'
import { freezePlayer, playerRequests } from '../playerApi'
import { juice, juiceState, pitchLadder } from '../fx'
import { sfx } from '../../audio/sfx'
import { player, type BodySpec } from '../../player/motor'
import { animalState, becomeAnimal, becomeHuman } from '../../animals/state'
import { animalGameControls } from '../../animals/controls'
import { ANIMALS } from '../../animals/animals'
import { SNAKE_LENGTH, snakeLook } from '../../animals/snakeModel'
import { TEST_MODE } from '../../debug/testHooks'
import { gameTimeout } from '../../debug/clock'
import { flock, type Chicken as Bird } from '../../world/chickens/flock'
import { BELLY_MAX, COOP, DEN, EGG_ID, LEAVE_RADIUS, LEVELS, LEVEL_ORDER, MISSION, ROUND, START, EggSession, inGrass, starsFor, type LevelId, type SnakeIn } from './rules'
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
const SHELL: Record<string, string> = { white: '#fbf6ea', brown: '#c98d58', blue: '#9fd3d6', gold: '#ffd23f', rotten: '#9aa74a' }

/** Eggs in a row since the last peck or trip home: each gulp a note higher. */
const gulpLadder = pitchLadder(8)
/** Seconds since the last bit of grass flicked up behind the snake. */
let rustleT = 0
/** Hens chasing you shed feathers now and then. */
let featherT = 0

/** Sounds, effects and callouts for what the rules did this frame: every moment stacks sound, bits, camera and words. */
function play(s: EggSession, snake: SnakeIn | null) {
  const m = player.motor
  const groundY = (x: number, z: number) => (eggRaid.hm ? sampleHeight(eggRaid.hm, x, z) : 0)
  for (const e of s.events) {
    switch (e.kind) {
      case 'gulp': {
        const p = gulpLadder.next()
        sfx.gulp(1, p)
        snakeLook.gulp = 1
        const big = e.egg === 'gold'
        // Shell bits fly off the nose; a little ring where the egg was.
        juice.clods(e.x, e.y + 0.06, e.z, big ? 14 : 8, SHELL[e.egg], big ? 2.2 : 1.4)
        juice.ring(e.x, e.y + 0.02, e.z, big ? 1.6 : 0.6, big ? '#ffd23f' : '#fff3c4')
        juice.shake(big ? 0.12 : 0.03)
        juice.punchFov(big ? 6 : 1.5)
        const pts = e.egg === 'gold' ? 3 : e.egg === 'blue' ? 2 : e.egg === 'rotten' ? 0 : 1
        if (pts) juice.popup(e.x, e.y + 0.6, e.z, `+${pts}`, e.belly > 1 ? `${e.belly} in your belly` : '', big ? '#ffd23f' : '#ffffff')
        if (big) {
          sfx.fanfare()
          juice.flash(0.6, '#ffd23f')
          juice.sparkles(e.x, e.y + 0.2, e.z, 24, '#ffd23f', 2.6)
          juice.praise('Golden egg!', 1, '#ffd23f')
          shout('The chickens run!')
        } else if (e.egg === 'rotten') {
          sfx.fail()
          juice.flash(0.35, '#9aa74a')
          juice.praise('Yuck!', 0.6, '#c9d77a')
          shout('A rotten egg. So slow...')
          gulpLadder.miss()
        } else if (e.egg === 'blue') {
          juice.sparkles(e.x, e.y + 0.15, e.z, 10, '#9fd3d6', 1.8)
          juice.praise('Blue egg! x2', 0.7, '#bfe9ec')
        } else if (e.belly >= BELLY_MAX) juice.praise('Belly full!', 0.8)
        else if (e.belly >= 3) juice.praise(EGG_WORDS[s.gulps % EGG_WORDS.length], 0.5)
        else shout(EGG_WORDS[s.gulps % EGG_WORDS.length])
        break
      }
      case 'full':
        if (once('full', 3)) shout('Belly full! Back to the rocks!')
        break
      case 'bank': {
        // A chime per egg, climbing, and a sparkle ring at the rocks.
        const y = groundY(DEN.x, DEN.z) + 0.3
        const chimes = pitchLadder(10)
        for (let i = 0; i < e.eggs; i++) gameTimeout(() => sfx.chime(chimes.next()), i * 110)
        if (e.eggs >= 3) gameTimeout(() => sfx.fanfare(), e.eggs * 110)
        juice.ring(DEN.x, y - 0.25, DEN.z, 1.4 + 0.4 * e.eggs, '#ffd23f')
        juice.sparkles(DEN.x, y, DEN.z, 6 + 4 * e.eggs, '#ffd23f', 2.2)
        juice.popup(DEN.x, y + 1.2, DEN.z, `+${e.points}`, `${e.eggs} ${e.eggs === 1 ? 'egg' : 'eggs'} home`, '#ffd23f')
        juice.shake(0.02 + 0.015 * e.eggs)
        if (e.eggs >= 3) { juice.punchFov(3 + e.eggs * 0.6); juice.flash(0.3, '#fff3c4') }
        juice.praise(e.eggs >= BELLY_MAX ? 'Full haul!' : e.eggs >= 3 ? 'Big haul!' : 'Safe home!', 0.4 + 0.12 * e.eggs)
        gulpLadder.miss()
        snakeLook.length = Math.min(MAX_LENGTH, SNAKE_LENGTH + GROW * s.banked)
        break
      }
      case 'mission': {
        const y = groundY(DEN.x, DEN.z) + 0.3
        sfx.fanfare()
        juice.flash(0.45, '#fff3c4')
        juice.sparkles(DEN.x, y + 0.4, DEN.z, 28, '#ffe680', 2.8)
        juice.praise(`Mission done! +${e.bonus}`, 0.9, '#ffe680')
        break
      }
      case 'sneaky': {
        if (!once('sneaky', 3)) break
        const y = groundY(e.x, e.z)
        sfx.chime(1.5)
        juice.sparkles(e.x, y + 0.5, e.z, 6, '#b9f0c0', 1.2)
        juice.praise('Sneaky!', 0.55, '#c9f5c4')
        break
      }
      case 'lay':
        if (snake && Math.hypot(snake.x - COOP.x, snake.z - COOP.z) < 30) {
          sfx.bawk(0.8)
          juice.sparkles(e.x, e.y + 0.15, e.z, 5, '#fff3c4', 0.9)
          if (once('lay', 6)) shout('Bawk! A new egg in the nest boxes')
        }
        break
      case 'refill':
        break
      case 'gold':
        sfx.ding(1)
        shout(`A golden egg by ${e.name}!`)
        juice.ring(e.x, e.y, e.z, 1.2, '#ffd23f')
        juice.sparkles(e.x, e.y + 0.3, e.z, 14, '#ffd23f', 2)
        break
      case 'alert': {
        const c = s.chickens[e.chicken]
        if (once(`alert${e.chicken}`, 2.5)) {
          sfx.squawk(c?.kind === 'rooster' ? 1.2 : 0.9)
          if (s.level.chase) { sfx.sting(c?.kind === 'rooster' ? 1.2 : 0.8); juice.shake(0.025) }
          if (c) juice.clods(c.x, groundY(c.x, c.z) + 0.35, c.z, 4, c.kind === 'rooster' ? '#b4532a' : '#f4efe6', 0.9)
        }
        if (s.level.chase && once('alertShout', 4)) {
          juice.praise(c?.kind === 'rooster' ? 'The rooster!' : 'Spotted!', 0.6, '#ffb4a0')
          shout(c?.kind === 'rooster' ? 'Run home or hide!' : 'Hide in the grass or run!')
        }
        break
      }
      case 'giveUp':
        sfx.cluck(0.7)
        if (once('giveUp', 3)) juice.praise('Got away!', 0.5, '#c9f5c4')
        break
      case 'peck': {
        sfx.squawk(1)
        sfx.thunk(0.5)
        juice.flash(0.5, '#ff4a3a')
        juice.shake(0.09)
        juice.punchFov(2.5)
        gulpLadder.miss()
        if (m && !eggRaid.testSnake) {
          // Knocked back away from the hen, with a little hop.
          const dx = m.pos.x - e.fromX, dz = m.pos.z - e.fromZ, d = Math.hypot(dx, dz) || 1
          m.vel.set((dx / d) * 3.2, 2.2, (dz / d) * 3.2)
          freezePlayer(0.45)
          juice.clods(m.pos.x, m.pos.y + 0.25, m.pos.z, 10, '#f4efe6', 1.6)
          if (e.lost) juice.clods(m.pos.x, m.pos.y + 0.2, m.pos.z, 6, '#fbf6ea', 1.3)
          juice.popup(m.pos.x, m.pos.y + 0.8, m.pos.z, e.lost ? '-1 egg' : 'Peck!', '', '#ff8a7a')
        }
        juice.praise('Peck!', 0.7, '#ff8a7a')
        shout(e.lost ? 'You coughed up an egg' : 'Shoo!')
        break
      }
      case 'chasedHome': {
        sfx.crow(1)
        juice.flash(0.8, '#ff4a3a')
        juice.shake(0.16)
        juice.punchFov(4)
        gulpLadder.miss()
        if (m && !eggRaid.testSnake && eggRaid.hm) {
          juice.clods(m.pos.x, m.pos.y + 0.25, m.pos.z, 16, '#b4532a', 1.8)
          const y = sampleHeight(eggRaid.hm, DEN.x + 1.2, DEN.z + 1.2) + 0.05
          m.teleport(new THREE.Vector3(DEN.x + 1.2, y, DEN.z + 1.2))
        }
        juice.praise('Cock-a-doodle-NO!', 0.9, '#ff8a7a')
        shout(`The rooster ran you home! Lost ${e.lost} ${e.lost === 1 ? 'egg' : 'eggs'}`)
        break
      }
      case 'flee':
        juice.tint('#ffd23f', 0.3)
        break
      case 'fleeOver':
        juice.tint(null)
        shout('The chickens are brave again!')
        break
    }
  }
  s.events.length = 0
}

/** Always-on motion: grass flicking up as you slither, feathers off a hen in a chase. */
function ambient(s: EggSession, dt: number) {
  const m = player.motor
  if (m && !eggRaid.testSnake && animalState.id === 'snake') {
    const speed = Math.hypot(m.vel.x, m.vel.z)
    rustleT += dt * speed
    if (rustleT > (inGrass(m.pos.x, m.pos.z) ? 0.35 : 0.9) && m.grounded) {
      rustleT = 0
      juice.clods(m.pos.x, m.pos.y + 0.04, m.pos.z, inGrass(m.pos.x, m.pos.z) ? 3 : 1, inGrass(m.pos.x, m.pos.z) ? '#8fae4f' : '#a58b62', 0.7)
    }
  }
  featherT += dt
  if (featherT > 0.3) {
    featherT = 0
    for (const c of s.chickens) {
      if (c.mode !== 'chase' && c.mode !== 'flee') continue
      const y = (eggRaid.hm ? sampleHeight(eggRaid.hm, c.x, c.z) : 0) + 0.35
      juice.clods(c.x, y, c.z, 1, c.kind === 'rooster' ? '#b4532a' : '#f4efe6', 0.6)
    }
  }
  snakeLook.gulp = Math.max(0, snakeLook.gulp - dt * 3)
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

/** The farm flock's birds this round's chickens are drawn as (hens in order, then the rooster). */
let birds: Bird[] = []
function claimBirds(s: EggSession) {
  flock.release('eggs')
  const near: [number, number] = [COOP.x, COOP.z]
  const hens = flock.claim('eggs', s.chickens.filter((c) => c.kind === 'hen').length, { near })
  const rooster = s.level.rooster ? flock.claim('eggs', 1, { rooster: true, near }) : []
  birds = [...hens, ...rooster]
  // Start the round's chickens where the claimed birds already stand, so nobody jumps.
  let h = 0
  for (const c of s.chickens) {
    const b = c.kind === 'rooster' ? rooster[0] : hens[h++]
    if (!b) continue
    c.x = b.x
    c.z = b.z
    c.tx = b.x
    c.tz = b.z
  }
}
/** Write the round's chickens onto the flock birds that draw them. */
function syncBirds(s: EggSession) {
  let h = 0
  for (const c of s.chickens) {
    const b = c.kind === 'rooster' ? birds.find((x) => x.kind === 'rooster') : birds.filter((x) => x.kind === 'hen')[h++]
    if (!b) continue
    b.x = c.x
    b.z = c.z
    // The rules face along (sin h, cos h); the flock along (cos, sin).
    b.heading = Math.atan2(Math.cos(c.heading), Math.sin(c.heading))
    b.speed = c.speed
    b.peck = c.peck
    b.flap = c.mode === 'flee' || c.mode === 'chase' ? 1 : c.mode === 'alert' ? 0.6 : c.mode === 'rest' ? 0.3 : 0
    b.lift = 0
    b.hidden = false
  }
}

function onStart(run: Run) {
  const hm = eggRaid.hm!
  becomeAnimal('snake')
  const s = new EggSession(level, TEST_MODE ? 11 : (Math.random() * 2 ** 31) | 0, eggSpots(hm))
  eggRaid.session = s
  if (!eggRaid.testSnake) claimBirds(s)
  eggRaid.quiet.clear()
  run.data.session = s
  snakeLook.length = SNAKE_LENGTH
  snakeLook.bulges = []
  gulpLadder.miss()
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
  ambient(s, dt)
  syncBirds(s)
  // Lumps: each egg slides from behind the head to the middle of the body and waits there.
  snakeLook.bulges = s.bellyAge.map((age, i) => Math.min(0.12 + age * 0.3, 0.52 - i * 0.075))
  // Each lump pops in big, wobbles, then settles.
  snakeLook.bulgeSize = s.bellyAge.map((age) => (age < 0.08 ? age / 0.08 : 1 + 0.55 * Math.exp(-(age - 0.08) * 5) * Math.cos((age - 0.08) * 14)))
  const m = player.motor
  if (m && !eggRaid.testSnake && animalState.id === 'snake') m.setBody(snakeBody(s.speedFactor()))
  setScore(s.score)
  setStatus(statusLine(s, snake))
  const mi = MISSION[s.levelId]
  setMission({ text: mi.text, done: s.mission.done ? mi.need : Math.min(mi.need, s.mission.have), total: mi.need })
}

function onEnd(run: Run) {
  const s = run.data.session as EggSession | undefined
  if (eggRaid.session === s) eggRaid.session = null
  flock.release('eggs')
  birds = []
  snakeLook.length = SNAKE_LENGTH
  snakeLook.bulges = []
  snakeLook.gulp = 0
  snakeLook.bulgeSize = []
  juice.tint(null)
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
      'Climb the hay bales by the coop to reach the nest boxes, or hunt the nests out in the yard.',
      'Each egg in your belly slows you down. Five is full.',
      'Hens see what is in front of them. Sneak behind, or coil (C) in long grass or under the coop.',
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
    mission: { ...s.mission },
    sneaky: s.sneaky,
    juice: { ...juiceState.count },
  }
}
