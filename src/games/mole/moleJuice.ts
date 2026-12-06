/**
 * The mole's fun layer (Ivan's Gallop recipe): every moment fires sound,
 * particles, camera and text together, using the shared kit in ../fx.ts.
 *   Worms: a chime one note higher per worm in a row, sparkles and a "+1".
 *   A worm streak fills the Dig Frenzy meter: 5 s of faster digging with gold spray.
 *   The hawk: "Close call!" when you dive just in time, a red flash when it swoops.
 *   Pop-ups: a small FOV punch and a ring of dirt. Treasure: flash, sparkles, a short
 *   beat, then the "n of 3" card.
 *   Worm Hunt: a mission chip each round, and praise as the streak grows.
 * Node-safe (the kit only touches the DOM when there is one).
 */
import { juice, pitchLadder } from '../fx'
import { addPoints, setMeter, setMission, shout } from '../activities'
import { sfx } from '../../audio/sfx'

export const FRENZY = {
  /** Worms in a row to fill the meter (golden worms count 2). */
  fill: 5,
  secs: 5,
  /** Digging speed while it runs. */
  boost: 1.4,
  /** A streak breaks if no worm for this long. */
  gap: 6,
}

type MissionKind = 'noHawk' | 'gold' | 'frenzy' | 'streak'
const MISSIONS: Record<MissionKind, { text: string; total: number }> = {
  noHawk: { text: 'Eat 5 worms without the hawk', total: 5 },
  gold: { text: 'Eat 2 golden worms', total: 2 },
  frenzy: { text: 'Start a Dig Frenzy', total: 1 },
  streak: { text: 'Eat 8 worms in a row', total: 8 },
}
const ORDER: MissionKind[] = ['noHawk', 'gold', 'frenzy', 'streak']
const MISSION_KEY = 'farm-adventure:mole:mission'
/** Bonus worms for finishing the round's mission. */
export const MISSION_BONUS = 3

const PRAISE: [number, string][] = [[3, 'Nice!'], [5, 'Wormtastic!'], [8, 'Worm wizard!'], [12, 'Mole legend!']]

const ladder = pitchLadder(12)

export const moleJuice = {
  /** Worms in a row now, and when the last one was eaten (mole.time). */
  streak: 0,
  lastEat: -99,
  /** Meter toward the frenzy, 0..FRENZY.fill. */
  charge: 0,
  /** Seconds of Dig Frenzy left. */
  frenzy: 0,
  frenzies: 0,
  /** The Worm Hunt round's mission, and progress. */
  mission: null as MissionKind | null,
  done: 0,
  missionDone: false,
  /** Worms since the hawk last swooped (the "without the hawk" mission). */
  sinceSwoop: 0,
  golds: 0,
  /** The treasure card waits a beat after the find. */
  card: '',
  cardT: 0,
  sparkT: 0,
  hunt: false,
}

function resetStreak() {
  moleJuice.streak = 0
  ladder.miss()
  if (moleJuice.frenzy <= 0) moleJuice.charge = 0
}

export function resetMoleJuice() {
  Object.assign(moleJuice, { streak: 0, lastEat: -99, charge: 0, frenzy: 0, frenzies: 0, done: 0, missionDone: false, sinceSwoop: 0, golds: 0, card: '', cardT: 0, sparkT: 0 })
  ladder.miss()
  juice.tint(null)
}

/** A Worm Hunt round starts: pick the next mission in turn. */
export function startRound() {
  resetMoleJuice()
  const store = globalThis.localStorage
  const n = Number(store?.getItem(MISSION_KEY) ?? 0) || 0
  store?.setItem(MISSION_KEY, String(n + 1))
  moleJuice.mission = ORDER[n % ORDER.length]
  moleJuice.hunt = true
  showHud()
}

export function endRound() {
  moleJuice.hunt = false
  moleJuice.mission = null
  resetMoleJuice()
  setMission(null)
  setMeter(null)
}

function progress(): number {
  switch (moleJuice.mission) {
    case 'noHawk': return moleJuice.sinceSwoop
    case 'gold': return moleJuice.golds
    case 'frenzy': return moleJuice.frenzies
    case 'streak': return moleJuice.streak
    default: return 0
  }
}

function showHud() {
  if (!moleJuice.hunt) return
  const m = moleJuice.mission ? MISSIONS[moleJuice.mission] : null
  if (m) {
    if (!moleJuice.missionDone) moleJuice.done = Math.max(moleJuice.done, Math.min(m.total, progress()))
    setMission({ text: m.text, done: moleJuice.missionDone ? m.total : moleJuice.done, total: m.total })
  }
  setMeter(moleJuice.frenzy > 0
    ? { fill: moleJuice.frenzy / FRENZY.secs, label: 'DIG FRENZY!', hot: true }
    : { fill: moleJuice.charge / FRENZY.fill, label: 'Frenzy', hot: false })
}

function checkMission(x: number, y: number, z: number) {
  const m = moleJuice.mission ? MISSIONS[moleJuice.mission] : null
  if (!m || moleJuice.missionDone || progress() < m.total) return
  moleJuice.missionDone = true
  sfx.fanfare()
  juice.praise('Mission done!', 0.9, '#bff28a')
  juice.ring(x, y, z, 1.4, '#bff28a')
  addPoints(MISSION_BONUS, `Mission done! +${MISSION_BONUS}`)
}

/** A worm eaten at (x, y, z). Returns the streak. */
export function onEat(x: number, y: number, z: number, gold: boolean, now: number) {
  if (now - moleJuice.lastEat > FRENZY.gap) resetStreak()
  moleJuice.lastEat = now
  moleJuice.streak++
  moleJuice.sinceSwoop++
  if (gold) moleJuice.golds++
  const pitch = ladder.next()
  sfx.slurp(gold, pitch)
  juice.sparkles(x, y + 0.1, z, gold ? 16 : 8, gold ? '#ffd23f' : '#ff9fb0', gold ? 2.4 : 1.6)
  const s = moleJuice.streak
  juice.popup(x, y + 0.7, z, gold ? '+3' : '+1', s >= 3 ? `${s} in a row!` : '', gold ? '#ffd23f' : '#ffffff')
  juice.shake(gold ? 0.03 : 0.01)
  if (gold) { juice.punchFov(2.5); juice.ring(x, y, z, 0.9, '#ffd23f') }
  const praise = PRAISE.find(([n]) => n === s)
  if (praise) juice.praise(praise[1], 0.35 + s * 0.05)
  else if (gold) juice.praise('Golden worm!', 0.6, '#ffd23f')
  // Fill the frenzy meter (not while one is running).
  if (moleJuice.frenzy <= 0) {
    moleJuice.charge = Math.min(FRENZY.fill, moleJuice.charge + (gold ? 2 : 1))
    if (moleJuice.charge >= FRENZY.fill) startFrenzy(x, y, z)
  }
  checkMission(x, y, z)
  showHud()
  return s
}

function startFrenzy(x: number, y: number, z: number) {
  moleJuice.frenzy = FRENZY.secs
  moleJuice.frenzies++
  moleJuice.charge = 0
  sfx.fanfare()
  juice.punchFov(6)
  juice.shake(0.06)
  juice.flash(0.45, '#ffd23f')
  juice.tint('#ffcf4a', 0.3)
  juice.ring(x, y, z, 2, '#ffd23f')
  juice.sparkles(x, y + 0.1, z, 20, '#ffd23f', 3)
  juice.praise('Dig Frenzy!', 1, '#ffd23f')
}

export function onPop(x: number, y: number, z: number) {
  juice.punchFov(2.2)
  juice.ring(x, y, z, 0.8, '#c9a27a')
  juice.clods(x, y + 0.05, z, 8, '#6e4b30', 1.6)
}

export function onDive(x: number, y: number, z: number) {
  juice.clods(x, y + 0.05, z, 5, '#6e4b30', 1.2)
}

/** The hawk gave up because you dug in; `near` 0..1 is how close it had got. */
export function onHawkMissed(x: number, y: number, z: number, near: number) {
  if (near < 0.55) return
  juice.praise('Close call!', 0.5 + near * 0.3, '#bfe8ff')
  juice.shake(0.03)
  juice.ring(x, y, z, 1.1, '#bfe8ff')
  sfx.whoosh(0.5)
}

export function onSwoop(x: number, y: number, z: number) {
  juice.flash(0.7, '#e0402a')
  juice.shake(0.1)
  juice.punchFov(4)
  juice.clods(x, y + 0.05, z, 10, '#6e4b30', 2)
  moleJuice.sinceSwoop = 0
  resetStreak()
  endFrenzy()
  showHud()
}

/** A deep-dig treasure: the flash now, the "n of 3" card after a beat. */
export function onTreasure(card: string) {
  sfx.fanfare()
  juice.flash(0.6, '#ffe27a')
  juice.praise('Treasure!', 0.9, '#ffe27a')
  moleJuice.card = card
  moleJuice.cardT = 0.7
}

function endFrenzy() {
  if (moleJuice.frenzy <= 0) return
  moleJuice.frenzy = 0
  juice.tint(null)
}

/** Every tick while you're the mole. Returns the digging speed multiplier. */
export function tickMoleJuice(dt: number, now: number, at: { x: number; y: number; z: number; digging: boolean }) {
  if (moleJuice.cardT > 0 && (moleJuice.cardT -= dt) <= 0) { shout(moleJuice.card); moleJuice.card = '' }
  if (moleJuice.streak > 0 && now - moleJuice.lastEat > FRENZY.gap) { resetStreak(); showHud() }
  if (moleJuice.frenzy > 0) {
    moleJuice.frenzy -= dt
    // Gold dirt flying off the paws.
    if (at.digging && (moleJuice.sparkT -= dt) <= 0) {
      moleJuice.sparkT = 0.08
      juice.sparkles(at.x, at.y + 0.05, at.z, 2, '#ffd23f', 1.3)
    }
    if (moleJuice.frenzy <= 0) { endFrenzy(); sfx.popUp() }
    showHud()
  }
  return moleJuice.frenzy > 0 ? FRENZY.boost : 1
}
