/**
 * Snapshot interpolation (plan KTD3): remote things are drawn at `room time - INTERP_DELAY_MS`,
 * between the two states around that time. Past the newest state they keep moving along its
 * velocity for up to MAX_EXTRAPOLATE_MS, then hold. Pure maths, checked in tools/check-multiplayer.ts.
 */
import { INTERP_DELAY_MS, MAX_EXTRAPOLATE_MS } from './protocol'

export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]

export interface Timed { t: number }

const lerp = (a: number, b: number, k: number) => a + (b - a) * k
export const lerp3 = (a: Vec3, b: Vec3, k: number): Vec3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]

/** Shortest-way blend of two angles (radians). */
export function lerpAngle(a: number, b: number, k: number) {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * k
}

/** Normalised lerp of two quaternions (close enough to slerp at 30 Hz). */
export function nlerpQuat(a: Quat, b: Quat, k: number): Quat {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const s = dot < 0 ? -1 : 1
  const q: Quat = [lerp(a[0], b[0] * s, k), lerp(a[1], b[1] * s, k), lerp(a[2], b[2] * s, k), lerp(a[3], b[3] * s, k)]
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}

/** Where to sample: the two states around `t` and how far between them (k), or past the newest by `ahead` ms. */
export interface Bracket<T> { a: T; b: T; k: number; ahead: number }

export class SnapshotBuffer<T extends Timed> {
  readonly items: T[] = []
  private readonly keep: number

  constructor(keep = 32) {
    this.keep = keep
  }

  push(s: T) {
    const items = this.items
    // Usually in order; a late one slots in (or is dropped if older than everything kept).
    if (items.length && s.t <= items[items.length - 1].t) {
      if (s.t <= items[0].t) return
      const i = items.findIndex((x) => x.t >= s.t)
      if (items[i].t === s.t) return
      items.splice(i, 0, s)
    } else items.push(s)
    if (items.length > this.keep) items.splice(0, items.length - this.keep)
  }

  get newest(): T | null {
    return this.items[this.items.length - 1] ?? null
  }

  clear() {
    this.items.length = 0
  }

  /** The states around room time `now - delay`. Null when empty. */
  bracket(now: number, delay = INTERP_DELAY_MS): Bracket<T> | null {
    const items = this.items
    if (!items.length) return null
    const t = now - delay
    const last = items[items.length - 1]
    if (t >= last.t) return { a: last, b: last, k: 0, ahead: Math.min(t - last.t, MAX_EXTRAPOLATE_MS) }
    if (t <= items[0].t) return { a: items[0], b: items[0], k: 0, ahead: 0 }
    let i = items.length - 1
    while (i > 0 && items[i - 1].t > t) i--
    const a = items[i - 1], b = items[i]
    return { a, b, k: (t - a.t) / (b.t - a.t || 1), ahead: 0 }
  }
}

/** A position from a bracket: interpolated, or extrapolated along the velocity `v` (m/s). */
export function samplePos(br: Bracket<Timed>, pa: Vec3, pb: Vec3, v: Vec3): Vec3 {
  if (br.ahead > 0) {
    const s = br.ahead / 1000
    return [pb[0] + v[0] * s, pb[1] + v[1] * s, pb[2] + v[2] * s]
  }
  return lerp3(pa, pb, br.k)
}
