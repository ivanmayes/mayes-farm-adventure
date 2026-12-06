/**
 * How Claude plays the tree swing games (src/games/swing/), for the dogfood kit.
 *
 * The swinger pumps in rhythm (a learned action: no reaction time, but the player's
 * lag, jitter and misses apply), lets go or kicks on the forward swing when the
 * seat is high enough, and flips in the air in Swing Jump. Each jump or boot is
 * recorded: how high the swing was, the angle at let-go, how far, how it landed.
 */
import { openAt, type Seen, type Session } from './kit'

const LEVEL_KEY = 'farm-adventure:swing:level'
const TABS = ['swing-free', 'swing-jump', 'swing-shoe-kick']

interface SwingSeen {
  seated: boolean; inFlight: boolean; level: string; theta: number; omega: number
  amplitudeDeg: number; releaseWindow: boolean; lastPump: string; pumps: number; lastDistance: number | null; flipping: boolean
}
interface Games {
  running: { id: string; phase: string; score: number } | null
  lastResult: { name: string; value: number; completed: boolean; newBest: boolean } | null
  hud: { briefing: string | null; status: string; callout: string }
  starts: Record<string, { x: number; z: number; radius: number } | null>
}
const swing = (s: Seen) => (s.player as { swing: SwingSeen }).swing
const games = (s: Seen) => s.games as Games

export interface SwingRecord {
  n: number
  /** How high the swing went before letting go / kicking, degrees. */
  ampDeg: number
  /** Seat angle at the moment of let-go (true, not as seen). */
  releaseDeg: number
  distance: number | null
  grade: string
  flipped: boolean
  /** Shoe Kick: what the boot scored (from the callout). */
  callout: string
}
export interface SwingRun { game: string; result: Games['lastResult']; jumps: SwingRecord[]; pumps: Record<string, number>; seconds: number }

/**
 * Plays one swing game start to finish: open at the ring, E for the card, arrows to
 * its tab, E to start, then swing until the results card (Free swing: one jump).
 */
export async function playSwingGame(s: Session, base: string, game: string, level: 'easy' | 'pro', o: { flip?: boolean; maxMs?: number; wantDeg?: number } = {}): Promise<SwingRun> {
  const page = s.page
  const init = { [LEVEL_KEY]: level }
  await openAt(page, base, -97.46, -521.5, 140, init)
  await s.showOverlay()
  await s.run(400)
  s.aim('open the start card')
  s.press('KeyE', { react: true, why: 'open card' })
  await s.run(3000, undefined, (t) => !!games(t).hud.briefing)
  // To the right tab: right arrow until the card shows it.
  for (let i = 0; i < 3 && games(s.latest).hud.briefing !== game; i++) {
    s.press('ArrowRight', { react: true, why: 'next tab' })
    await s.run(1500, undefined, (t) => games(t).hud.briefing === TABS[(TABS.indexOf(games(s.latest).hud.briefing ?? '') + 1) % 3])
  }
  if (games(s.latest).hud.briefing !== game) throw new Error(`card never showed ${game}`)
  s.aim('read the card, then start')
  s.press('KeyE', { inMs: 1000, react: true, why: 'start' })
  await s.run(5000, undefined, (t) => games(t).running?.id === game)
  s.note(`started ${game} on ${level}`)

  const t0 = s.now
  const jumps: SwingRecord[] = []
  const pumps: Record<string, number> = {}
  const kick = game === 'swing-shoe-kick'
  const cap = level === 'easy' ? 74 : 84
  // The bale starts at 5 m: about 50 degrees throws a boot that far (full height overshoots).
  const want = Math.min(o.wantDeg ?? (kick ? 52 : cap), cap)
  let pumpedAt = -1e9, letGoAt = -1e9, flipAsked = false
  let current: SwingRecord | null = null

  /** What the player does, from what they see (lagMs old). */
  const think = () => {
    const sw = swing(s.seen())
    if (sw.seated) {
      flipAsked = false
      const sign = Math.sign(sw.omega)
      const goingOut = sign !== 0 && Math.sign(sw.theta) === sign
      // Pump as the swing nears each end, once per half swing, in rhythm (no reaction time).
      if (sw.amplitudeDeg < want && s.now - pumpedAt > 700 && ((goingOut && Math.abs(sw.theta) > sw.amplitudeDeg * 0.8) || sw.amplitudeDeg < 3)) {
        s.press('Space', { why: sw.amplitudeDeg < 3 ? 'push off' : `pump at ${Math.round(sw.theta)}°` })
        pumpedAt = s.now
      }
      // High enough: let go (or kick) on the way forward. The player sees the swing late,
      // so they press a little early, at ~18° as seen, to go at ~30°.
      if (sw.amplitudeDeg >= want - 2 && sw.omega > 0 && sw.theta > 14 && sw.theta < 26 && s.now - letGoAt > 1500) {
        s.press('Enter', { why: kick ? 'kick the boot' : 'let go' })
        letGoAt = s.now
        current = { n: jumps.length + 1, ampDeg: sw.amplitudeDeg, releaseDeg: NaN, distance: null, grade: '', flipped: false, callout: '' }
        jumps.push(current)
      }
    } else if (sw.inFlight && game === 'swing-jump' && o.flip !== false && !flipAsked) {
      // A flip on the way up: a new moment each jump, so it costs reaction time.
      s.press('Space', { react: true, holdMs: 250, why: 'flip' })
      flipAsked = true
      if (current) current.flipped = true
    }
  }

  /** What actually happened (true state, not as seen): pumps, let-go angle, landings, boot scores. */
  let prevPumps = swing(s.latest).pumps, prevSeated = true, prevFlight = false, prevCallout = ''
  const watch = () => {
    const t = swing(s.latest)
    if (t.pumps !== prevPumps) { pumps[t.lastPump] = (pumps[t.lastPump] ?? 0) + 1; prevPumps = t.pumps }
    if (current && Number.isNaN(current.releaseDeg)) {
      if (prevSeated && !t.seated) current.releaseDeg = t.theta // let go
      else if (kick && s.now >= letGoAt && t.seated) current.releaseDeg = t.theta // the boot left (approx.)
    }
    if (prevFlight && !t.inFlight && current) {
      current.distance = t.lastDistance
      current.grade = games(s.latest).hud.callout
      s.note(`landed ${t.lastDistance} m (${current.grade})`)
    }
    const callout = games(s.latest).hud.callout
    if (kick && callout && callout !== prevCallout) {
      const open = jumps.find((j) => !j.callout)
      if (open) open.callout = callout
      s.note(`boot: ${callout}`)
    }
    prevCallout = callout
    prevFlight = t.inFlight
    prevSeated = t.seated
  }

  const done = (t: Seen) => !games(t).running || (game === 'swing-free' && jumps.length > 0 && !swing(t).inFlight && !swing(t).seated)
  await s.run(o.maxMs ?? 120_000, () => { think(); watch() }, done)
  watch() // the last landing ends the game, so catch it here
  await s.release()
  await s.run(800)
  const result = games(s.latest).lastResult
  s.note(`result: ${JSON.stringify(result)}`)
  return { game, result, jumps, pumps, seconds: Math.round((s.now - t0) / 100) / 10 }
}
