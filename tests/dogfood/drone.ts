/**
 * How Claude flies Haw's drone (src/games/drone/), for the dogfood kit.
 *
 * The pilot only uses what a player sees: where the drone is and which way it
 * faces, and where the next ring is (it's drawn on top of everything, with a
 * line to it). It turns with the mouse like a player does (drag; the turn rate
 * is limited to what a hand does), flies forward with W once it roughly faces
 * the ring, and climbs or drops with Space / C to the ring's height. Everything
 * goes through the Session, so a `kid` or `adult` pilot gets their lag, reaction
 * time and shaky timing on every key; mouse turns use the lagged view too.
 */
import { Session, openAt, type Seen } from './kit'

const PAD = { x: 95, z: -455 }
const START: Record<string, [number, number]> = { 'drone-hay': [95, -461], 'drone-creek': [95, -449], 'drone-bluff': [89, -455] }
const ASSIST_KEY = 'farm-adventure:drone:assist'

interface Drone {
  piloting: boolean
  position: [number, number, number]
  aboveGround: number
  speed: number
  yaw: number
  target: [number, number, number] | null
  nextRing: number | null
  landing: boolean
  bumps: number
  leafHits: number
  inLeaves: boolean
  homing: boolean
}
interface Games {
  running: { id: string; phase: string; score: number } | null
  lastResult: { name: string; value: number; completed: boolean; newBest: boolean } | null
  hud: { briefing: string | null; status: string; callout: string }
  starts: Record<string, { x: number; z: number; radius: number } | null>
}
const drone = (s: Seen) => s.drone as Drone
const games = (s: Seen) => s.games as Games

export interface DroneRun {
  game: string
  result: { name: string; value: number; completed: boolean } | null
  seconds: number
  rings: number
  bumps: number
  leafHits: number
  /** Longest stretch without passing a ring, seconds: where a player got stuck or lost. */
  stuckS: number
  topSpeed: number
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** The flying brain. */
class Pilot {
  private gain = 0.004
  private maxTurn: number
  private lastRing = -1
  private lastRingAt = 0
  stuckS = 0
  topSpeed = 0
  private turnNoise = 0

  constructor(readonly s: Session, private rand: () => number) {
    // Radians per frame a hand turns comfortably: a bot snaps, people sweep.
    this.maxTurn = s.skill.lagMs ? (s.skill.name === 'kid' ? 0.035 : 0.05) : 0.12
  }

  async setup() {
    const page = this.s.page
    const box = await page.locator('canvas[data-ready="1"]').boundingBox()
    const cx = (box?.x ?? 0) + (box?.width ?? 1280) / 2, cy = (box?.y ?? 0) + (box?.height ?? 720) / 2
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    const locked = await page.evaluate(() => !!document.pointerLockElement)
    // Locked: plain moves turn (0.0022 rad/px). Not locked (headless): a held drag turns (0.004 rad/px).
    this.gain = locked ? 0.0022 : 0.004
    if (locked) await page.mouse.up()
    this.s.note(`mouse ${locked ? 'locked' : 'drag'} look`)
  }

  async think() {
    const s = this.s
    const seen = s.seen()
    const d = drone(seen)
    if (!d?.piloting) return
    this.topSpeed = Math.max(this.topSpeed, d.speed)
    const ring = d.nextRing ?? -1
    if (ring !== this.lastRing) { this.lastRing = ring; this.lastRingAt = s.now }
    this.stuckS = Math.max(this.stuckS, (s.now - this.lastRingAt) / 1000)
    const t = d.target
    if (!t) { s.move([]); return }
    const [x, y, z] = d.position
    const lag = (s.now - seen.t) / 1000
    const dx = t[0] - x, dz = t[2] - z, dy = t[1] - y
    const flat = Math.hypot(dx, dz)
    const want = Math.atan2(-dx, -dz)
    const err = wrap(want - d.yaw)

    // Turn: mouse right turns right (yaw down). People overshoot a little and wobble.
    if (s.skill.jitterMs) this.turnNoise = this.turnNoise * 0.9 + (this.rand() - 0.5) * s.skill.jitterMs * 0.00004
    const close = flat < 6
    let turn = close ? 0 : THREE_CLAMP(err, -this.maxTurn, this.maxTurn) + this.turnNoise
    if (lag > 0 && Math.abs(err) < 0.05) turn *= 0.5
    if (Math.abs(turn) > 1e-3) await this.turnBy(turn)

    // Forward when roughly facing it; the Easy drone stops when you let go, so a player lets go to line up.
    const facing = Math.abs(err) < (close ? 1.2 : 0.45)
    const keys: string[] = []
    if (facing && !(d.landing && flat < 1.2)) keys.push('KeyW')
    if (close && Math.abs(err) > 0.5) keys.push(err > 0 ? 'KeyA' : 'KeyD')
    s.move(keys)
    // Up and down to the ring's height (Space up, C down); landing: down once over the pad.
    const vert = d.landing ? (flat < 1.5 ? -1 : y - t[1] < 3 ? 1 : 0) : dy > 0.6 ? 1 : dy < -0.6 ? -1 : 0
    await this.hold('Space', vert > 0)
    await this.hold('KeyC', vert < 0)
    s.aim(d.landing ? 'land on the pad' : `ring ${ring + 1}: ${Math.round(flat)} m, ${dy > 0 ? 'up' : 'down'} ${Math.abs(dy).toFixed(1)} m`)
  }

  /** Mouse to the right turns right. Like a hand on a mouse, it re-grips when it runs out of mat. */
  private mouseX = 640
  private async turnBy(rad: number) {
    const page = this.s.page
    this.mouseX -= rad / this.gain
    if (this.mouseX < 140 || this.mouseX > 1140) {
      if (this.gain === 0.004) await page.mouse.up()
      this.mouseX = 640 - rad / this.gain
      await page.mouse.move(640, 360)
      if (this.gain === 0.004) await page.mouse.down()
    }
    await page.mouse.move(this.mouseX, 360)
  }

  /** Taps of Space / C, a fifth of a second each, while the drone is off the ring's height. */
  private busy: Record<string, number> = {}
  private async hold(key: string, on: boolean) {
    if (!on || (this.busy[key] ?? 0) > this.s.now) return
    if (this.s.press(key, { holdMs: 200, why: key === 'Space' ? 'climb' : 'drop' })) this.busy[key] = this.s.now + 220
  }
}

function THREE_CLAMP(v: number, a: number, b: number) { return Math.min(b, Math.max(a, v)) }

/** Plays one drone game start to finish. `game` is a course id (drone-hay, drone-creek, drone-bluff). */
export async function playDroneGame(s: Session, base: string, game: string, assist: 'easy' | 'pro' = 'easy', o: { maxMs?: number } = {}): Promise<DroneRun> {
  const page = s.page
  // Start rings sit 6 m off the pad (droneGames.ts SPOTS); the game's own state confirms it below.
  const at = START[game]
  if (!at) throw new Error(`no drone game ${game}`)
  await openAt(page, base, at[0], at[1], 180, { [ASSIST_KEY]: assist })
  if (!games(JSON.parse(await page.evaluate(() => window.render_game_to_text!())) as Seen).starts[game]) throw new Error(`no start ring for ${game}`)
  await s.showOverlay()
  await s.run(400)

  s.aim('open the start card')
  s.press('KeyE', { react: true, why: 'open card' })
  await s.run(3000, undefined, (t) => !!games(t).hud.briefing)
  s.aim('read the card, then start')
  s.press('KeyE', { inMs: 1200, react: true, why: 'start' })
  await s.run(5000, undefined, (t) => games(t).running?.id === game)
  s.note(`started ${game} on ${assist}`)
  await s.run(3500, undefined, (t) => games(t).running?.phase === 'running')

  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const pilot = new Pilot(s, rand)
  await pilot.setup()
  const t0 = s.now
  let lastRing = -1
  await s.run(o.maxMs ?? 240_000, async () => {
    await pilot.think()
    const d = drone(s.latest)
    if (d?.nextRing !== undefined && d.nextRing !== lastRing) {
      if (lastRing >= 0) s.note(`through ring ${lastRing + 1} (bumps ${d.bumps}, leaves ${d.leafHits})`)
      lastRing = d.nextRing ?? lastRing
    }
  }, (t) => !games(t).running)
  await page.mouse.up()
  await s.release()
  await s.run(800) // let the results card show for the clip
  const result = games(s.latest).lastResult
  const d = drone(s.latest)
  s.note(`result: ${JSON.stringify(result)}; stuck at most ${pilot.stuckS.toFixed(1)} s`)
  return {
    game, result, seconds: Math.round((s.now - t0) / 100) / 10,
    rings: Math.max(0, lastRing), bumps: d?.bumps ?? 0, leafHits: d?.leafHits ?? 0,
    stuckS: Math.round(pilot.stuckS * 10) / 10, topSpeed: Math.round(pilot.topSpeed * 10) / 10,
  }
}
