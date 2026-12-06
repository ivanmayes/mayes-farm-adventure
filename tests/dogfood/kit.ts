/**
 * Dogfood kit: lets Claude play the mini games the way a person would, on the
 * stepped clock from `?test` (src/debug/testHooks.tsx), and record what happened.
 *
 * A `Session` steps the game one frame (1/60 s) at a time. Each frame it reads
 * render_game_to_text(), fires any key presses that are due, and (when recording)
 * saves a picture for the clip. A policy (tests/dogfood/trampoline.ts) decides
 * what to press from what it can see.
 *
 * Playing as a person: `PLAYERS` gives each player a skill.
 *   - lagMs     The policy sees the game this late (eyes, brain, screen). It has to
 *               predict, as a person does, or it acts on stale information.
 *   - reactMs   Extra delay before acting on something new and unexpected (a new
 *               trick called out, a star just collected). Rhythmic actions a player
 *               has learned, like pumping each bounce, don't pay it.
 *   - jitterMs  Standard deviation of every press and release: hands aren't exact.
 *   - missRate  Share of planned presses that never happen (fumbled, distracted).
 * `bot` has none of these: it shows what the game allows, the others what a
 * player of that kind will actually manage.
 *
 * Runs repeat exactly for a given seed. tools/dogfood.ts is the runner.
 */
import type { Page } from '@playwright/test'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

export interface Skill {
  name: string
  about: string
  lagMs: number
  reactMs: number
  jitterMs: number
  missRate: number
}

export const PLAYERS: Record<string, Skill> = {
  bot: { name: 'bot', about: 'perfect timing, sees everything at once', lagMs: 0, reactMs: 0, jitterMs: 0, missRate: 0 },
  adult: { name: 'adult', about: 'a practised adult gamer', lagMs: 100, reactMs: 250, jitterMs: 35, missRate: 0.02 },
  kid: { name: 'kid', about: 'a 7 to 10 year old', lagMs: 130, reactMs: 450, jitterMs: 70, missRate: 0.07 },
}

/** The game state a policy sees: render_game_to_text() plus the game time it was read at. */
export type Seen = Record<string, unknown> & { t: number }

export const FRAME_MS = 1000 / 60
const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD']

/** Small seeded random numbers, so runs repeat. */
function rng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const gauss = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
  return { next, gauss }
}

interface Due { at: number; run: () => Promise<void> }

export interface PressOptions {
  /** Press this long from now (game ms). Default 0. */
  inMs?: number
  /** Keep it down this long. Default 70. */
  holdMs?: number
  /** It's a response to something new: add the player's reaction time. */
  react?: boolean
  /** Keys held with it, down a frame before and up with it (for example KeyS for a back flip). */
  with?: string[]
  /** What it's for, shown on the clip and in the log. */
  why?: string
}

export interface ClipOptions {
  dir: string
  fps?: number
}
export interface SessionOptions {
  /**
   * Draw the picture only every n-th frame (game logic still runs every frame). Software
   * rendering in the cloud takes about a second a frame, so a clip there is drawn at 60 / n fps.
   * Default 1, or 60 / fps when recording.
   */
  drawEvery?: number
}

export class Session {
  /** Game time, ms since the session started. */
  now = 0
  latest: Seen = { t: 0 }
  readonly log: string[] = []
  private history: Seen[] = []
  private due: Due[] = []
  private held = new Set<string>()
  private moveKeys = new Set<string>()
  private moveAt = 0
  /** Keys down because of press(), not move(). */
  private pressHeld = new Set<string>()
  private rand: ReturnType<typeof rng>
  private frame = 0
  private shot = 0
  private intent = ''
  private overlayDirty = true

  private drawEvery: number

  constructor(readonly page: Page, readonly skill: Skill, seed = 1, readonly clip?: ClipOptions, o: SessionOptions = {}) {
    this.rand = rng(seed)
    this.drawEvery = o.drawEvery ?? (clip ? Math.round(60 / (clip.fps ?? 30)) : 1)
    if (clip) {
      rmSync(join(clip.dir, 'frames'), { recursive: true, force: true })
      mkdirSync(join(clip.dir, 'frames'), { recursive: true })
    }
  }

  /** The game as the player sees it now: `lagMs` old. */
  seen(): Seen {
    const want = this.now - this.skill.lagMs
    for (let i = this.history.length - 1; i >= 0; i--) if (this.history[i].t <= want) return this.history[i]
    return this.history[0] ?? this.latest
  }

  note(text: string) {
    const line = `${(this.now / 1000).toFixed(2).padStart(6)}s  ${text}`
    this.log.push(line)
  }

  /** Sets what the overlay on the clip says Claude is trying to do. */
  aim(text: string) {
    if (text === this.intent) return
    this.intent = text
    this.overlayDirty = true
  }

  /** A tap or hold of `key`, with the player's timing errors. Returns false if the player fumbled it. */
  press(key: string, o: PressOptions = {}): boolean {
    if (this.rand.next() < this.skill.missRate) {
      this.note(`missed ${key}${o.why ? ` (${o.why})` : ''}`)
      return false
    }
    const err = this.skill.jitterMs * this.rand.gauss()
    const at = this.now + (o.inMs ?? 0) + (o.react ? this.skill.reactMs : 0) + err
    const hold = Math.max(FRAME_MS, (o.holdMs ?? 70) + this.skill.jitterMs * 0.7 * this.rand.gauss())
    const keys = o.with ?? []
    this.schedule(at - FRAME_MS, async () => { for (const k of keys) { this.pressHeld.add(k); await this.down(k) } })
    this.schedule(at, async () => {
      this.pressHeld.add(key)
      await this.down(key)
      this.note(`${key}${keys.length ? `+${keys.join('+')}` : ''} down${o.why ? ` (${o.why})` : ''}, hold ${Math.round(hold)} ms`)
    })
    this.schedule(at + hold, async () => {
      for (const k of [key, ...keys]) {
        this.pressHeld.delete(k)
        await this.up(k)
      }
    })
    return true
  }

  /**
   * Holds exactly these movement keys (W/A/S/D) from about now, with the player's timing
   * error. While a press holds a movement key (the S of a back flip), movement waits for it.
   */
  move(keys: string[]) {
    const want = new Set(keys)
    if (want.size === this.moveKeys.size && [...want].every((k) => this.moveKeys.has(k))) return
    this.moveKeys = want
    this.moveAt = this.now + Math.abs(this.skill.jitterMs * this.rand.gauss())
  }

  private async syncMove() {
    if (this.now < this.moveAt || MOVE.some((k) => this.pressHeld.has(k))) return
    for (const k of MOVE) {
      if (this.moveKeys.has(k)) await this.down(k)
      else if (this.held.has(k)) await this.up(k)
    }
  }

  /** Lets go of everything. */
  async release() {
    this.due = []
    this.moveKeys.clear()
    this.pressHeld.clear()
    for (const k of [...this.held]) await this.up(k)
  }

  /** Steps one frame: fires due presses, advances the game, reads its state, saves a clip frame. */
  async step(): Promise<Seen> {
    this.due.sort((a, b) => a.at - b.at)
    while (this.due.length && this.due[0].at <= this.now) await this.due.shift()!.run()
    await this.syncMove()
    const draw = (this.frame + 1) % this.drawEvery === 0
    const json = await this.page.evaluate(([ms, draw]) => {
      window.advanceTime!(ms, draw)
      return window.render_game_to_text!()
    }, [FRAME_MS, draw] as const)
    this.now += FRAME_MS
    this.frame++
    this.latest = { ...JSON.parse(json), t: this.now }
    this.history.push(this.latest)
    while (this.history.length > 2 && this.history[1].t < this.now - 2000) this.history.shift()
    if (this.clip && draw) await this.capture()
    return this.latest
  }

  /** Steps until `done` says so (it is given the true latest state) or `ms` runs out. */
  async run(ms: number, each?: () => void | Promise<void>, done?: (s: Seen) => boolean) {
    const end = this.now + ms
    while (this.now < end) {
      await each?.()
      const s = await this.step()
      if (done?.(s)) return true
    }
    return false
  }

  /** Puts a small panel on the page saying who's playing, what's held and what Claude is going for. */
  async showOverlay() {
    const s = this.skill
    const who = s.lagMs ? `Claude playing as ${s.name}: sees ${s.lagMs} ms late, reacts in ${s.reactMs} ms, ±${s.jitterMs} ms` : 'Claude playing as bot: perfect timing'
    await this.page.evaluate((who) => {
      const el = document.createElement('div')
      el.id = 'dogfood-overlay'
      el.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99;pointer-events:none;font:600 13px/1.35 system-ui;color:#fff;background:rgba(10,20,10,.62);padding:8px 10px;border-radius:8px;max-width:360px'
      el.innerHTML = `<div style="opacity:.8">${who}</div><div id="dogfood-keys" style="margin-top:4px;font-size:16px"></div><div id="dogfood-intent" style="opacity:.9"></div>`
      document.body.appendChild(el)
    }, who)
  }

  private async drawOverlay() {
    if (!this.overlayDirty) return
    this.overlayDirty = false
    const keys = [...this.held].map((k) => k.replace(/^Key/, ''))
    await this.page.evaluate(([keys, intent]) => {
      const k = document.getElementById('dogfood-keys')
      const i = document.getElementById('dogfood-intent')
      if (k) k.innerHTML = (keys as string[]).map((x) => `<span style="display:inline-block;min-width:22px;text-align:center;margin-right:4px;padding:1px 6px;border-radius:4px;background:#f5c542;color:#222">${x}</span>`).join('') || '&nbsp;'
      if (i) i.textContent = intent as string
    }, [keys, this.intent] as const)
  }

  private schedule(at: number, run: () => Promise<void>) {
    this.due.push({ at, run })
  }

  private async down(k: string) {
    if (this.held.has(k)) return
    this.held.add(k)
    this.overlayDirty = true
    await this.page.keyboard.down(k)
  }

  private async up(k: string) {
    if (!this.held.has(k)) return
    this.held.delete(k)
    this.overlayDirty = true
    await this.page.keyboard.up(k)
  }

  private async capture() {
    await this.drawOverlay()
    const file = join(this.clip!.dir, 'frames', `${String(++this.shot).padStart(6, '0')}.jpg`)
    await this.page.screenshot({ path: file, type: 'jpeg', quality: 82 })
  }

  /** Joins the saved frames into clip.mp4 (needs ffmpeg) and removes them. Returns the path, or null. */
  finishClip(): string | null {
    if (!this.clip || !this.shot) return null
    const out = join(this.clip.dir, 'clip.mp4')
    try {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(60 / this.drawEvery), '-i', join(this.clip.dir, 'frames', '%06d.jpg'),
        '-vf', 'scale=960:-2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '30', '-movflags', '+faststart', out])
      rmSync(join(this.clip.dir, 'frames'), { recursive: true, force: true })
      return out
    } catch (e) {
      this.note(`ffmpeg failed: ${(e as Error).message}`)
      return null
    }
  }

  save(dir: string, summary: Record<string, unknown>) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'run.json'), JSON.stringify({ skill: this.skill, ...summary }, null, 2))
    writeFileSync(join(dir, 'log.txt'), this.log.join('\n') + '\n')
  }
}

/** Opens the game in test mode with the character at x, z looking along yawDeg (0 north, 90 west). */
export async function openAt(page: Page, base: string, x: number, z: number, yawDeg: number, init?: Record<string, string>) {
  await page.goto('about:blank')
  if (init) await page.addInitScript((kv) => {
    if (location.protocol.startsWith('http')) for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v)
  }, init)
  await page.goto(`${base}/?test#at=${x},${z},${yawDeg}`)
  await page.locator('canvas[data-ready="1"]').waitFor({ timeout: 120_000 })
}

/** Camera yaw (degrees, as #at=) that looks from a to b. */
export const yawTowards = (ax: number, az: number, bx: number, bz: number) => (Math.atan2(-(bx - ax), -(bz - az)) * 180) / Math.PI

/** The W/A/S/D keys that move toward world direction (dx, dz) for a camera at yawDeg. */
export function keysToward(dx: number, dz: number, yawDeg: number, dead = 0.35): string[] {
  const y = (yawDeg * Math.PI) / 180
  const len = Math.hypot(dx, dz)
  if (len < 1e-3) return []
  const f = (dx * -Math.sin(y) + dz * -Math.cos(y)) / len
  const r = (dx * Math.cos(y) + dz * -Math.sin(y)) / len
  const keys: string[] = []
  if (f > dead) keys.push('KeyW')
  if (f < -dead) keys.push('KeyS')
  if (r > dead) keys.push('KeyD')
  if (r < -dead) keys.push('KeyA')
  return keys
}
