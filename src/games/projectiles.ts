/**
 * Thrown and shot things: stones, slingshot pellets, foam darts, a fishing lure,
 * drone shots. Simple ballistic flight (our own integrator, so tests repeat
 * exactly), checked each step against targets (targets.ts), the farm's colliders
 * (a Rapier ray cast: buildings, trees, rocks, vehicles) and the ground and water.
 *
 *   launch({ kind: 'stone', pos, vel, onEvent: (e) => { if (e.type === 'water') ... } })
 *
 * Stones can skip: hit the water flat and fast (under ~20 degrees, over ~6 m/s)
 * and they bounce, losing speed each time, and the 'water' event says how many skips.
 */
import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { waterLevelAt } from '../world/water'
import { hitTarget, segmentHitsTarget, type Target } from './targets'
import { emitGameEvent } from './events'
import { fx } from './fx'
import { sfx } from '../audio/sfx'
import { skipModel, type Skipper } from './skip'

export type ProjectileKind = 'stone' | 'pellet' | 'dart' | 'ball' | 'lure' | 'bolt' | 'boot'

export type ProjectileEvent =
  | { type: 'target'; target: Target; point: THREE.Vector3; speed: number }
  | { type: 'water'; point: THREE.Vector3; speed: number; skipped: boolean; skips: number }
  | { type: 'ground'; point: THREE.Vector3; speed: number }
  | { type: 'solid'; point: THREE.Vector3; speed: number; collider: number }
  | { type: 'rest'; point: THREE.Vector3 }
  | { type: 'gone' }

export interface LaunchOptions {
  kind: ProjectileKind
  pos: THREE.Vector3
  vel: THREE.Vector3
  /** m/s² down. Default 9.81; darts and drone bolts use less. */
  gravity?: number
  radius?: number
  /** Bounce off ground and solids (0 = stop dead). Default 0.3. */
  bounce?: number
  /** Can skip on water (stones). */
  skip?: boolean
  /** A flat stone's tilt and spin: skips by the fuller model in skip.ts instead of the simple rule. */
  skipper?: Skipper
  /** Floats where it lands in water instead of sinking (lures, balls). */
  floats?: boolean
  /** Seconds before it disappears. Default 8. */
  life?: number
  onEvent?: (e: ProjectileEvent, p: Projectile) => void
}

export interface Projectile extends Required<Omit<LaunchOptions, 'onEvent' | 'pos' | 'vel' | 'skipper'>> {
  skipper?: Skipper
  id: number
  pos: THREE.Vector3
  vel: THREE.Vector3
  age: number
  skips: number
  resting: boolean
  floating: boolean
  alive: boolean
  /** It has left its landing ring (only the first landing gets one). */
  marked: boolean
  onEvent?: LaunchOptions['onEvent']
}

/** How each kind is drawn (Games.tsx) and the colour of the ring it leaves where it lands. */
export const SHOT_COLOUR: Record<ProjectileKind, string> = {
  stone: '#8a8580', pellet: '#ffd23a', dart: '#ff7a1a', ball: '#e8e2d0', lure: '#e33b2e', bolt: '#7fe0ff', boot: '#6b4426',
}
/** Shots (not throws) leave a ring where they first land, so you can see where a miss went. */
const MARKS: Partial<Record<ProjectileKind, true>> = { pellet: true, dart: true, bolt: true }

const DEFAULT_RADIUS: Record<ProjectileKind, number> = { stone: 0.05, pellet: 0.015, dart: 0.02, ball: 0.12, lure: 0.03, bolt: 0.05, boot: 0.1 }

let physics: { R: typeof RAPIER; world: RAPIER.World; hm: Heightmap; ignore?: () => RAPIER.Collider | undefined } | null = null
const live: Projectile[] = []
let nextId = 1

/** Hooks the projectiles up to the physics world (Player does it once; tests do it themselves). */
export function initProjectiles(R: typeof RAPIER, world: RAPIER.World, hm: Heightmap, ignore?: () => RAPIER.Collider | undefined) {
  physics = { R, world, hm, ignore }
}

/** The physics world projectiles fly in, for games that add their own solid things (the swing's hay bale). */
export const projectileWorld = () => (physics ? { R: physics.R, world: physics.world } : null)

export function launch(o: LaunchOptions): Projectile {
  const p: Projectile = {
    id: nextId++, kind: o.kind, pos: o.pos.clone(), vel: o.vel.clone(),
    gravity: o.gravity ?? 9.81, radius: o.radius ?? DEFAULT_RADIUS[o.kind], bounce: o.bounce ?? 0.3,
    skip: o.skip ?? false, skipper: o.skipper ? { ...o.skipper } : undefined, floats: o.floats ?? false, life: o.life ?? 8,
    age: 0, skips: 0, resting: false, floating: false, alive: true, marked: false, onEvent: o.onEvent,
  }
  live.push(p)
  return p
}

export const liveProjectiles = () => live
export function removeProjectile(p: Projectile) {
  p.alive = false
}
export function clearProjectiles() {
  for (const p of live) p.alive = false
}

/** Where something launched from `pos` at `vel` will be over time: for the aim arc. Stops at the ground. */
export function predictPath(pos: THREE.Vector3, vel: THREE.Vector3, gravity = 9.81, out: THREE.Vector3[] = [], steps = 40, dt = 0.05): THREE.Vector3[] {
  out.length = 0
  const p = pos.clone(), v = vel.clone()
  for (let i = 0; i < steps; i++) {
    out.push(p.clone())
    v.y -= gravity * dt
    p.addScaledVector(v, dt)
    if (physics && p.y < Math.max(sampleHeight(physics.hm, p.x, p.z), waterLevelAt(p.x, p.z))) { out.push(p.clone()); break }
  }
  return out
}

const seg = { a: new THREE.Vector3(), b: new THREE.Vector3(), d: new THREE.Vector3(), n: new THREE.Vector3(), p: new THREE.Vector3() }

/** Moves every projectile forward. Called by <Games/> each frame (sub-stepped for fast shots). */
export function tickProjectiles(dt: number) {
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)))
  const h = dt / steps
  for (let s = 0; s < steps; s++) for (const p of live) if (p.alive) step(p, h)
  for (let i = live.length - 1; i >= 0; i--) if (!live[i].alive) live.splice(i, 1)
}

function emit(p: Projectile, e: ProjectileEvent) {
  p.onEvent?.(e, p)
}

function step(p: Projectile, dt: number) {
  p.age += dt
  if (p.age > p.life) { p.alive = false; emit(p, { type: 'gone' }); return }
  if (p.resting || p.floating) return
  const { a, b, d } = seg
  a.copy(p.pos)
  p.vel.y -= p.gravity * dt
  b.copy(p.pos).addScaledVector(p.vel, dt)
  const speed = p.vel.length()

  // Targets first: they sit on top of everything else.
  const th = segmentHitsTarget(a, b, p.radius)
  if (th) {
    const point = a.clone().lerp(b, th.t)
    hitTarget(th.target, { point, velocity: p.vel.clone(), by: 'projectile' })
    if (MARKS[p.kind]) fx.hit()
    emit(p, { type: 'target', target: th.target, point, speed })
    p.vel.multiplyScalar(-0.2)
    p.pos.copy(point)
    return
  }

  // Farm colliders (buildings, trunks, rocks, vehicles, fences...).
  if (physics) {
    d.subVectors(b, a)
    const len = d.length()
    if (len > 1e-6) {
      const ray = new physics.R.Ray(a, d.clone().divideScalar(len))
      const ign = physics.ignore?.()
      const hit = physics.world.castRayAndGetNormal(ray, len + p.radius, true, undefined, undefined, ign)
      if (hit && hit.collider.shapeType() !== physics.R.ShapeType.HeightField) {
        const point = a.clone().addScaledVector(ray.dir as THREE.Vector3, Math.max(0, hit.timeOfImpact - p.radius))
        emit(p, { type: 'solid', point, speed, collider: hit.collider.handle })
        sfx.thunk(Math.min(1, speed / 25))
        const n = seg.n.set(hit.normal.x, hit.normal.y, hit.normal.z)
        landed(p, point, n)
        if (speed > 4) fx.puff(point.x, point.y, point.z, 0.25)
        p.vel.reflect(n).multiplyScalar(p.bounce)
        p.pos.copy(point)
        if (p.bounce === 0 || p.vel.length() < 0.5) settle(p, point)
        return
      }
    }
  }

  // Water.
  const wl = waterLevelAt(b.x, b.z)
  const ground = physics ? sampleHeight(physics.hm, b.x, b.z) : -Infinity
  if (wl > ground && a.y >= wl && b.y < wl) {
    const f = (a.y - wl) / (a.y - b.y)
    const point = a.clone().lerp(b, f)
    point.y = wl
    const hs = Math.hypot(p.vel.x, p.vel.z)
    const angle = Math.atan2(-p.vel.y, hs)
    let skipped: boolean
    let up = 0, keep = 0
    if (p.skipper) {
      const r = skipModel(hs, p.vel.y, p.skipper)
      skipped = r.skip; up = r.vy; keep = r.keep
    } else {
      skipped = p.skip && hs > 6 && angle < THREE.MathUtils.degToRad(20)
      up = -p.vel.y * 0.55; keep = 0.8
    }
    if (skipped) {
      p.skips++
      p.vel.y = up
      p.vel.x *= keep
      p.vel.z *= keep
      p.pos.copy(point).setY(wl + 0.01)
      fx.ripple(point.x, wl, point.z, 0.4)
      sfx.plip(p.skips - 1)
    } else {
      p.pos.copy(point)
      fx.splash(point.x, wl, point.z, Math.min(1, p.radius * 6 + speed / 40))
      sfx.splash(Math.min(1, p.radius * 4 + speed / 50))
      if (p.floats) { p.floating = true; p.vel.set(0, 0, 0) } else p.alive = false
    }
    emit(p, { type: 'water', point, speed, skipped, skips: p.skips })
    if (!skipped) emitGameEvent('projectile:water', { kind: p.kind, skips: p.skips })
    return
  }

  // Ground.
  if (physics && b.y - p.radius < ground) {
    const point = b.clone().setY(ground + p.radius)
    emit(p, { type: 'ground', point, speed })
    // Shots get a small puff and a ring (landed); a big dust cloud hides where they went.
    if (speed > 4) fx.puff(point.x, ground, point.z, MARKS[p.kind] && !p.marked ? 0.25 : Math.min(1, speed / 20))
    const e = 0.02
    const nx = sampleHeight(physics.hm, b.x - e, b.z) - sampleHeight(physics.hm, b.x + e, b.z)
    const nz = sampleHeight(physics.hm, b.x, b.z - e) - sampleHeight(physics.hm, b.x, b.z + e)
    seg.n.set(nx, 2 * e, nz).normalize()
    landed(p, seg.p.set(point.x, ground, point.z), seg.n)
    if (p.bounce > 0 && speed > 2) {
      p.vel.reflect(seg.n).multiplyScalar(p.bounce)
      p.pos.copy(point)
    } else settle(p, point)
    return
  }
  p.pos.copy(b)
}

/** First landing of a shot: a ring on the surface, so a miss shows where it went. */
function landed(p: Projectile, point: THREE.Vector3, n: THREE.Vector3) {
  if (p.marked || !MARKS[p.kind]) return
  p.marked = true
  fx.mark(point.x + n.x * 0.02, point.y + n.y * 0.02, point.z + n.z * 0.02, n.x, n.y, n.z, SHOT_COLOUR[p.kind])
}

function settle(p: Projectile, point: THREE.Vector3) {
  p.resting = true
  p.vel.set(0, 0, 0)
  p.pos.copy(point)
  p.life = Math.min(p.life, p.age + 4) // lie there a moment, then go
  emit(p, { type: 'rest', point })
}

/**
 * Instant shot along a ray (drone lasers, a foam blaster): the first target or solid it meets.
 * Returns what it hit, or null within `range`.
 */
/** What a ray meets first (a target, a collider or the ground), without hitting it: rangefinders. */
export function probe(origin: THREE.Vector3, dir: THREE.Vector3, range = 80): { target?: Target; point: THREE.Vector3 } | null {
  const end = origin.clone().addScaledVector(dir, range)
  const th = segmentHitsTarget(origin, end)
  let solidT = Infinity
  if (physics) {
    const hit = physics.world.castRay(new physics.R.Ray(origin, dir), range, true, undefined, undefined, physics.ignore?.())
    if (hit) solidT = hit.timeOfImpact / range
  }
  if (th && th.t <= solidT) return { target: th.target, point: origin.clone().lerp(end, th.t) }
  if (solidT < Infinity) return { point: origin.clone().lerp(end, solidT) }
  return null
}

export function hitscan(origin: THREE.Vector3, dir: THREE.Vector3, range = 80): { target?: Target; point: THREE.Vector3 } | null {
  const end = origin.clone().addScaledVector(dir, range)
  const th = segmentHitsTarget(origin, end)
  let solidT = Infinity
  if (physics) {
    const hit = physics.world.castRay(new physics.R.Ray(origin, dir), range, true, undefined, undefined, physics.ignore?.())
    if (hit) solidT = hit.timeOfImpact / range
  }
  if (th && th.t * range <= solidT * range) {
    const point = origin.clone().lerp(end, th.t)
    hitTarget(th.target, { point, velocity: dir.clone().multiplyScalar(30), by: 'ray' })
    return { target: th.target, point }
  }
  if (solidT < Infinity) return { point: origin.clone().lerp(end, solidT) }
  return null
}
