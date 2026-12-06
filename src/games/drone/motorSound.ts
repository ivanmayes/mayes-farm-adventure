/**
 * The drone's motor whine: a loop whose pitch and loudness follow the props
 * (faster flying, climbing and boosting spin them up). Web Audio, no files;
 * shares the M mute setting and is silent in ?test mode, like sfx.ts.
 */
import { TEST_MODE } from '../../debug/testHooks'

const MUTE_KEY = 'farm-adventure:muted'
let ctx: AudioContext | null = null
let nodes: { a: OscillatorNode; b: OscillatorNode; gain: GainNode; filter: BiquadFilterNode } | null = null

function start(): typeof nodes {
  if (nodes) return nodes
  if (TEST_MODE || typeof AudioContext === 'undefined') return null
  try {
    ctx ??= new AudioContext()
  } catch {
    return null
  }
  const c = ctx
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
  nodes = { a, b, gain, filter }
  return nodes
}

/** Call every frame: `spin` is the props' speed (0 = off), `boost` adds a brighter edge. */
export function motorHum(spin: number, boost: boolean) {
  const muted = typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1'
  if (spin <= 0 || muted) {
    if (nodes && ctx) nodes.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.08)
    return
  }
  const n = start()
  if (!n || !ctx) return
  if (ctx.state === 'suspended') void ctx.resume()
  const t = ctx.currentTime
  const f = 90 + spin * 2.4
  n.a.frequency.setTargetAtTime(f, t, 0.05)
  n.b.frequency.setTargetAtTime(f * 1.013, t, 0.05)
  n.filter.frequency.setTargetAtTime(boost ? 2400 : 1100, t, 0.1)
  n.gain.gain.setTargetAtTime(Math.min(0.05, 0.015 + spin * 0.0003), t, 0.08)
}
