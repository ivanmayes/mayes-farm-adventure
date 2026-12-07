/**
 * The drone's own sounds, Web Audio, no files; shares the M mute setting and is
 * silent in ?test mode, like sfx.ts:
 *  - motorHum(spin, boost): the motor whine, every frame; pitch and loudness follow the props;
 *  - windRush(speed): air rushing past, louder and brighter the faster you go;
 *  - ringChime(streak): a ring pass, a note higher for each clean ring in a row.
 */
import { TEST_MODE } from '../../debug/testHooks'

const MUTE_KEY = 'farm-adventure:muted'
let ctx: AudioContext | null = null
/** Ring chimes played (tests read this; silent in test mode). */
export const chimeLog: number[] = []

const muted = () => typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1'

function audio(): AudioContext | null {
  if (TEST_MODE || typeof AudioContext === 'undefined' || muted()) return null
  try {
    ctx ??= new AudioContext()
  } catch {
    return null
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

let motor: { a: OscillatorNode; b: OscillatorNode; gain: GainNode; filter: BiquadFilterNode } | null = null

/** Call every frame: `spin` is the props' speed (0 = off), `boost` adds a brighter edge. */
export function motorHum(spin: number, boost: boolean) {
  if (spin <= 0 || muted()) {
    if (motor && ctx) motor.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.08)
    return
  }
  const c = audio()
  if (!c) return
  if (!motor) {
    const gain = c.createGain()
    gain.gain.value = 0
    const filter = c.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 900
    // Two slightly detuned saws: the beating sounds like four props.
    const a = c.createOscillator(), b = c.createOscillator()
    a.type = b.type = 'sawtooth'
    a.connect(filter); b.connect(filter)
    filter.connect(gain).connect(c.destination)
    a.start(); b.start()
    motor = { a, b, gain, filter }
  }
  const t = c.currentTime
  const f = 90 + spin * 2.4
  motor.a.frequency.setTargetAtTime(f, t, 0.05)
  motor.b.frequency.setTargetAtTime(f * 1.013, t, 0.05)
  motor.filter.frequency.setTargetAtTime(boost ? 1600 : 1000, t, 0.1)
  // Ivan 2026-12-07: too loud; about 40% of what it was.
  motor.gain.gain.setTargetAtTime(Math.min(0.02, 0.006 + spin * 0.00012), t, 0.08)
}

let wind: { gain: GainNode; filter: BiquadFilterNode } | null = null

/** Call every frame with the drone's speed (m/s); 0 to fade it out. */
export function windRush(speed: number) {
  if (speed < 3 || muted()) {
    if (wind && ctx) wind.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.2)
    return
  }
  const c = audio()
  if (!c) return
  if (!wind) {
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const src = c.createBufferSource()
    src.buffer = buf
    src.loop = true
    const filter = c.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 0.7
    const gain = c.createGain()
    gain.gain.value = 0
    src.connect(filter).connect(gain).connect(c.destination)
    src.start()
    wind = { gain, filter }
  }
  const t = c.currentTime, k = Math.min(1, (speed - 3) / 30)
  wind.filter.frequency.setTargetAtTime(300 + k * 1500, t, 0.15)
  wind.gain.gain.setTargetAtTime(0.02 * k * k + 0.002, t, 0.15)
}

/** A ring pass: a bright two-note chime, a step higher for each clean ring in a row (up to an octave and a half). */
export function ringChime(streak: number) {
  chimeLog.push(streak)
  if (chimeLog.length > 50) chimeLog.shift()
  const c = audio()
  if (!c) return
  const steps = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19]
  const base = 660 * Math.pow(2, steps[Math.min(streak, steps.length - 1)] / 12)
  const t = c.currentTime
  for (const [f, at] of [[base, 0], [base * 1.5, 0.07]] as const) {
    const o = c.createOscillator()
    o.type = 'triangle'
    o.frequency.value = f
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t + at)
    g.gain.exponentialRampToValueAtTime(0.12, t + at + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.45)
    o.connect(g).connect(c.destination)
    o.start(t + at)
    o.stop(t + at + 0.5)
  }
}
