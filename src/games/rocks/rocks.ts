/**
 * Rocks at the big pond: the rocks you hold, how they're thrown, what each throw
 * did, the two rock piles, and free throwing between games. The games
 * (skipIt.ts, cans.ts, splash.ts) build on this.
 *
 *   Flat stones go sidearm and skip by the model in skip.ts: tilt them with the
 *   mouse wheel / LB-RB while aiming, and let go right when the charge fills for
 *   a perfect flick. Big rocks go overhand, never skip, and make big splashes.
 *
 * Pure TypeScript (no React): the scene (src/scene/RockPond.tsx) calls tickRocks
 * each frame and draws the pond pieces; Node tests drive it directly.
 */
import * as THREE from 'three'
import { create } from 'zustand'
import type { Heightmap } from '../../terrain/heightmap'
import { equipTool, heldTool, aimState, type Tool } from '../aim'
import { launch, type ProjectileEvent, type Projectile } from '../projectiles'
import { registerInteractable } from '../interact'
import { listTargets } from '../targets'
import { activeRun, shout, type Run } from '../activities'
import { playClip, freezePlayer } from '../playerApi'
import { sfx } from '../../audio/sfx'
import { player } from '../../player/motor'
import { rockAssist, registerRockAssistSign } from './assist'
import { MAX_SPIN, BEST_TILT, releaseWord, spinFromRelease, skipModel } from '../skip'
import { waterLevelAt } from '../../world/water'
import { releaseFeel, skipFeel, ringFeel, farFeel, stoneDoneFeel, plunkHint, splashFeel, splashPoints } from './rockJuice'
import { recordBest } from './board'
import { rockPondLayout, type RockPondLayout } from './layout'

export type RockKind = 'flat' | 'big'

/** What one throw did, once the rock has stopped. */
export interface ThrowResult {
  kind: RockKind
  /** Which throw this was (counts up from 1 since the page loaded). */
  n: number
  skips: number
  /** Indexes of the floating rings a skip went through. */
  rings: number[]
  /** Reached the far (east) end of the pond. */
  far: boolean
  /** Big rocks: splash size 0..1 and how far from the buoy it landed (m). */
  splash: { size: number; buoyDist: number } | null
  /** Release word: perfect flick, late, soft. */
  release: string
}

export type ThrowListener = {
  /** A rock hit a target (a can); skipsBefore says if it skipped on the way. */
  onTarget?: (id: string, skipsBefore: number, n: number) => void
  onSkip?: (skips: number) => void
  onDone?: (r: ThrowResult) => void
}

const ROCK_RADIUS: Record<RockKind, number> = { flat: 0.06, big: 0.17 }

/** The rocks in hand and the tilt you've set. */
export const rockHand = {
  kind: null as RockKind | null,
  tilt: BEST_TILT,
  last: null as ThrowResult | null,
  /** When each ring last had a stone go through (seconds of rocks time), for the scene's flash. */
  ringFlash: [-10, -10, -10],
  time: 0,
  thrown: 0,
}

/** For the HUD: which rocks you hold (the controls strip shows the throw keys then). */
export const useRockHud = create<{ holding: RockKind | null }>(() => ({ holding: null }))

let layout: RockPondLayout | null = null
const listeners = new Set<ThrowListener>()

/** Hear about throws (a game, while it runs). Returns the off switch. */
export function onRockThrow(l: ThrowListener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const rocksLayout = () => layout

/** A tool that throws rocks of this kind (aim.ts). `ammo` undefined = endless. */
export function rocksTool(kind: RockKind, ammo?: number): Tool {
  const a = rockAssist()
  const flat = kind === 'flat'
  return {
    id: flat ? 'rocks-flat' : 'rocks-big',
    name: flat ? 'Flat stones' : 'Big rocks',
    speed: flat ? 17 : 10,
    minSpeed: flat ? 7 : 4,
    chargeTime: flat ? 0.8 : 0.9,
    gravity: 9.81,
    arc: a.arc,
    loft: flat ? 1 : 12,
    cooldown: 0.5,
    tilt: flat && !a.lockTilt,
    ammo,
    clip: { aim: 'Pistol_Aim_Neutral', fire: flat ? 'Melee_Hook' : 'OverhandThrow' },
    fire: (shot) => throwRock(kind, shot.origin, shot.velocity, shot.power, shot.overHold),
  }
}

const G = 9.81

/**
 * Aim help for cans: if this throw would pass within `reach` metres of a standing
 * can before it meets the water, send it at that can instead, same speed, low arc.
 * Returns the new velocity, or null to leave the throw alone.
 */
export function canHelp(origin: THREE.Vector3, vel: THREE.Vector3, reach: number, waterY: number): THREE.Vector3 | null {
  if (reach <= 0) return null
  let best: { d: number; x: number; y: number; z: number } | null = null
  for (const t of listTargets()) {
    if (!t.up || t.kind !== 'can') continue
    const cy = t.y + (t.height ?? 0) / 2
    for (let s = 0; s < 4; s += 0.01) {
      const y = origin.y + vel.y * s - (G / 2) * s * s
      if (y < waterY) break
      const d = Math.hypot(origin.x + vel.x * s - t.x, y - cy, origin.z + vel.z * s - t.z)
      if (d < reach && (!best || d < best.d)) best = { d, x: t.x, y: cy, z: t.z }
    }
  }
  if (!best) return null
  const speed = vel.length()
  const dx = best.x - origin.x, dz = best.z - origin.z, h = Math.hypot(dx, dz), dy = best.y - origin.y
  const disc = speed ** 4 - G * (G * h * h + 2 * dy * speed * speed)
  if (disc < 0 || h < 0.5) return null
  const pitch = Math.atan((speed * speed - Math.sqrt(disc)) / (G * h))
  return new THREE.Vector3((dx / h) * Math.cos(pitch), Math.sin(pitch), (dz / h) * Math.cos(pitch)).multiplyScalar(speed)
}

/** Throws one rock (the tool's fire; tests call it directly). */
export function throwRock(kind: RockKind, origin: THREE.Vector3, velocity: THREE.Vector3, power = 1, overHold = 0): Projectile {
  const a = rockAssist()
  const pos = origin.clone()
  // Crouching lets go lower, so the stone comes in flatter.
  if (player.motor?.crouching) pos.y -= 0.55
  const flat = kind === 'flat'
  const helped = layout ? canHelp(pos, velocity, a.canHelp, layout.level) : null
  if (helped) velocity = helped
  const spin = a.autoSpin ? MAX_SPIN : spinFromRelease(overHold, power)
  const tilt = a.lockTilt ? BEST_TILT : rockHand.tilt
  const state = { skips: 0, rings: new Set<number>(), far: false, splash: null as ThrowResult['splash'], done: false }
  const release = a.autoSpin ? 'perfect flick' : releaseWord(overHold, power)
  const n = ++rockHand.thrown
  sfx.whoosh(0.3 + power * 0.5)
  releaseFeel(pos, power, release === 'perfect flick')
  let hint = ''
  let lastPoint: THREE.Vector3 | null = null
  const finish = () => {
    if (state.done) return
    state.done = true
    const r: ThrowResult = { kind, n, skips: state.skips, rings: [...state.rings], far: state.far, splash: state.splash, release }
    rockHand.last = r
    if (flat) stoneDoneFeel(lastPoint, r.skips, r.far)
    if (flat && r.skips > 0 && recordBest('throw', r.skips)) shout(`${r.skips} skips! New best`)
    else if (flat && !r.skips && hint) shout(hint)
    else if (flat && !activeRun() && r.skips) shout(`${r.skips} skip${r.skips === 1 ? '' : 's'}${r.far ? ' · all the way across!' : ''}`)
    for (const l of listeners) l.onDone?.(r)
  }
  const onEvent = (e: ProjectileEvent, p: Projectile) => {
    const l = layout
    if (e.type === 'water') {
      lastPoint = e.point.clone()
      if (e.skipped) {
        state.skips = e.skips
        skipFeel(e.point, e.skips, e.speed)
        if (l) {
          l.rings.forEach((g, i) => {
            if (!state.rings.has(i) && Math.hypot(e.point.x - g.x, e.point.z - g.z) < g.r) {
              state.rings.add(i)
              rockHand.ringFlash[i] = rockHand.time
              ringFeel(e.point)
            }
          })
          if (e.point.x > l.farX && !state.far) { state.far = true; farFeel(e.point) }
        }
        for (const li of listeners) li.onSkip?.(e.skips)
        return
      }
      if (flat && state.skips === 0) {
        const hs = Math.hypot(p.vel.x, p.vel.z)
        const entry = THREE.MathUtils.radToDeg(Math.atan2(-p.vel.y, hs))
        hint = plunkHint({ steep: entry > a.window, tiltOff: Math.abs(tilt - BEST_TILT), spin, power })
      }
      if (!flat && l) {
        state.splash = { size: Math.min(1, p.radius * 5 + e.speed / 30), buoyDist: Math.hypot(e.point.x - l.buoy.x, e.point.z - l.buoy.z) }
        splashFeel(e.point, state.splash.size, state.splash.buoyDist, splashPoints(state.splash.size, state.splash.buoyDist))
      }
      finish()
    } else if (e.type === 'target') {
      for (const li of listeners) li.onTarget?.(e.target.id, state.skips, n)
    } else if (e.type === 'rest' || e.type === 'gone') {
      if (l && e.type === 'rest' && e.point.x > l.farX && state.skips > 0 && !state.far) { state.far = true; farFeel(e.point) }
      if (e.type === 'rest') lastPoint = e.point.clone()
      finish()
    }
  }
  return launch({
    kind: 'stone', pos, vel: velocity, radius: ROCK_RADIUS[kind], bounce: flat ? 0.25 : 0.1, life: 12,
    skip: flat, skipper: flat ? { tilt, spin, window: a.window, shape: 1 } : undefined, onEvent,
  })
}

/**
 * Teaching by layout: while you aim flat stones with the arc on, where the stone
 * would touch the water, first touch and the next few hops (a calm, average throw:
 * the real one wobbles a little). Fills `out` and returns how many points it holds.
 */
export function previewHops(out: THREE.Vector3[], max = 5): number {
  const tool = heldTool()
  const a = rockAssist()
  if (!a.arc || !tool || tool.id !== 'rocks-flat' || !(aimState.aiming || aimState.charging)) return 0
  // Before charging, show where a full flick would go (kids throw full).
  const power = aimState.charging ? aimState.charge : 1
  const speed = (tool.minSpeed ?? tool.speed) + (tool.speed - (tool.minSpeed ?? tool.speed)) * power
  const p = aimState.origin.clone()
  const v = aimState.dir.clone().multiplyScalar(speed)
  const skipper = { tilt: a.lockTilt ? BEST_TILT : rockHand.tilt, spin: a.autoSpin ? MAX_SPIN : spinFromRelease(0, Math.max(power, 0.999)), window: a.window, shape: 1 }
  const dt = 1 / 60
  let n = 0
  for (let i = 0; i < 60 * 6 && n < max; i++) {
    const wl = waterLevelAt(p.x, p.z)
    const prevY = p.y
    v.y -= 9.81 * dt
    p.addScaledVector(v, dt)
    if (p.y < aimState.origin.y - 30) break
    if (!Number.isFinite(wl)) continue
    if (prevY >= wl && p.y < wl) {
      if (!out[n]) out[n] = new THREE.Vector3()
      out[n++].set(p.x, wl, p.z)
      const r = skipModel(Math.hypot(v.x, v.z), v.y, skipper, () => 0.5)
      if (!r.skip) break
      v.y = r.vy
      v.x *= r.keep
      v.z *= r.keep
      p.y = wl + 0.01
      skipper.spin *= 0.9
    }
  }
  return n
}

/** Puts rocks in your hand: more of the same kind add up, another kind swaps. `n` undefined = endless. */
export function giveRocks(kind: RockKind, n?: number) {
  const held = heldTool()
  const same = rockHand.kind === kind && held?.id === `rocks-${kind}`
  const ammo = n === undefined ? undefined : (same && held?.ammo !== undefined ? held.ammo : 0) + n
  rockHand.kind = kind
  equipTool(rocksTool(kind, ammo))
  useRockHud.setState({ holding: kind })
}

export function dropRocks() {
  if (rockHand.kind && heldTool()?.id.startsWith('rocks-')) equipTool(null)
  rockHand.kind = null
  useRockHud.setState({ holding: null })
}

/**
 * For a game's onTick (it only runs after "Go!"): hands the rocks out once, so
 * nothing can be thrown in the countdown, and remembers where this run's throws start.
 */
export function handOutOnGo(run: Run, kind: RockKind, n?: number) {
  if (run.data.firstThrow !== undefined) return
  run.data.firstThrow = rockHand.thrown
  giveRocks(kind, n)
}

/** Was throw n made during this run (not a stone still flying from before it)? */
export const thrownInRun = (run: Run, n: number) => run.data.firstThrow !== undefined && n > (run.data.firstThrow as number)

const holdingRocks = () => !!rockHand.kind && !!heldTool()?.id.startsWith('rocks-')
export const rocksInHand = () => (holdingRocks() ? heldTool()!.ammo ?? Infinity : 0)

let tiltShownAt = -10

/** Every frame (`zoom` = this frame's wheel / LB-RB): tilt while aiming, keep the tool in step with the help level, drop rocks far from the pond. */
export function tickRocks(dt: number, playerPos?: { x: number; z: number }, zoom = 0) {
  rockHand.time += dt
  if (!holdingRocks()) return
  const tool = heldTool()!
  const a = rockAssist()
  tool.arc = a.arc
  tool.tilt = rockHand.kind === 'flat' && !a.lockTilt
  if (tool.tilt && aimState.aiming && zoom) {
    rockHand.tilt = THREE.MathUtils.clamp(rockHand.tilt - zoom * 3, 0, 45)
    if (rockHand.time - tiltShownAt > 0.12) {
      tiltShownAt = rockHand.time
      const t = Math.round(rockHand.tilt)
      shout(`Tilt ${t}°${Math.abs(t - BEST_TILT) <= 5 ? ' · just right' : t > BEST_TILT ? ' · too steep' : ' · too flat'}`)
    }
  }
  // Out of stones outside a game: put the empty hand away (the strip and wheel go back to normal).
  if (!activeRun() && holdingRocks() && heldTool()!.ammo === 0) dropRocks()
  if (!activeRun() && layout && playerPos && Math.hypot(playerPos.x - layout.centre.x, playerPos.z - layout.centre.z) > 60) dropRocks()
}

/** The rock piles, the help sign and the pond layout. Returns the off switch. */
export function registerRocks(hm: Heightmap): () => void {
  layout = rockPondLayout(hm)
  const l = layout
  const pile = (kind: RockKind, at: { x: number; z: number }) => registerInteractable({
    id: `rocks:pile:${kind}`,
    x: at.x,
    z: at.z,
    radius: 1.8,
    label: () => (activeRun() ? null : kind === 'flat' ? 'pick up flat stones' : 'pick up big rocks'),
    use: () => {
      giveRocks(kind, 5)
      playClip('PickUp_Table')
      freezePlayer(0.6)
      sfx.pickup()
      shout(kind === 'flat' ? 'Flat stones · right mouse / LT to aim' : 'Big rocks · right mouse / LT to aim')
    },
  })
  const offs = [pile('flat', l.piles.flat), pile('big', l.piles.big), registerRockAssistSign(l)]
  return () => {
    offs.forEach((off) => off())
    dropRocks()
    layout = null
  }
}
