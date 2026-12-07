/**
 * The playable mole, live: the den molehill in the north hay field where you
 * become the mole, worms to find, the hawk, and the switch into the deep dig.
 * Pure TypeScript (no React, store or Rapier), so Node checks drive it with
 * tickMole(); MoleView.tsx draws it and Player.tsx hands over the controls.
 *
 *   initMole(hm)        once, registers the den ("E · be the mole")
 *   tickMole(dt, input) every frame while mole.active
 */
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../../terrain/heightmap'
import { layout } from '../../world/layout'
import { registerInteractable } from '../interact'
import { activeRun, addPoints, cancelActivity } from '../activities'
import { fx } from '../fx'
import { sfx } from '../../audio/sfx'
import { createDigMap, type DigMap } from './digMap'
import { MoleSim } from './moleSim'
import { WormField, WORMS } from './worms'
import { Hawk } from './hawk'
import { CELL, COLS, DeepDig, TREASURE_NAME, TREASURES, foundTreasures } from './deepDig'
import { tuning } from './level'
import { moleJuice, onDive, onEat, onHawkMissed, onPop, onSwoop, onTreasure, resetMoleJuice, tickMoleJuice } from './moleJuice'

/** The den molehill: on the north hay field, south of the county road (Ivan, 2026-12-06: away from the house). */
export const DEN = { x: 40, z: -440 }
export const HUNT_ID = 'worm-hunt'

/** Deep dig is refused on ground steeper than this (the slice is drawn flat). */
const DEEP_MAX_SLOPE = 20
/** Seconds between steps while the stick is held in the deep dig. */
const DEEP_REPEAT = 0.18
const PUFF_EVERY = 0.35

export type MoleMode = '' | 'under' | 'up' | 'deep'

export interface MoleTickInput {
  /** World-space wish direction on the ground (from the camera and stick), length 0..1. */
  wishX: number
  wishZ: number
  fast: boolean
  /** This frame's pressed actions (frameInput.actions). */
  actions: ReadonlySet<string>
  /** Raw stick for the side-on deep dig: x right, y up. */
  stickX?: number
  stickY?: number
}

/** What the scene does when you become the mole or stop being it (hide the character, put it back). */
export interface MoleHost {
  become(): void
  leave(x: number, y: number, z: number): void
}

export const mole = {
  active: false,
  hm: null as Heightmap | null,
  dig: null as DigMap | null,
  sim: null as MoleSim | null,
  worms: null as unknown as WormField,
  hawk: new Hawk(),
  deep: null as DeepDig | null,
  /** Where the mole went down into the deep dig; it comes back up here. */
  deepFrom: { x: 0, z: 0 },
  /** Worms eaten on the surface since becoming the mole. */
  eaten: 0,
  /** The Worm Hunt is on (worms gather round the den, golden ones count 3). */
  hunt: false,
  /** Ignore actions on the next tick (the E that made you the mole). */
  skipInput: false,
  /** Camera yaw the view keeps (radians, as Player's camYaw), and pitch (negative looks down). */
  camYaw: 0,
  camPitch: -0.6,
  /** A short line for the prompt ("Too hard: gravel"), and how long it stays. */
  message: '',
  messageT: 0,
  host: null as MoleHost | null,
  puffT: 0,
  deepT: 0,
  deepHeld: false,
  /** Seconds the mole has been played, and when things last happened (for the view's squash, shake and rumble). */
  time: 0,
  popAt: -9,
  diveAt: -9,
  bonkAt: -9,
  eatAt: -9,
  eatGold: false,
  swoopAt: -9,
  treasureAt: -9,
  screechT: 0,
}

export function moleMode(): MoleMode {
  if (!mole.active || !mole.sim) return ''
  if (mole.deep) return 'deep'
  return mole.sim.under ? 'under' : 'up'
}

function say(text: string, secs = 2) {
  mole.message = text
  mole.messageT = secs
}

/** Register the den. Returns a function that removes it. */
export function initMole(hm: Heightmap): () => void {
  mole.hm = hm
  mole.dig = createDigMap(hm)
  mole.sim = new MoleSim(hm, mole.dig)
  mole.sim.place(DEN.x, DEN.z, true)
  mole.worms = new WormField(mole.dig)
  const off = registerInteractable({
    id: 'mole-den',
    x: DEN.x,
    z: DEN.z,
    radius: 1.8,
    label: () => (mole.active || activeRun() ? null : 'be the mole'),
    use: () => becomeMole(DEN.x, DEN.z),
  })
  return () => {
    leaveMole()
    off()
  }
}

export function becomeMole(x: number, z: number) {
  const sim = mole.sim
  if (!sim || mole.active) return
  sim.place(x, z, true)
  sim.addHill()
  sim.events.length = 0
  mole.worms.clear(1 + Math.floor(Math.random() * 1e6))
  mole.hawk.reset()
  mole.eaten = 0
  mole.deep = null
  mole.active = true
  mole.skipInput = true
  mole.camPitch = -0.6
  say('You are the mole! Find the worms.', 3)
  mole.host?.become()
  sfx.dig()
}

/** Back to yourself, standing where the mole was. Ends a Worm Hunt that's on. */
export function leaveMole() {
  const sim = mole.sim
  if (!mole.active || !sim) return
  mole.active = false
  mole.deep = null
  if (sim.under) sim.addHill()
  mole.host?.leave(sim.x, sim.ground() + 0.05, sim.z)
  if (activeRun()?.spec.id === HUNT_ID) cancelActivity()
  sim.boost = 1
  resetMoleJuice()
  sfx.popUp()
}

/** C / X under soft ground: dig down into the side-on slice. */
export function enterDeep(): boolean {
  const sim = mole.sim, dig = mole.dig, hm = mole.hm
  if (!mole.active || !sim || !dig || !hm || mole.deep) return false
  if (!sim.under) { say('Dig in first (Space), then dig deep'); return false }
  if (dig.at(sim.x, sim.z).level > 1) { say(`Too hard to dig deep: ${dig.at(sim.x, sim.z).why}`); return false }
  if (slopeDegrees(hm, sim.x, sim.z, 2) > DEEP_MAX_SLOPE) { say('Too steep to dig deep here'); return false }
  const tree = dig.treeNear(sim.x, sim.z, 6)
  // The slice runs west-east under the mole: column COLS/2 is right under it.
  const rootCol = tree ? Math.min(COLS - 1, Math.max(0, Math.round(COLS / 2 + (tree.x - sim.x) / CELL))) : -1
  mole.deep = new DeepDig(sim.x, sim.z, rootCol, nearCreek(sim.x, sim.z, 25))
  mole.deepFrom = { x: sim.x, z: sim.z }
  mole.deepT = 0
  mole.deepHeld = false
  sfx.dig(1)
  return true
}

function nearCreek(x: number, z: number, r: number) {
  for (const c of layout.creeks) for (const p of c.points) if (Math.abs(p[0] - x) < r && Math.abs(p[1] - z) < r && Math.hypot(p[0] - x, p[1] - z) < r) return true
  return false
}

function leaveDeep() {
  const sim = mole.sim
  if (!sim || !mole.deep) return
  mole.deep = null
  sim.place(mole.deepFrom.x, mole.deepFrom.z, true)
  sim.addHill()
  say('Back near the surface')
  sfx.popUp()
}

export function tickMole(dt: number, inp: MoleTickInput) {
  const sim = mole.sim
  if (!mole.active || !sim) return
  const acts = mole.skipInput ? new Set<string>() : inp.actions
  mole.skipInput = false
  mole.time += dt
  mole.messageT = Math.max(0, mole.messageT - dt)
  if (mole.messageT === 0) mole.message = ''

  if (acts.has('interact')) { leaveMole(); return }
  // Streaks, the Dig Frenzy, the treasure card's beat (moleJuice.ts).
  sim.boost = tickMoleJuice(dt, mole.time, { x: sim.x, y: sim.ground(), z: sim.z, digging: !mole.deep && sim.under && sim.speed > 0.1 })
  if (mole.deep) { tickDeep(dt, inp, acts); return }
  if (acts.has('toggleCrouch')) { if (enterDeep()) return }
  if (acts.has('seatDrop')) {
    mole.worms.sense = WORMS.senseTime
    say('Sniff, sniff... worms!')
    sfx.pickup()
  }

  // The level (Easy / Pro, level.ts) sets the hawk and how easy worms are to catch.
  const tune = tuning()
  mole.hawk.after = tune.hawkAfter
  mole.hawk.closeIn = tune.hawkCloseIn
  mole.worms.eatRadius = tune.eatRadius

  sim.step(dt, { wishX: inp.wishX, wishZ: inp.wishZ, fast: inp.fast, pop: acts.has('jump') })
  for (const e of sim.events) {
    if (e.type === 'bonk') { mole.bonkAt = mole.time; say(`Too hard: ${e.why}`); if (e.why.includes('rock')) sfx.clink(); else sfx.thunk(0.4) }
    else if (e.type === 'noDive') say(`Can't dig into ${e.why}`)
    else if (e.type === 'pop') { mole.popAt = mole.time; sfx.popUp(); fx.puff(sim.x, sim.ground(), sim.z, 0.3); onPop(sim.x, sim.ground(), sim.z) }
    else if (e.type === 'dive') { mole.diveAt = mole.time; sfx.dig(); fx.puff(sim.x, sim.ground(), sim.z, 0.25); onDive(sim.x, sim.ground(), sim.z) }
  }
  sim.events.length = 0

  // Dirt kicked up while burrowing.
  mole.puffT -= dt
  if (sim.under && sim.speed > 0 && mole.puffT <= 0) {
    mole.puffT = PUFF_EVERY
    fx.puff(sim.x, sim.ground() + 0.05, sim.z, 0.12)
    sfx.dig(0.3)
  }

  // Worms: round the den during the hunt, round the mole otherwise.
  const away = { x: sim.x, z: sim.z, minR: 3 }
  if (mole.hunt) mole.worms.maintain(DEN.x, DEN.z, 24, 20, 3, away)
  else mole.worms.maintain(sim.x, sim.z, 25, 10, 0, away)
  mole.worms.tick(dt)
  if (sim.under) {
    for (const f of mole.worms.flee(sim.x, sim.z, tune.shyRadius)) fx.puff(f.x, sim.ground(), f.z, 0.2)
    const w = mole.worms.eatAt(sim.x, sim.z)
    if (w) {
      mole.eaten++
      mole.eatAt = mole.time
      mole.eatGold = w.gold
      onEat(w.x, sim.ground(), w.z, w.gold, mole.time)
      fx.pop(w.x, sim.ground() + 0.1, w.z, w.gold ? '#f0c86a' : '#d98a8a', 0.4)
      if (mole.hunt) addPoints(w.gold ? 3 : 1, w.gold ? 'Golden worm! +3' : 'Slurp! +1')
      else say(w.gold ? 'A golden worm!' : 'Slurp!', 1)
    }
  }

  // The hawk (it comes in from where the camera looks, so you see it coming).
  const was = mole.hawk.state
  const near = mole.hawk.closeness
  mole.hawk.startAngle = mole.camYaw + Math.PI
  if (mole.hawk.step(dt, sim)) {
    const run = activeRun()
    mole.swoopAt = mole.time
    const lose = mole.hunt && run ? Math.min(tune.hawkTakes, run.score) : 0
    if (lose > 0) addPoints(-lose, `The hawk snatched ${lose} worm${lose > 1 ? 's' : ''}!`)
    onSwoop(sim.x, sim.ground(), sim.z)
    say(mole.dig!.at(sim.x, sim.z).level < 2 ? 'Swoosh! Dig in when you see the shadow.' : 'Swoosh! Scurry onto the grass and dig in.', 3)
    fx.puff(sim.x, sim.ground(), sim.z, 0.4)
    if (mole.dig!.at(sim.x, sim.z).level < 2) sim.dive()
    else sim.upFor = 0 // on gravel you can't dive: give a moment to scurry off before it comes back
    sim.events.length = 0
  } else if (was === 'circling' && mole.hawk.state === 'leaving') {
    onHawkMissed(sim.x, sim.ground(), sim.z, near)
  } else if (was === 'away' && mole.hawk.state === 'circling') {
    sfx.screech(0.5)
    mole.screechT = 0
    say('A hawk! Dig back in (Space)', 3)
  } else if (mole.hawk.state === 'circling') {
    // It calls again as it closes in, louder and more often.
    const near = mole.hawk.closeness
    mole.screechT += dt
    if (mole.screechT > 2.2 - near * 1.4) { mole.screechT = 0; sfx.screech(0.5 + near * 0.8) }
  }
}

function tickDeep(dt: number, inp: MoleTickInput, acts: ReadonlySet<string>) {
  const deep = mole.deep!
  if (acts.has('toggleCrouch') || acts.has('jump')) { leaveDeep(); return }
  deep.tick(dt)
  const sx = inp.stickX ?? 0, sy = inp.stickY ?? 0
  const dc = Math.abs(sx) > 0.5 && Math.abs(sx) >= Math.abs(sy) ? Math.sign(sx) : 0
  const dr = dc === 0 && Math.abs(sy) > 0.5 ? -Math.sign(sy) : 0
  // A short still beat after a treasure find, before the card.
  if ((dr || dc) && moleJuice.cardT <= 0) {
    mole.deepT -= dt
    if (!mole.deepHeld || mole.deepT <= 0) {
      mole.deepHeld = true
      mole.deepT = DEEP_REPEAT
      const before = deep.eaten, found = deep.found
      const r = deep.move(dr, dc)
      if (r === 'dug') sfx.dig(0.5)
      else if (r === 'blocked') sfx.clink()
      else if (r === 'roots') sfx.thunk(0.3)
      if (deep.eaten > before) sfx.slurp()
      if (!found && deep.found) {
        mole.treasureAt = mole.time
        const n = foundTreasures().length
        onTreasure(n >= TREASURES.length ? 'All three treasures found!' : `Treasure! ${n} of ${TREASURES.length}`)
        say(`${TREASURE_NAME[deep.found]}! It goes on the shelf by the molehill.`, 5)
      }
    }
  } else {
    mole.deepHeld = false
    mole.deepT = 0
  }
  if (deep.exited) leaveDeep()
}

/** Height of the mole's body for the renderer (under: 0.18 m down). */
export function moleY() {
  const sim = mole.sim
  return sim && mole.hm ? sampleHeight(mole.hm, sim.x, sim.z) - (sim.under ? 0.18 : 0) : 0
}
