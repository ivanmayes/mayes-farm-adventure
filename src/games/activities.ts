/**
 * Mini games ("activities"): one shared lifecycle so every game gets the same
 * start spot, countdown, timer, score, results card and saved best.
 *
 *   registerActivity({
 *     id: 'flip-challenge', name: 'Flip challenge', blurb: 'Most flips in 30 seconds',
 *     start: { x: -146, z: -512 }, scoring: 'points', duration: 30,
 *     onStart: (run) => { ... }, onTick: (run, dt) => { ... }, onEnd: (run) => { ... },
 *   })
 *
 * A game adds points with addPoints(), ends early with finishActivity() (a race
 * crossing the line) or failActivity(), and reads activeRun() for its state.
 * Pure TypeScript: the HUD reads useActivityHud, the scene draws start rings
 * from listActivities(), and Node tests can drive it with tickActivities(dt).
 */
import { create } from 'zustand'
import { registerInteractable } from './interact'
import { emitGameEvent } from './events'
import { sfx } from '../audio/sfx'
import { placeById } from '../world/places'
import { gameNow } from '../debug/clock'
import { freezePlayer } from './playerApi'
import { fileScore, noteLastPlayed, readBoard, type ScoreRow } from './scoreboard'
import { playerName } from './players'
import { celebrate } from './celebrate'
import { checkUnlocks, standingOf, type Unlock } from './unlocks'
import { useWorld } from '../world/store'

export type Scoring = 'time' | 'points'
export type Phase = 'countdown' | 'running' | 'done'

export interface ActivitySpec {
  id: string
  name: string
  /** One line under the name on the start prompt and the results card. */
  blurb: string
  /** Its spot in src/world/places.ts (map marker, fast travel). The start ring goes there unless `start` says otherwise. */
  place?: string
  /** Where you start it: a glowing ring on the ground (radius default 2.5 m). Omit both to start only from code. */
  start?: { x: number; z: number; radius?: number }
  /** Walk (or drive) further than this from the start while it runs and it's cancelled. Default: never. */
  leaveRadius?: number
  /** 'time': lower is better (races). 'points': higher is better. */
  scoring: Scoring
  /** Seconds the round lasts (points games), or a cut-off (time games). */
  duration?: number
  /** Countdown seconds before "Go!" (default 3, 0 for none). */
  countdown?: number
  /** Unit after a points score, e.g. 'flips', 'cans'. */
  units?: string
  /** Decimal places for a points score (a jump of 5.3 m). Default 0. */
  decimals?: number
  /** No score, clock or best: just play (Free swing). End it with cancelActivity(). */
  scoreless?: boolean
  /**
   * Games that share one start ring: E opens one card with a tab per game (LB / RB or
   * the arrow keys switch). The ring comes from the member with the lowest `order`,
   * and the card opens on the last tab played.
   */
  group?: { id: string; name: string; tab: string; order: number }
  /** A setting row on the start card that X changes. For a difficulty use `difficulty` instead. */
  cardOption?: { label: string; value: () => string; cycle: () => void }
  /**
   * The game's difficulty (Easy / Pro, Little / Normal / Pro ...). Bests are kept per level
   * (`farm-adventure:best:<id>@<level>`), X on the start card changes it, and the card's
   * score board shows every level's best with the current one lit. Every game with levels sets this.
   */
  difficulty?: Difficulty
  /** The game's own keys, shown in a strip bottom left while it runs (quit is always added) and on the start card. */
  controls?: GameControl[]
  /** How to win, one short line for the start card ("Spell nothing: land every trick in order"). */
  goal?: string
  /** The rules, a few short lines for the start card. */
  rules?: string[]
  onStart?: (run: Run) => void
  /** Hold the player still until Go (a race, a bull ride): no head start. */
  holdForGo?: boolean
  /** Every frame while running (not during the countdown). */
  onTick?: (run: Run, dt: number) => void
  /** A line for the results card under the score ("Blue ribbon!"); called when a run finishes or fails. */
  resultNote?: (run: Run, result: Result) => string
  /** A medal for the result card (gold, silver or bronze), if the game gives them. */
  resultBadge?: (run: Run, result: Result) => 'gold' | 'silver' | 'bronze' | null
  /** One-press retry: while the result card is up, E / Y starts the same game again, no start card. */
  quickRetry?: boolean
  /**
   * Up to 3 stat tiles for the results card ("Best streak 7", "Flips 12", "Top speed 31 km/h").
   * Pick the numbers a kid would brag about; the score itself is already the big number.
   */
  resultStats?: (run: Run, result: Result) => ResultStat[]
  /** Always called when the run ends: finished, out of time, failed or cancelled. Clean up here. */
  onEnd?: (run: Run, result: Result | null) => void
  /**
   * Raced against others in the shared farm (src/net/lobby.ts): starting it while someone else
   * is in the farm opens a lobby, and everyone who joins starts on one countdown. 'race' is a
   * race course (each racer brings their own ride), 'drone' a drone time trial.
   */
  multiplayer?: 'race' | 'drone'
}

/**
 * The shared farm's say before a run starts (src/net/lobby.ts): return true to take over
 * (it opens or joins a lobby and starts the run itself, with `viaLobby`).
 */
export const startGate: { fn: ((spec: ActivitySpec) => boolean) | null } = { fn: null }

/** A registered activity by id. */
export const activitySpec = (id: string): ActivitySpec | null => specs.get(id) ?? null

/** A game's difficulty levels, easiest first, and where the game keeps the chosen one. */
export interface Difficulty {
  /** The card row's label: "Who's bouncing", "Helper". */
  label: string
  levels: { id: string; name: string }[]
  current: () => string
  set: (id: string) => void
}

/** One line of a game's controls strip: keyboard key, gamepad button, what it does. */
export interface GameControl { key: string; pad: string; label: string }
/** Every game ends the same way. Walking out of the game's area also quits. */
export const QUIT_CONTROL: GameControl = { key: 'R', pad: 'Start', label: 'quit game' }

export interface Run {
  spec: ActivitySpec
  phase: Phase
  /** Seconds since Go (0 during the countdown). */
  elapsed: number
  /** Countdown seconds left before Go. */
  countdown: number
  score: number
  /** The difficulty level the run started on (null: the game has none). Its best is saved under it. */
  level: string | null
  /** Free space for the game's own state. */
  data: Record<string, unknown>
}

/** One stat tile on the results card. */
export interface ResultStat { label: string; value: string | number }

export interface Result {
  /** Seconds for 'time', points for 'points'. */
  value: number
  completed: boolean
  best: number | null
  newBest: boolean
  /** The level the run was played on, and its name ("Pro"); null for games without levels. */
  level: string | null
  levelName: string | null
  /** Who played (the character's name), and where the run landed on that level's family board. */
  player: string
  /** 1-based place on the board, or null (not finished, or not in the top 5). */
  rank: number | null
  /** First on the board, beating whoever was first before. */
  record: boolean
  /** Beat this player's own best. */
  personalBest: boolean
  /** The board after this run, best first. */
  board: ScoreRow[]
  /** Rewards this run unlocked for the player ("Gold scarf"). */
  unlocked: Unlock[]
}

/** What the HUD shows; updated on every change, at most ~10 times a second for the clock. */
export interface ActivityHud {
  id: string | null
  name: string
  units: string
  scoring: Scoring
  decimals: number
  scoreless: boolean
  phase: Phase | null
  countdown: number
  clock: number
  timeLeft: number | null
  score: number
  best: number | null
  /** The running game's level name ("Pro"), shown with its best; '' when it has none. */
  levelName: string
  /** The chase line while a game runs: "12 pts to beat Cora", then "New record!" once passed; '' when there's nothing to chase. */
  chase: string
  /** The chase has been won this run (the panel lights up). */
  chaseWon: boolean
  /** A short shout in the middle of the screen ("+10", "Gate 3/8"), cleared after a moment. */
  callout: string
  calloutAt: number
  /** A line under the score that stays up while the game runs ("Next: Back flip", "x1.5 streak"). */
  status: string
  /** This round's little mission ("Bonk 2 gold moles"), progress and target; null hides the chip. */
  mission: { text: string; done: number; total: number } | null
  /** A streak meter 0..1 filling toward a power-up, with its label; null hides it. `hot` while the power-up runs. */
  meter: { fill: number; label: string; hot: boolean } | null
  /** The running game's controls strip, quit last. Empty when no game runs. */
  controls: GameControl[]
  /** The game whose start card is open (rules, controls, Start or Cancel), or null. */
  briefing: string | null
  /** Bumped when the card's option row changes, so the card redraws. */
  cardTick: number
  result: (Result & { id: string; name: string; blurb: string; note?: string; badge?: 'gold' | 'silver' | 'bronze' | null; retry?: boolean; stats: ResultStat[] }) | null
}

export const useActivityHud = create<ActivityHud>(() => ({
  id: null, name: '', units: '', scoring: 'points', decimals: 0, scoreless: false, phase: null, countdown: 0, clock: 0, timeLeft: null, score: 0, best: null, levelName: '', chase: '', chaseWon: false,
  callout: '', calloutAt: 0, status: '', mission: null, meter: null, controls: [], briefing: null, cardTick: 0, result: null,
}))

const specs = new Map<string, ActivitySpec>()
const offs = new Map<string, () => void>()
let run: Run | null = null
let hudClock = 0

// ---- Saved bests (one per difficulty level) ----
const LEGACY_BEST_KEY = (id: string) => `farm-adventure:best:${id}`
export const BEST_KEY = (id: string, level: string | null) => (level ? `farm-adventure:best:${id}@${level}` : LEGACY_BEST_KEY(id))
const storage = () => (typeof localStorage !== 'undefined' ? localStorage : null)
function readNum(key: string): number | null {
  try {
    const v = storage()?.getItem(key)
    return v == null || !Number.isFinite(Number(v)) ? null : Number(v)
  } catch {
    return null
  }
}
function writeNum(key: string, v: number) {
  try {
    storage()?.setItem(key, String(v))
  } catch {
    /* storage blocked: the best lasts this visit only */
  }
}
/** The level the game is on now, or null when it has no levels. */
export function levelOf(spec: ActivitySpec): string | null {
  const d = spec.difficulty
  if (!d) return null
  const cur = d.current()
  return d.levels.some((l) => l.id === cur) ? cur : d.levels[0]?.id ?? null
}
export const levelName = (spec: ActivitySpec, level: string | null) => spec.difficulty?.levels.find((l) => l.id === level)?.name ?? ''
/** A game's saved best on `level` (default: the level it's on now). */
export function bestFor(id: string, level?: string | null): number | null {
  const spec = specs.get(id)
  const lv = level === undefined ? (spec ? levelOf(spec) : null) : level
  return readNum(BEST_KEY(id, lv))
}
/** Every level's best, easiest first, for a score board. Games without levels get one row. */
export function bestsByLevel(spec: ActivitySpec): { level: string | null; name: string; best: number | null; current: boolean }[] {
  const d = spec.difficulty
  if (!d) return [{ level: null, name: '', best: readNum(BEST_KEY(spec.id, null)), current: true }]
  const cur = levelOf(spec)
  return d.levels.map((l) => ({ level: l.id, name: l.name, best: readNum(BEST_KEY(spec.id, l.id)), current: l.id === cur }))
}
/** A level's family board, best first (an old nameless best shows as "Old record"). */
export function boardFor(spec: ActivitySpec, level: string | null): ScoreRow[] {
  return readBoard(spec.id, level, spec.scoring, readNum(BEST_KEY(spec.id, level)))
}
/** Games with score boards, for the Records room: one entry per game (grouped games each count). */
export const scoredActivities = () => listActivities().filter((s) => !s.scoreless)

function saveBest(id: string, level: string | null, v: number) {
  writeNum(BEST_KEY(id, level), v)
}
/**
 * A best saved before bests were split by level moves to `level` (default: the level the game
 * is on now, the likeliest one it was set on), unless that level already has one.
 */
export function adoptLegacyBest(id: string, level: string, legacyId = id) {
  try {
    const s = storage()
    const old = s?.getItem(LEGACY_BEST_KEY(legacyId))
    if (old == null) return
    if (s!.getItem(BEST_KEY(id, level)) == null) s!.setItem(BEST_KEY(id, level), old)
    s!.removeItem(LEGACY_BEST_KEY(legacyId))
  } catch {
    /* storage blocked: nothing to move */
  }
}
export const isBetter = (s: Scoring, a: number, b: number | null) => b === null || (s === 'time' ? a < b : a > b)

// ---- Registry ----
/** One start ring (interactable) per group, while the group has members. */
const groupRings = new Map<string, () => void>()

export function registerActivity(spec: ActivitySpec): () => void {
  if (specs.has(spec.id)) unregister(spec.id)
  specs.set(spec.id, spec)
  const lv = levelOf(spec)
  if (lv) adoptLegacyBest(spec.id, lv)
  if (spec.group) {
    registerGroupRing(spec.group.id)
    return () => unregister(spec.id)
  }
  const start = startOf(spec)
  if (start) {
    offs.set(spec.id, registerInteractable({
      id: `activity:${spec.id}`,
      x: start.x,
      z: start.z,
      radius: start.radius,
      label: () => (run || useActivityHud.getState().briefing ? null : `start ${spec.name}${bestLabel(spec)}`),
      use: () => openBriefing(spec.id),
    }))
  }
  return () => unregister(spec.id)
}
function unregister(id: string) {
  if (run?.spec.id === id) cancelActivity()
  const g = specs.get(id)?.group
  specs.delete(id)
  offs.get(id)?.()
  offs.delete(id)
  if (g) registerGroupRing(g.id)
}

/** The group's games in tab order. */
export function groupMembers(groupId: string): ActivitySpec[] {
  return [...specs.values()].filter((s) => s.group?.id === groupId).sort((a, b) => a.group!.order - b.group!.order)
}

/** (Re)builds a group's one interactable from its first member, or removes it when the group is empty. */
function registerGroupRing(groupId: string) {
  groupRings.get(groupId)?.()
  groupRings.delete(groupId)
  const first = groupMembers(groupId)[0]
  const start = first && startOf(first)
  if (!first || !start) return
  groupRings.set(groupId, registerInteractable({
    id: `activity-group:${groupId}`,
    x: start.x,
    z: start.z,
    radius: start.radius,
    label: () => (run || useActivityHud.getState().briefing ? null : `start ${first.group!.name}`),
    use: () => openBriefing(lastTab(groupId)),
  }))
}

const TAB_KEY = (groupId: string) => `farm-adventure:tab:${groupId}`
/** The tab the group's card opens on: the last one started or looked at, else the first. */
export function lastTab(groupId: string): string {
  const members = groupMembers(groupId)
  const saved = storage()?.getItem(TAB_KEY(groupId))
  return members.find((m) => m.id === saved)?.id ?? members[0]?.id ?? ''
}

/** Whether this activity draws a start ring of its own (grouped games share their first member's). */
export function ownsRing(spec: ActivitySpec) {
  return !spec.group || groupMembers(spec.group.id)[0] === spec
}
function bestLabel(spec: ActivitySpec) {
  const lv = levelOf(spec)
  const b = bestFor(spec.id, lv)
  if (b === null) return lv ? ` (${levelName(spec, lv)})` : ''
  return ` (${lv ? `${levelName(spec, lv)} best` : 'best'} ${formatValue(spec, b)})`
}
export const listActivities = () => [...specs.values()]

/** Where an activity's start ring is: its own `start`, else its place's marker. */
export function startOf(spec: ActivitySpec): { x: number; z: number; radius: number } | null {
  if (spec.start) return { x: spec.start.x, z: spec.start.z, radius: spec.start.radius ?? 2.5 }
  const p = spec.place ? placeById(spec.place) : undefined
  return p ? { x: p.at[0], z: p.at[1], radius: 2.5 } : null
}
export const activeRun = () => run

export function formatValue(spec: Pick<ActivitySpec, 'scoring' | 'units' | 'decimals'>, v: number) {
  if (spec.scoring === 'time') {
    const m = Math.floor(v / 60), s = v - m * 60
    return m ? `${m}:${s.toFixed(2).padStart(5, '0')}` : `${s.toFixed(2)} s`
  }
  const n = spec.decimals ? v.toFixed(spec.decimals) : `${Math.round(v)}`
  return `${n}${spec.units ? ` ${spec.units}` : ''}`
}

// ---- Start card ----
/** E at a start ring: show the game's card (rules, controls, best) before anything starts. */
export function openBriefing(id: string) {
  const spec = specs.get(id)
  if (!spec || run) return
  if (spec.group) storage()?.setItem(TAB_KEY(spec.group.id), id)
  useActivityHud.setState({ briefing: id, result: null })
}
/** LB / RB (or the arrow keys) on a grouped card: the previous / next game's tab. */
export function cycleBriefing(dir: 1 | -1) {
  const spec = briefingSpec()
  if (!spec?.group) return
  const members = groupMembers(spec.group.id)
  const next = members[(members.indexOf(spec) + dir + members.length) % members.length]
  if (next === spec) return
  storage()?.setItem(TAB_KEY(spec.group.id), next.id)
  useActivityHud.setState({ briefing: next.id })
  sfx.tick()
}
/** X on the card: the next difficulty level (wrapping round), else the option row. */
export function cycleCardOption(dir: 1 | -1 = 1) {
  const spec = briefingSpec()
  if (!spec) return
  const d = spec.difficulty
  if (d) {
    const i = d.levels.findIndex((l) => l.id === levelOf(spec))
    setCardLevel(d.levels[(i + dir + d.levels.length) % d.levels.length].id)
    return
  }
  if (!spec.cardOption) return
  spec.cardOption.cycle()
  useActivityHud.setState((h) => ({ cardTick: h.cardTick + 1 }))
  sfx.pickup()
}
/** D-pad / arrow up and down on the card's score board: one level easier or harder, no wrapping. */
export function stepCardLevel(dir: 1 | -1) {
  const spec = briefingSpec()
  const d = spec?.difficulty
  if (!spec || !d) return
  const i = d.levels.findIndex((l) => l.id === levelOf(spec))
  const next = d.levels[i + dir]
  if (next) setCardLevel(next.id)
}
/** Pick a level on the open card (X, or a click on its row in the score board). */
export function setCardLevel(level: string) {
  const spec = briefingSpec()
  if (!spec?.difficulty || levelOf(spec) === level) return
  spec.difficulty.set(level)
  useActivityHud.setState((h) => ({ cardTick: h.cardTick + 1 }))
  sfx.pickup()
}
export const briefingSpec = () => {
  const id = useActivityHud.getState().briefing
  return id ? specs.get(id) ?? null : null
}
/** Start on the card: E / Enter / pad A. */
export function confirmBriefing() {
  const spec = briefingSpec()
  useActivityHud.setState({ briefing: null })
  if (spec) startActivity(spec.id)
}
/** Cancel on the card: R / Esc / pad B. */
export function closeBriefing() {
  useActivityHud.setState({ briefing: null })
}

// ---- Quitting ----
let quitHandler: ((spec: ActivitySpec) => void) | null = null
/** The scene's way to put the player back by the start ring when they quit (see Games.tsx). */
export function onQuit(fn: ((spec: ActivitySpec) => void) | null) {
  quitHandler = fn
}
/** R, pad Start or the quit button: stop the run and stand just outside its start ring. */
export function quitActivity() {
  if (!run) return
  const spec = run.spec
  cancelActivity()
  quitHandler?.(spec)
}

/**
 * Where to stand after quitting: just outside the start ring, on the side away
 * from the player (so the ring is in front of you and its prompt isn't up yet).
 * Camera yaw in degrees as fast travel and #at= take it.
 */
export function quitSpot(spec: ActivitySpec, from: { x: number; z: number }): { x: number; z: number; yawDeg: number } | null {
  const st = startOf(spec)
  if (!st) return null
  let dx = st.x - from.x, dz = st.z - from.z
  const d = Math.hypot(dx, dz)
  if (d < 0.5) { dx = 0; dz = 1 } else { dx /= d; dz /= d }
  const r = st.radius + 1.2
  const x = st.x + dx * r, z = st.z + dz * r
  // Look back at the ring. Camera forward is (-sin yaw, -cos yaw): 0 = north (-z), 90 = west (-x).
  const yawDeg = (Math.atan2(-(st.x - x), -(st.z - z)) * 180) / Math.PI
  return { x, z, yawDeg }
}

// ---- Lifecycle ----
export function startActivity(id: string, opts: { countdown?: number; viaLobby?: boolean } = {}) {
  const spec = specs.get(id)
  if (!spec) throw new Error(`no activity ${id}`)
  if (!opts.viaLobby && startGate.fn?.(spec)) return
  if (run) cancelActivity()
  const cd = opts.countdown ?? spec.countdown ?? 3
  const level = levelOf(spec)
  run = { spec, phase: cd > 0 ? 'countdown' : 'running', elapsed: 0, countdown: cd, score: 0, level, data: {} }
  useActivityHud.setState({
    id, name: spec.name, units: spec.units ?? '', scoring: spec.scoring, decimals: spec.decimals ?? 0, scoreless: !!spec.scoreless, phase: run.phase, countdown: Math.ceil(cd),
    clock: 0, timeLeft: spec.duration ?? null, score: 0, best: bestFor(id, level), levelName: levelName(spec, level), callout: '', status: '', mission: null, meter: null, result: null, briefing: null,
    controls: [...(spec.controls ?? []), QUIT_CONTROL],
  })
  run.data.__chase = spec.scoreless ? null : boardFor(spec, level)[0] ?? null
  updateChase(run)
  spec.onStart?.(run)
  emitGameEvent('activity:start', { id })
  if (cd > 0) sfx.tick()
  else sfx.go()
}

export function addPoints(n: number, callout?: string) {
  if (!run || run.phase !== 'running') return
  run.score += n
  useActivityHud.setState({ score: run.score })
  updateChase(run)
  if (callout !== undefined) shout(callout)
  else if (n > 0) shout(`+${n}`)
}

export function setScore(n: number) {
  if (!run || run.score === n) return
  run.score = n
  useActivityHud.setState({ score: n })
  updateChase(run)
}

/** The round's mission chip ("Bonk 2 gold moles 1/2"); null hides it. A chip turns green when done >= total. */
export function setMission(m: { text: string; done: number; total: number } | null) {
  const cur = useActivityHud.getState().mission
  if (cur === m || (cur && m && cur.text === m.text && cur.done === m.done && cur.total === m.total)) return
  useActivityHud.setState({ mission: m })
}

/** The streak meter under the score: fill 0..1 toward a power-up; hot while it runs. null hides it. */
export function setMeter(m: { fill: number; label: string; hot: boolean } | null) {
  const cur = useActivityHud.getState().meter
  if (cur === m || (cur && m && Math.abs(cur.fill - m.fill) < 0.01 && cur.label === m.label && cur.hot === m.hot)) return
  useActivityHud.setState({ meter: m })
}

/** The game's standing line under the score; '' hides it. */
/** Whether a controller is plugged in: status lines and shouts then name its buttons, not keys. */
export function padOn() {
  return !!useWorld.getState().gamepad
}
/** The get-in / use key for status lines: pad Y when a controller is plugged in, else E. */
export function getInKey() {
  return padOn() ? 'Y' : 'E'
}

export function setStatus(text: string) {
  if (useActivityHud.getState().status !== text) useActivityHud.setState({ status: text })
}

/** A short message in the middle of the screen. */
export function shout(text: string) {
  useActivityHud.setState({ callout: text, calloutAt: gameNow() })
}

/** Ends the run as completed: a race over the line, or every can down. */
export function finishActivity() {
  end(true)
}
/** Ends the run without a result that counts (fell off, ran out of time on a race). */
export function failActivity(reason = '') {
  if (reason) shout(reason)
  end(false)
}
/** Stops the run with no result, leaving the player where they are (walked away). R uses quitActivity(). */
export function cancelActivity() {
  if (!run) return
  const r = run
  run = null
  r.spec.onEnd?.(r, null)
  useActivityHud.setState({ id: null, phase: null, result: null, callout: '', status: '', mission: null, meter: null, controls: [], chase: '', chaseWon: false })
  emitGameEvent('activity:cancel', { id: r.spec.id })
}
/** The game the result card can start again with one press (spec.quickRetry), if any. */
let retryId: string | null = null
export function canRetry() {
  return !run && !!retryId && !!useActivityHud.getState().result
}
/** Starts the last game again straight away (E / Y on its result card). */
export function retryActivity() {
  if (!canRetry() || !retryId) return false
  const id = retryId
  dismissResult()
  startActivity(id)
  return true
}

export function dismissResult() {
  useActivityHud.setState({ result: null })
}

/**
 * The results card's Again button: games with quickRetry start again at once (E / Y does
 * the same, in Games.tsx); others start at once if you're still at the start ring, else
 * their start card opens.
 */
export function playAgain(from?: { x: number; z: number }) {
  const r = useActivityHud.getState().result
  if (!r || run) return
  const spec = specs.get(r.id)
  if (!spec) return dismissResult()
  if (r.retry && retryActivity()) return
  const at = startOf(spec)
  const near = at && from && Math.hypot(from.x - at.x, from.z - at.z) <= at.radius + 3
  useActivityHud.setState({ result: null })
  if (near) startActivity(spec.id)
  else openBriefing(spec.id)
}

/**
 * E / pad Y while a results card is up: quickRetry games start again at once; every other game
 * opens its start card (A starts, B backs out), so a stray press never throws you into a run.
 * Returns whether the press was used.
 */
export function againFromCard() {
  const r = useActivityHud.getState().result
  if (!r || run) return false
  if (r.retry && retryActivity()) return true
  if (!specs.has(r.id)) return false
  openBriefing(r.id)
  return true
}

function end(completed: boolean) {
  if (!run || run.phase === 'done') return
  const r = run
  r.phase = 'done'
  const value = r.spec.scoring === 'time' ? r.elapsed : r.score
  const prev = bestFor(r.spec.id, r.level)
  const newBest = completed && isBetter(r.spec.scoring, value, prev)
  const player = playerName()
  if (!r.spec.scoreless) noteLastPlayed(r.spec.id, r.level)
  const filed = completed && !r.spec.scoreless ? fileScore(r.spec.id, r.level, r.spec.scoring, player, value, Date.now(), prev) : null
  if (newBest) saveBest(r.spec.id, r.level, value)
  const result: Result = {
    value, completed, best: newBest ? value : prev, newBest, level: r.level, levelName: levelName(r.spec, r.level) || null,
    player, rank: filed?.rank ?? null, record: !!filed?.record, personalBest: !!filed?.personalBest,
    board: filed?.rows ?? boardFor(r.spec, r.level),
    unlocked: filed?.personalBest ? checkUnlocks(player, standingOf(player, scoredActivities(), boardFor)) : [],
  }
  run = null
  retryId = r.spec.quickRetry ? r.spec.id : null
  r.spec.onEnd?.(r, result)
  useActivityHud.setState({
    id: null, phase: null, score: r.score, best: result.best, status: '', mission: null, meter: null, controls: [], chase: '', chaseWon: false,
    result: {
      ...result, id: r.spec.id, name: r.spec.name, blurb: r.spec.blurb, note: r.spec.resultNote?.(r, result), badge: r.spec.resultBadge?.(r, result) ?? null,
      retry: !!r.spec.quickRetry, stats: (r.spec.resultStats?.(r, result) ?? []).slice(0, 3),
    },
  })
  emitGameEvent('activity:end', { id: r.spec.id, value, completed, newBest, level: r.level })
  const party = !completed ? null : result.record ? 'record' : result.personalBest && result.rank !== null && result.rank <= 3 ? 'podium' : result.personalBest || newBest ? 'best' : null
  if (party) celebrate(party)
  else if (completed) sfx.ding()
  else sfx.fail()
}

/**
 * The chase line: who leads this level's board and what it takes to pass them.
 * Points: "12 pts to beat Cora" until you pass, then "New record!" (once, with a celebration).
 * Time: "0:21 left to beat Cora" while the record is still on, then "Keep going!".
 */
function updateChase(r: Run) {
  const lead = r.data.__chase as ScoreRow | null | undefined
  let chase = ''
  let won = !!r.data.__chaseWon
  if (lead && r.phase !== 'done') {
    const me = playerName()
    const who = lead.name === me ? 'your best' : lead.name
    if (r.spec.scoring === 'points') {
      if (!won && r.score > lead.value) {
        won = true
        r.data.__chaseWon = true
        if (r.phase === 'running') celebrate('pass', { praise: lead.name === me ? 'New best!' : `Passed ${lead.name}!` })
      }
      const need = lead.value - r.score
      chase = won ? (lead.name === me ? 'New best!' : 'New record!') : need === 0 ? `Tied with ${who}!` : `${formatValue(r.spec, need)} to beat ${who}`
    } else {
      const left = lead.value - r.elapsed
      chase = left > 0 ? `${formatValue(r.spec, left)} left to beat ${who}` : 'Keep going!'
    }
  } else if (!lead && !r.spec.scoreless && r.phase !== 'done') {
    chase = 'No record yet: set one!'
  }
  const h = useActivityHud.getState()
  if (h.chase !== chase || h.chaseWon !== won) useActivityHud.setState({ chase, chaseWon: won })
}

/** Called once a frame by <Games/> (or a test), with where the player is. */
export function tickActivities(dt: number, player?: { x: number; z: number }) {
  if (!run) return
  const r = run
  const st = startOf(r.spec)
  if (player && st && r.spec.leaveRadius && Math.hypot(player.x - st.x, player.z - st.z) > r.spec.leaveRadius) {
    shout('Left the game')
    cancelActivity()
    return
  }
  if (r.phase === 'countdown') {
    if (r.spec.holdForGo) freezePlayer(dt + 0.05)
    const before = Math.ceil(r.countdown)
    r.countdown -= dt
    const now = Math.ceil(r.countdown)
    if (r.countdown <= 0) {
      r.phase = 'running'
      r.countdown = 0
      useActivityHud.setState({ phase: 'running', countdown: 0 })
      shout('Go!')
      sfx.go()
    } else if (now !== before) {
      useActivityHud.setState({ countdown: now })
      sfx.tick()
    }
    return
  }
  if (r.phase !== 'running') return
  r.elapsed += dt
  r.spec.onTick?.(r, dt)
  if (run !== r) return // the game ended itself
  const d = r.spec.duration
  if (d !== undefined && r.elapsed >= d) {
    r.elapsed = d
    if (r.spec.scoring === 'points') finishActivity()
    else failActivity("Time's up")
    return
  }
  hudClock += dt
  if (hudClock >= 0.1) {
    hudClock = 0
    useActivityHud.setState({ clock: r.elapsed, timeLeft: d !== undefined ? Math.max(0, d - r.elapsed) : null })
    if (r.spec.scoring === 'time') updateChase(r)
  }
}

/** For test hooks: a plain snapshot of the run. */
export function activityState() {
  const h = useActivityHud.getState()
  return {
    running: run ? { id: run.spec.id, phase: run.phase, elapsed: Math.round(run.elapsed * 100) / 100, score: run.score, level: run.level } : null,
    lastResult: h.result ? { name: h.result.name, value: h.result.value, completed: h.result.completed, newBest: h.result.newBest, level: h.result.level, player: h.result.player, rank: h.result.rank, record: h.result.record, unlocked: h.result.unlocked.map((u) => u.id) } : null,
    registered: listActivities().map((a) => a.id),
  }
}
