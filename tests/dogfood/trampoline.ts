/**
 * How Claude plays the trampoline games (src/games/trampoline/), for the dogfood kit.
 *
 * The bouncer only uses what a player can see: where they are, how fast they're
 * rising or falling, the HUD text and the stars. It predicts the landing from that
 * (a person does the same by eye), pumps just before it, and times flips by how
 * long it holds Space, the way a practised player does by feel. Everything goes
 * through the Session, so a `kid` or `adult` player gets their lag, reaction time
 * and shaky timing on every press.
 */
import { Session, openAt, yawTowards, keysToward, type Seen } from './kit'

const G = 22 // src/world/trampolines.ts GRAVITY
const TUCK = 12.6 // rad/s, SPIN.tuck in src/games/trampoline/tricks.ts
const TAU = Math.PI * 2
export const MAT = { x: -111, z: -525 }
const ASSIST_KEY = 'farm-adventure:trampoline:assist'

export type Trick = 'front' | 'back' | 'seat' | 'half' | 'full' | 'barani' | 'fullback' | 'dfront' | 'dback'

/** Trick names as the game says them (tricks.ts trickName). */
export const TRICK_NAMES: Record<Trick, string> = {
  front: 'Front flip', back: 'Back flip', seat: 'Seat drop', half: 'Half turn', full: 'Full turn',
  barani: 'Twisty flip (Barani)', fullback: 'Full', dfront: 'Double front', dback: 'Double back',
}
const BY_NAME = Object.fromEntries(Object.entries(TRICK_NAMES).map(([k, v]) => [v, k])) as Record<string, Trick>

/** Bounce speed (m/s) a trick needs for enough air time, with a margin. */
const NEEDS: Record<Trick, number> = { seat: 0, half: 6, full: 8, front: 9.5, back: 9.5, barani: 9.5, fullback: 10, dfront: 13.6, dback: 13.6 }

/** Hold Space this long for a flip: tucked to ~45° short of round, then opening out spots the landing. */
const tuckMs = (flips: number) => ((flips * TAU - 0.8) / TUCK) * 1000

interface Player {
  position: [number, number, number]
  velocity: [number, number, number]
  camYawDeg: number
  grounded: boolean
  trampoline: { bouncing: boolean; aboveMat: number | null; bounces: number; lastBounceSpeed: number; height: number; lastTrick: { name: string; grade: string; points: number } }
}
interface Hud { briefing: string | null; countdown: number; timeLeft: number | null; status: string; callout: string }
interface Games {
  running: { id: string; phase: string; score: number } | null
  lastResult: { name: string; value: number; completed: boolean; newBest: boolean } | null
  hud: Hud
  starts: Record<string, { x: number; z: number; radius: number } | null>
}
const player = (s: Seen) => s.player as Player
const games = (s: Seen) => s.games as Games

/** One bounce as it landed. */
export interface BounceRecord { n: number; speed: number; tried: string; landed: string; grade: string; pumped: boolean }

/** Picks the trick for the bounce just taken off from, or null for a plain bounce. */
export type Plan = (b: { speed: number; seen: Seen; last: BounceRecord | undefined }) => Trick | null

/** The bouncing brain: pumps every landing, does the planned trick on the way up, keeps over the mat. */
export class Bouncer {
  readonly bounces: BounceRecord[] = []
  private takeoffSeen = -1
  private pumpFor = -1
  private tried = new Map<number, Trick | null>()
  private pumpedAt = new Map<number, boolean>()
  private lastTrue = -1

  constructor(readonly s: Session, readonly plan: Plan, readonly opts: { pump?: boolean; trickPump?: boolean; pumpLead?: number; steer?: (seen: Seen) => [number, number] | null } = {}) {}

  /** Call once a frame before stepping. */
  think() {
    const s = this.s
    const seen = s.seen()
    const p = player(seen)
    if (!p?.trampoline) return
    const tr = p.trampoline
    this.record()
    if (!tr.bouncing || tr.aboveMat === null) return

    // Where am I now, from what I saw `lag` ago (ballistic prediction, as a player judges by eye).
    const lag = (s.now - seen.t) / 1000
    const vy = p.velocity[1] - G * lag
    const h = tr.aboveMat + p.velocity[1] * lag - 0.5 * G * lag * lag
    const tLand = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(0, h))) / G
    const bounce = tr.bounces

    // Took off: decide this bounce's trick and start it while still rising.
    if (bounce !== this.takeoffSeen && vy > 2 && h > 0.15) {
      this.takeoffSeen = bounce
      const speed = tr.lastBounceSpeed
      const last = this.bounces[this.bounces.length - 1]
      const trick = this.plan({ speed, seen, last })
      const ok = trick && speed >= NEEDS[trick]
      this.tried.set(bounce, ok ? trick : null)
      if (ok) this.doTrick(trick)
      else s.aim(this.opts.pump === false ? 'bounce' : `pump: speed ${speed.toFixed(1)} m/s`)
    }

    // Falling: press jump just before the landing to bounce higher.
    // (trickPump: false skips it after a trick: on Normal and Pro the press re-tucks the body.)
    const skip = this.opts.trickPump === false && !!this.tried.get(bounce)
    if (this.opts.pump !== false && !skip && vy < 0 && this.pumpFor !== bounce) {
      const lead = this.opts.pumpLead ?? 0.12
      if (tLand - lead < 0.25) {
        this.pumpFor = bounce
        this.pumpedAt.set(bounce, s.press('Space', { inMs: Math.max(0, (tLand - lead) * 1000), holdMs: 60, why: `pump, landing in ${Math.round(tLand * 1000)} ms` }))
      }
    }

    // Steering: toward a point (sky stars), else back to the middle when drifting off.
    const at = p.position
    const goal = this.opts.steer?.(seen) ?? null
    if (goal) {
      const dx = goal[0] - at[0], dz = goal[1] - at[2]
      s.move(Math.hypot(dx, dz) > 0.2 ? keysToward(dx, dz, p.camYawDeg) : [])
    } else {
      // Forward/back only: sideways twists in the air on the trampoline.
      const dx = MAT.x - at[0], dz = MAT.z - at[2]
      const keys = Math.hypot(dx, dz) > 0.9 && vy < 0 ? keysToward(dx, dz, p.camYawDeg).filter((k) => k === 'KeyW') : []
      s.move(keys)
    }
  }

  private doTrick(t: Trick) {
    const s = this.s
    const twist = (ms: number) => s.press('KeyD', { holdMs: ms, why: 'twist' })
    s.aim(`go for: ${TRICK_NAMES[t]}`)
    switch (t) {
      case 'front': s.press('Space', { holdMs: tuckMs(1), why: 'front flip, tuck' }); break
      case 'back': s.press('Space', { holdMs: tuckMs(1), with: ['KeyS'], why: 'back flip, tuck' }); break
      case 'dfront': s.press('Space', { holdMs: tuckMs(2), why: 'double front, tuck' }); break
      case 'dback': s.press('Space', { holdMs: tuckMs(2), with: ['KeyS'], why: 'double back, tuck' }); break
      case 'seat': s.press('KeyQ', { why: 'seat drop' }); break
      case 'half': twist(90); break
      case 'full': twist(380); break
      case 'barani': s.press('Space', { holdMs: tuckMs(1), why: 'barani, tuck' }); twist(90); break
      case 'fullback': s.press('Space', { holdMs: tuckMs(1), with: ['KeyS'], why: 'full, tuck' }); twist(380); break
    }
  }

  /** Writes down each landing, from the true state (for the report, not for deciding). */
  private record() {
    const tr = player(this.s.latest)?.trampoline
    if (!tr || tr.bounces === this.lastTrue) return
    const prev = this.lastTrue
    this.lastTrue = tr.bounces
    if (prev < 0) return
    const tried = this.tried.get(prev)
    const r: BounceRecord = {
      n: tr.bounces, speed: tr.lastBounceSpeed, tried: tried ? TRICK_NAMES[tried] : '', landed: tr.lastTrick.name, grade: tr.lastTrick.grade,
      pumped: this.pumpedAt.get(prev) ?? false,
    }
    this.bounces.push(r)
    if (r.tried || r.landed || r.grade !== 'clean') this.s.note(`landed ${r.landed || 'plain bounce'} (${r.grade})${r.tried && r.tried !== r.landed ? `, tried ${r.tried}` : ''}, off at ${r.speed} m/s`)
  }
}

/** Walks from the start ring onto the mat and starts bouncing. */
async function getOn(s: Session, b: Bouncer) {
  s.aim('walk to the trampoline and jump on')
  let jumpedAt = -Infinity
  await s.run(15_000, () => {
    const p = player(s.seen())
    if (!p) return
    const dx = MAT.x - p.position[0], dz = MAT.z - p.position[2]
    const d = Math.hypot(dx, dz)
    if (p.trampoline.bouncing) return b.think()
    s.move(keysToward(dx, dz, p.camYawDeg))
    // Jump on from the edge; if that missed, try again a second later.
    if (d < 3.0 && p.grounded && s.now - jumpedAt > 1000) {
      jumpedAt = s.now
      s.press('Space', { why: 'jump on' })
    }
  }, (t) => player(t).trampoline.bouncing && Math.hypot(MAT.x - player(t).position[0], MAT.z - player(t).position[2]) < 1)
}

export interface GameRun { game: string; result: Games['lastResult']; bounces: BounceRecord[]; seconds: number }

/**
 * Plays one trampoline game start to finish: open at its ring, E for the card, E to
 * start, get on during the countdown, play until the results card.
 */
export async function playTrampolineGame(s: Session, base: string, game: string, level: 'little' | 'normal' | 'pro', o: { trickPump?: boolean; maxMs?: number } = {}): Promise<GameRun> {
  const page = s.page
  // Find the ring from the game's own state, then stand in it facing the trampoline.
  await openAt(page, base, MAT.x + 6, MAT.z, 90, { [ASSIST_KEY]: level })
  const ring = games(JSON.parse(await page.evaluate(() => window.render_game_to_text!())) as Seen).starts[game]
  if (!ring) throw new Error(`no start ring for ${game}`)
  await openAt(page, base, ring.x, ring.z, yawTowards(ring.x, ring.z, MAT.x, MAT.z), { [ASSIST_KEY]: level })
  await s.showOverlay()
  await s.run(400)

  s.aim('open the start card')
  s.press('KeyE', { react: true, why: 'open card' })
  await s.run(3000, undefined, (t) => !!games(t).hud.briefing)
  s.aim('read the card, then start')
  s.press('KeyE', { inMs: 1200, react: true, why: 'start' })
  await s.run(5000, undefined, (t) => games(t).running?.id === game)
  s.note(`started ${game} on ${level}`)

  const b = makeBouncer(s, game, o.trickPump ?? true)
  await getOn(s, b)
  const t0 = s.now
  await s.run(o.maxMs ?? 120_000, () => b.think(), (t) => !games(t).running)
  await s.release()
  await s.run(800) // let the results card show for the clip
  const result = games(s.latest).lastResult
  s.note(`result: ${JSON.stringify(result)}`)
  return { game, result, bounces: b.bounces, seconds: Math.round((s.now - t0) / 100) / 10 }
}

function makeBouncer(s: Session, game: string, trickPump: boolean): Bouncer {
  switch (game) {
    case 'flip-challenge':
      // Back flips score 15, front 10: back flip every bounce that's high enough.
      return new Bouncer(s, () => 'back', { trickPump })
    case 'trick-streak': {
      // Mix it up: never the same trick twice, the best one the height allows.
      const ladder: Trick[] = ['fullback', 'back', 'barani', 'front', 'full', 'seat']
      let i = 0
      return new Bouncer(s, ({ speed, last }) => {
        for (let k = 0; k < ladder.length; k++) {
          const t = ladder[(i + k) % ladder.length]
          if (speed >= NEEDS[t] && TRICK_NAMES[t] !== last?.landed) {
            i = (i + k + 1) % ladder.length
            return t
          }
        }
        return null
      }, { trickPump })
    }
    case 'copy-me': {
      // Read "Next: X" under the score. A new call-out takes the player's reaction time to act on.
      let status = '', changed = 0
      return new Bouncer(s, ({ seen }) => {
        const st = games(seen).hud.status
        if (st !== status) { status = st; changed = s.now }
        if (s.now - changed < s.skill.reactMs) return null
        const m = st.match(/^Next: (.+?)(?: \(\d+ of \d+\))?(?: · [A-Z]+)?$/)
        return m ? BY_NAME[m[1]] ?? null : null
      }, { trickPump })
    }
    case 'sky-stars': {
      // Steer under the next star; switching target after a catch takes reaction time.
      const target = (seen: Seen): [number, number] | null => {
        const stars = (seen.skyStars ?? []) as { x: number; y: number; z: number; got: boolean }[]
        const next = stars.find((st) => !st.got)
        if (!next) return null
        const dx = next.x - MAT.x, dz = next.z - MAT.z, r = Math.hypot(dx, dz)
        const k = r > 0.6 ? 0.6 / r : 1 // stand just inside the star's spot: the hips reach 0.9 m
        return [MAT.x + dx * k, MAT.z + dz * k]
      }
      let goal: [number, number] | null = null, gotSeen = -1, changedAt = 0
      return new Bouncer(s, () => null, {
        steer: (seen) => {
          const got = ((seen.skyStars ?? []) as { got: boolean }[]).filter((x) => x.got).length
          if (got !== gotSeen) { gotSeen = got; goal = null; changedAt = s.now }
          if (!goal && s.now - changedAt >= s.skill.reactMs) goal = target(seen)
          return goal
        },
      })
    }
  }
  throw new Error(`no dogfood policy for ${game}`)
}
