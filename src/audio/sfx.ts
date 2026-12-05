/**
 * One-shot sound effects, synthesized with Web Audio (no sound files), like the
 * ambience. Shares the M mute setting. Silent in ?test mode.
 */
import { TEST_MODE } from '../debug/testHooks'

const MUTE_KEY = 'farm-adventure:muted'
let ctx: AudioContext | null = null

function audio(): AudioContext | null {
  if (TEST_MODE || typeof AudioContext === 'undefined') return null
  if (localStorage.getItem(MUTE_KEY) === '1') return null
  try {
    ctx ??= new AudioContext()
  } catch {
    return null
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

/** Trampoline: a springy "boing" whose pitch and loudness follow the landing speed (m/s). */
export function boing(impact: number) {
  const c = audio()
  if (!c) return
  const t = c.currentTime
  const k = Math.min(1, impact / 14)
  const out = c.createGain()
  out.gain.setValueAtTime(0.0001, t)
  out.gain.exponentialRampToValueAtTime(0.12 + 0.2 * k, t + 0.012)
  out.gain.exponentialRampToValueAtTime(0.0001, t + 0.45)
  out.connect(c.destination)
  // The mat: a sine that sags and springs back up.
  const o = c.createOscillator()
  o.type = 'sine'
  o.frequency.setValueAtTime(150 - 40 * k, t)
  o.frequency.exponentialRampToValueAtTime(90 - 20 * k, t + 0.06)
  o.frequency.exponentialRampToValueAtTime(260 + 120 * k, t + 0.3)
  o.connect(out)
  o.start(t)
  o.stop(t + 0.5)
  // The springs: a short metallic twang.
  const s = c.createOscillator()
  s.type = 'triangle'
  s.frequency.setValueAtTime(1300, t)
  s.frequency.exponentialRampToValueAtTime(700, t + 0.15)
  const sg = c.createGain()
  sg.gain.setValueAtTime(0.03 + 0.04 * k, t)
  sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18)
  s.connect(sg).connect(c.destination)
  s.start(t)
  s.stop(t + 0.2)
}
