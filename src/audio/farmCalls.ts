/**
 * The farm animals' voices: now and then a cow moos (the bull lower), a horse
 * whinnies or the donkey brays, from where it stands (panned, duller far off).
 * Quiet at night. Chickens call from Chickens.tsx, wildlife from wildlife/calls.ts.
 * Recorded samples (samples.ts), on the mixer's animals bus (the Animals slider).
 */
import type * as THREE from 'three'
import { herdAnimals } from '../scene/Animals'
import { sfx, spatial } from './sfx'

/** Per kind: how far it's heard (m), and the gap between calls (s) from the nearest of that kind. */
const VOICE: Record<string, { range: number; gap: [number, number]; call: (k: number) => void }> = {
  Cow: { range: 140, gap: [10, 28], call: (k) => sfx.moo(k) },
  Bull: { range: 160, gap: [35, 80], call: (k) => sfx.moo(k, true) },
  Horse: { range: 110, gap: [25, 60], call: (k) => sfx.whinny(k) },
  Horse_White: { range: 110, gap: [25, 60], call: (k) => sfx.whinny(k) },
  Donkey: { range: 170, gap: [45, 110], call: (k) => sfx.bray(k) },
}
/** Kinds that share one timer (the two horse colours). */
const GROUP: Record<string, string> = { Horse_White: 'Horse' }

const next = new Map<string, number>()
/** Calls made, by kind (tests and the console read this). */
export const farmCallLog: string[] = []

const isNight = (hour: number) => hour < 6 || hour > 20.5

export function farmCalls(camera: THREE.Camera, now: number, _dt: number, hour: number) {
  if (!herdAnimals.length) return
  const { x, z } = camera.position
  // Camera's flat right vector, for panning.
  const e = camera.matrixWorld.elements
  const rx = e[0], rz = e[2], rl = Math.hypot(rx, rz) || 1
  // Nearest animal of each kind.
  const nearest = new Map<string, { d: number; ax: number; az: number; kind: string }>()
  for (const a of herdAnimals) {
    if (a.claimed) continue
    const v = VOICE[a.kind]
    if (!v) continue
    const d = Math.hypot(a.root.position.x - x, a.root.position.z - z)
    if (d > v.range) continue
    const g = GROUP[a.kind] ?? a.kind
    const n = nearest.get(g)
    if (!n || d < n.d) nearest.set(g, { d, ax: a.root.position.x, az: a.root.position.z, kind: a.kind })
  }
  for (const [g, n] of nearest) {
    const v = VOICE[n.kind]
    const due = next.get(g)
    const gap = () => (v.gap[0] + Math.random() * (v.gap[1] - v.gap[0])) * (isNight(hour) ? 3 : 1)
    // First time in range: wait a little, so arriving at a field doesn't set off a chorus.
    if (due === undefined) { next.set(g, now + 2 + Math.random() * v.gap[0]); continue }
    if (now < due) continue
    next.set(g, now + gap())
    const pan = n.d > 0.5 ? (((n.ax - x) * rx + (n.az - z) * rz) / (n.d * rl)) * 0.85 : 0
    const k = Math.max(0.15, 1 - n.d / v.range)
    farmCallLog.push(n.kind)
    if (farmCallLog.length > 30) farmCallLog.shift()
    spatial(pan, n.d / v.range, () => v.call(k))
  }
}
