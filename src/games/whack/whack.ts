/**
 * Garden Guard: whack-a-mole in the west field. Registers the game with
 * the activity framework (start card, countdown, clock, per-level bests) and
 * runs one WhackSession (rules.ts) per round, fed from the player's position
 * and E / click / pad RT. The garden, moles and mallet are drawn by
 * GardenScene.tsx, which reads `whack.session`.
 */
import type { Heightmap } from '../../terrain/heightmap'
import { registerActivity, setMeter, setMission, setScore, setStatus, shout, type Difficulty, type GameControl, type Run } from '../activities'
import { playClip, freezePlayer, playerRequests } from '../playerApi'
import { fx, juice, juiceState, pitchLadder } from '../fx'
import { feel, pushFeel } from './feel'
import { sfx } from '../../audio/sfx'
import { sampleHeight } from '../../terrain/heightmap'
import { frameInput } from '../../controls/frameInput'
import { player } from '../../player/motor'
import { TEST_MODE } from '../../debug/testHooks'
import {
  BED, BIG, CARROTS, LEAVE_RADIUS, LEVELS, LEVEL_ORDER, POINTS, ROUND, RUSH, START, WHACK_ID, WhackSession, holeAt, starsFor,
  type LevelId, type WhackPlayer,
} from './rules'

const KEY = 'farm-adventure:whack:level'
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
function load(): LevelId {
  const v = storage()?.getItem(KEY)
  return v === 'little' || v === 'guard' || v === 'storm' ? v : 'guard'
}
let level: LevelId = load()
export const whackLevel = () => level

/** Little farmer, Garden guard, Mole storm: bests per level, X on the card changes it. */
export const WHACK_DIFFICULTY: Difficulty = {
  label: "Who's guarding",
  levels: LEVEL_ORDER.map((id) => ({ id, name: LEVELS[id].name })),
  current: () => level,
  set: (id) => {
    level = id as LevelId
    try { storage()?.setItem(KEY, level) } catch { /* storage blocked */ }
  },
}

export const WHACK_CONTROLS: GameControl[] = [
  { key: 'E or click', pad: 'RT', label: 'swing the mallet' },
  { key: 'Space, then E', pad: 'A, then RT', label: 'ground slam' },
]

/** One little goal per round, shown as a chip under the score. */
type MissionKind = 'count' | 'streak' | 'gold' | 'hats' | 'saves'
interface Mission { kind: MissionKind; total: number; text: string }
const MISSIONS: Record<LevelId, Mission[]> = {
  little: [
    { kind: 'count', total: 10, text: 'Bonk 10 moles' },
    { kind: 'streak', total: 5, text: 'Get a Frenzy' },
    { kind: 'gold', total: 1, text: 'Bonk a gold mole' },
  ],
  guard: [
    { kind: 'count', total: 15, text: 'Bonk 15 moles' },
    { kind: 'streak', total: 8, text: '8 bonks in a row' },
    { kind: 'gold', total: 1, text: 'Bonk a gold mole' },
    { kind: 'hats', total: 2, text: 'Knock off 2 hard hats' },
    { kind: 'saves', total: 2, text: 'Stop 2 carrot thieves' },
  ],
  storm: [
    { kind: 'count', total: 20, text: 'Bonk 20 moles' },
    { kind: 'streak', total: 10, text: '10 bonks in a row' },
    { kind: 'gold', total: 2, text: 'Bonk 2 gold moles' },
    { kind: 'hats', total: 3, text: 'Knock off 3 hard hats' },
    { kind: 'saves', total: 3, text: 'Stop 3 carrot thieves' },
  ],
}
interface MissionRun { m: Mission; done: number; complete: boolean }

/** The bonk squeak climbs a note per bonk; a miss, an escape or the cat starts it again. */
const ladder = pitchLadder(12)
let currentMission: MissionRun | null = null

/** The running round, for the scene and the test hooks. */
export const whack = {
  session: null as WhackSession | null,
  hm: null as Heightmap | null,
  /** Where the character is and which way it moves, updated each tick. */
  facing: Math.PI,
  /** Tests (Node) can set the player here instead of the character. */
  testPlayer: null as WhackPlayer | null,
}

/** Swing on E (interact), a click or pad RT (fire). */
const swingPressed = (a: ReadonlySet<string>) => a.has('fire') || a.has('interact')

function playerNow(): WhackPlayer | null {
  if (whack.testPlayer) return whack.testPlayer
  const m = player.motor
  if (!m) return null
  const hv = Math.hypot(m.actualVel.x, m.actualVel.z)
  if (hv > 0.3) whack.facing = Math.atan2(m.actualVel.x, m.actualVel.z)
  return { x: m.pos.x, z: m.pos.z, facing: whack.facing, air: !m.grounded && m.airTime > 0.12 }
}

function onStart(run: Run) {
  const s = new WhackSession(level, TEST_MODE ? 7 : (Math.random() * 2 ** 31) | 0)
  whack.session = s
  run.data.session = s
  feel.queue.length = 0
  feel.hitStop = 0
  feel.rush = false
  ladder.miss()
  juice.clear()
  const list = MISSIONS[s.levelId]
  const mission: MissionRun = { m: list[TEST_MODE ? 0 : Math.floor(Math.random() * list.length)], done: 0, complete: false }
  run.data.mission = mission
  currentMission = mission
  setMission({ text: mission.m.text, done: 0, total: mission.m.total })
  whack.facing = Math.PI // walking in from the north, looking south over the bed
  // Look across the bed from the road side, a little higher than usual.
  playerRequests.view = { yaw: Math.PI, pitch: -0.42 }
}

/** Sounds, dust and callouts for what the rules did this frame. */
function play(s: WhackSession, mission: MissionRun | undefined) {
  const y = (i: number) => {
    const c = holeAt(i)
    return whack.hm ? sampleHeight(whack.hm, c.x, c.z) : 0
  }
  const bonks = s.events.filter((e) => e.kind === 'bonk')
  for (const e of s.events) {
    switch (e.kind) {
      case 'dust': { const c = holeAt(e.hole); fx.puff(c.x, y(e.hole) + 0.15, c.z, 0.35); sfx.dig(0.35); pushFeel({ kind: 'dust', hole: e.hole }); break }
      case 'pop': sfx.popUp(); pushFeel({ kind: 'pop', hole: e.hole }); break
      case 'peek': sfx.popUp(); break
      case 'swing': sfx.whoosh(0.5); break
      case 'slam': sfx.whoosh(0.9); sfx.thunk(1); juice.shake(0.12); pushFeel({ kind: 'slam' }); break
      case 'whiff': sfx.thunk(0.25); ladder.miss(); pushFeel({ kind: 'whiff' }); break
      case 'clank': { sfx.clank(0.9); juice.praise('Clank! Again!', 0.35, '#ffcf2e'); if (mission?.m.kind === 'hats') progress(mission, mission.done + 1); juice.shake(0.03); feel.hitStop = 0.05; pushFeel({ kind: 'clank', hole: e.hole }); break }
      case 'bonk': {
        const c = holeAt(e.hole), gold = e.moleKind === 'gold'
        sfx.thunk(0.9)
        sfx.squeak(ladder.next())
        // Hit-stop and a camera kick: the bonk lands.
        feel.hitStop = gold ? 0.12 : 0.08
        juice.shake(gold ? 0.07 : 0.045)
        pushFeel({ kind: 'bonk', hole: e.hole, points: e.points, moleKind: e.moleKind, combo: s.combo })
        if (gold) {
          sfx.ding(1)
          juice.punchFov(4)
          juice.flash(0.45, '#ffd23f')
          juice.sparkles(c.x, y(e.hole) + 0.6, c.z, 26, '#ffd23f', 3)
          juice.praise('Gold mole!', 0.9, '#ffd23f')
        } else if (e.late) juice.praise('Saved it!', 0.7, '#9be36b')
        else if (bonks.length >= 2 && e === bonks[0]) juice.praise(bonks.length === 2 ? 'Double bonk!' : bonks.length === 3 ? 'Triple bonk!' : `${bonks.length}x bonk!`, 0.6 + 0.15 * bonks.length, '#ffe27a')
        else if (bonks.length === 1 && s.combo > 1 && s.combo % BIG.streak !== 0 && s.combo % 3 === 0) juice.praise(`${s.combo} in a row!`, 0.5)
        else if (bonks.length === 1 && s.combo % BIG.streak !== 0) juice.praise('Bonk!', 0.3)
        if (mission) {
          const k = mission.m.kind
          if (k === 'count') progress(mission, s.bonks)
          else if (k === 'streak') progress(mission, s.combo)
          else if (k === 'gold' && gold) progress(mission, mission.done + 1)
          else if (k === 'saves' && e.late) progress(mission, mission.done + 1)
        }
        break
      }
      case 'cat': {
        sfx.mrrow()
        ladder.miss()
        juice.praise(`Not the cat! ${POINTS.cat}`, 0.6, '#ff8a7a')
        juice.shake(0.03)
        pushFeel({ kind: 'cat', hole: e.hole })
        playClip('Hit_Chest')
        freezePlayer(0.8)
        break
      }
      case 'steal': { const c = CARROTS[e.carrot]; fx.puff(BED.x + c.dx, (whack.hm ? sampleHeight(whack.hm, BED.x + c.dx, BED.z + c.dz) : 0) + 0.1, BED.z + c.dz, 0.4); sfx.tug(); ladder.miss(); shout('A mole grabbed a carrot!'); pushFeel({ kind: 'steal', hole: e.hole, carrot: e.carrot }); break }
      case 'escape': sfx.dig(0.25); ladder.miss(); break
      case 'big':
        // Frenzy: golden mallet, double points, a gold wash at the edges.
        sfx.fanfare()
        juice.praise('Frenzy!', 1, '#ffd23f')
        juice.punchFov(6)
        juice.flash(0.6, '#ffd23f')
        juice.tint('#ffb400', 0.45)
        break
      case 'bigOver': juice.tint(null); break
      case 'gone': break
    }
  }
  s.events.length = 0
}

function progress(m: MissionRun, done: number) {
  if (m.complete) return
  m.done = Math.min(m.m.total, Math.max(m.done, done))
  setMission({ text: m.m.text, done: m.done, total: m.m.total })
  if (m.done >= m.m.total) {
    m.complete = true
    sfx.fanfare()
    juice.praise('Mission done!', 1, '#9be36b')
    juice.flash(0.35, '#9be36b')
  }
}

/** Body clips for the swing and the slam, sped up and started late so the strike (lowest hand) lands at SWING.hitAt. */
const SWING_CLIP = { name: 'OverhandThrow', rate: 2.3, from: 0.08 }
const SLAM_CLIP = { name: 'Sword_Attack', rate: 2.3, from: 0.1 }

function onTick(run: Run, dt: number) {
  const s = run.data.session as WhackSession | undefined
  const p = playerNow()
  if (!s || !p) return
  // The body's overhead chop, sped up and started late so the hand comes down right at the hit (SWING.hitAt).
  if (swingPressed(frameInput.actions) && s.swing(p)) { const c = s.slamming ? SLAM_CLIP : SWING_CLIP; playClip(c.name, c) }
  // Turn to the mole while the swing's out.
  if (s.swinging && !whack.testPlayer) playerRequests.face = s.swingHeading
  s.tick(dt, run.elapsed, p)
  play(s, run.data.mission as MissionRun | undefined)
  setMeter(s.big > 0
    ? { fill: s.big / BIG.seconds, label: `Frenzy x2 · ${Math.ceil(s.big)}s`, hot: true }
    : { fill: (s.combo % BIG.streak) / BIG.streak, label: 'Frenzy', hot: false })
  if (feel.hitStop > 0) feel.hitStop = Math.max(0, feel.hitStop - dt)
  // The last seconds: the ground grumbles and the moles come faster.
  if (!feel.rush && run.elapsed >= ROUND - RUSH) {
    feel.rush = true
    sfx.rumble()
    juice.praise('Mole rush!', 0.9, '#ffb08a')
    juice.shake(0.05)
  }
  // The clock runs out this frame: carrots left are worth points.
  const over = run.elapsed >= ROUND || s.lost
  setScore(over ? s.finalScore() : s.score)
  if (over && !s.lost && s.carrotsLeft > 0 && !run.data.tallied) {
    run.data.tallied = true
    shout(`${s.carrotsLeft} ${s.carrotsLeft === 1 ? 'carrot' : 'carrots'} saved! +${s.carrotsLeft * POINTS.carrot}`)
    for (let i = 0; i < Math.min(3, s.carrotsLeft); i++) setTimeout(() => sfx.tally(i), i * 140)
  }
  if (s.lost) { shout('The moles got every carrot!'); run.elapsed = ROUND; return }
  setStatus(statusLine(s))
}

function statusLine(s: WhackSession) {
  const parts = [`Carrots ${s.carrotsLeft}/${CARROTS.length}`]
  if (s.dizzy > 0) parts.push('dizzy!')
  return parts.join(' · ')
}

function onEnd(run: Run) {
  const s = run.data.session as WhackSession | undefined
  if (whack.session === s) whack.session = null
  feel.rush = false
  feel.hitStop = 0
  juice.tint(null)
  currentMission = null
}

export function registerWhack(hm: Heightmap): () => void {
  whack.hm = hm
  return registerActivity({
    id: WHACK_ID,
    name: 'Garden Guard',
    blurb: 'Moles are after the carrots. Bonk them before they dive!',
    place: 'whack',
    start: { x: BED.x + START.dx, z: BED.z + START.dz, radius: START.radius },
    leaveRadius: LEAVE_RADIUS,
    scoring: 'points',
    units: 'points',
    duration: ROUND,
    difficulty: WHACK_DIFFICULTY,
    goal: 'Bonk moles for 45 seconds. Keep the carrots safe.',
    rules: [
      'Mole 10. Hard hat takes two bonks: 20. Gold mole 50.',
      "Don't bonk the barn cat: -20, and you get dizzy.",
      'Five bonks in a row: Frenzy! A golden mallet and double points.',
      'Each round has a little mission.',
      'A mole you miss takes a carrot. Each carrot left is 15 at the end.',
    ],
    controls: WHACK_CONTROLS,
    onStart,
    onTick,
    onEnd,
    resultNote: (run) => {
      const s = run.data.session as WhackSession | undefined
      if (!s) return ''
      const stars = starsFor(s.levelId, run.score)
      const bits = [`${s.bonks} ${s.bonks === 1 ? 'bonk' : 'bonks'}, ${s.carrotsLeft} ${s.carrotsLeft === 1 ? 'carrot' : 'carrots'} saved`]
      bits.push(stars ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}` : `${LEVELS[s.levelId].stars[0] - run.score} more for a star`)
      return bits.join(' · ')
    },
  })
}

/** For test hooks: what a player can see in the garden. */
export function whackState() {
  const s = whack.session
  if (!s) return null
  return {
    level: s.levelId,
    carrots: s.carrotsLeft,
    combo: s.combo,
    big: Math.round(s.big * 10) / 10,
    dizzy: s.dizzy > 0,
    bonks: s.bonks,
    swings: s.swings,
    swinging: s.swinging,
    rush: feel.rush,
    mission: currentMission ? { text: currentMission.m.text, done: currentMission.done, total: currentMission.m.total } : null,
    ladder: ladder.step,
    shown: { clods: juiceState.count.clod, popups: juiceState.count.popup, rings: juiceState.count.ring, tugs: feel.shown.tugs },
    holes: s.holes.map((h, i) => ({ ...holeAt(i), up: h.phase === 'up' || h.phase === 'rise', kind: h.kind })),
  }
}
