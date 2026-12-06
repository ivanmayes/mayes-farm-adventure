/**
 * One-shot sound effects, synthesized with Web Audio (no sound files), like the
 * ambience. Shares the M mute setting. Silent in ?test mode.
 *
 *   import { sfx } from '../audio/sfx'
 *   sfx.ding()            sfx.splash(0.8)       sfx.boing(impact)
 *
 * Each takes an optional strength 0..1 where it makes sense. Add a sound by
 * writing a function here: a few oscillators or a burst of filtered noise.
 */
import { TEST_MODE } from '../debug/testHooks'

const MUTE_KEY = 'farm-adventure:muted'
let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null
/** Sounds played, by name (tests read this; also handy in the console). */
export const sfxLog: string[] = []

function audio(name: string): AudioContext | null {
  sfxLog.push(name)
  if (sfxLog.length > 50) sfxLog.shift()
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

function noiseBuffer(c: AudioContext) {
  if (noise) return noise
  noise = c.createBuffer(1, c.sampleRate, c.sampleRate)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return noise
}

/** A gain node that rises fast to `peak` and decays over `len` seconds, wired to the speakers. */
function env(c: AudioContext, t: number, peak: number, len: number, attack = 0.01) {
  const g = c.createGain()
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  g.connect(c.destination)
  return g
}

function tone(c: AudioContext, t: number, type: OscillatorType, f0: number, f1: number, len: number, peak: number, attack = 0.01) {
  const o = c.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f0, t)
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + len)
  o.connect(env(c, t, peak, len, attack))
  o.start(t)
  o.stop(t + len + 0.02)
}

function burst(c: AudioContext, t: number, filter: BiquadFilterType, f0: number, f1: number, len: number, peak: number, q = 1) {
  const s = c.createBufferSource()
  s.buffer = noiseBuffer(c)
  const f = c.createBiquadFilter()
  f.type = filter
  f.Q.value = q
  f.frequency.setValueAtTime(f0, t)
  f.frequency.exponentialRampToValueAtTime(f1, t + len)
  s.connect(f).connect(env(c, t, peak, len, 0.005))
  s.start(t)
  s.stop(t + len + 0.02)
}

export const sfx = {
  /** Trampoline: a springy "boing"; pitch and loudness follow the landing speed (m/s). */
  boing(impact: number) {
    const c = audio('boing')
    if (!c) return
    const t = c.currentTime, k = Math.min(1, impact / 14)
    const out = env(c, t, 0.12 + 0.2 * k, 0.45, 0.012)
    const o = c.createOscillator()
    o.frequency.setValueAtTime(150 - 40 * k, t)
    o.frequency.exponentialRampToValueAtTime(90 - 20 * k, t + 0.06)
    o.frequency.exponentialRampToValueAtTime(260 + 120 * k, t + 0.3)
    o.connect(out)
    o.start(t)
    o.stop(t + 0.5)
    tone(c, t, 'triangle', 1300, 700, 0.18, 0.03 + 0.04 * k, 0.003)
  },
  /** Countdown beep. */
  tick() {
    const c = audio('tick')
    if (c) tone(c, c.currentTime, 'square', 660, 660, 0.12, 0.08, 0.003)
  },
  /** "Go!" */
  go() {
    const c = audio('go')
    if (c) tone(c, c.currentTime, 'square', 990, 990, 0.35, 0.1, 0.003)
  },
  /** A point scored / a gate passed. */
  ding(k = 0.6) {
    const c = audio('ding')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 1320, 1320, 0.4, 0.12 * k + 0.04, 0.003)
    tone(c, t, 'sine', 1980, 1980, 0.25, 0.05 * k, 0.003)
  },
  /** New best: a little rising arpeggio. */
  fanfare() {
    const c = audio('fanfare')
    if (!c) return
    const t = c.currentTime
    ;[523, 659, 784, 1047].forEach((f, i) => tone(c, t + i * 0.11, 'triangle', f, f, i === 3 ? 0.6 : 0.16, 0.13, 0.005))
  },
  /** Run over without a result: two falling notes. */
  fail() {
    const c = audio('fail')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'triangle', 392, 392, 0.2, 0.1)
    tone(c, t + 0.2, 'triangle', 294, 262, 0.45, 0.1)
  },
  /** Something thrown: an airy whoosh. */
  whoosh(k = 0.6) {
    const c = audio('whoosh')
    if (c) burst(c, c.currentTime, 'bandpass', 500, 2200, 0.25, 0.05 + 0.08 * k, 1.2)
  },
  /** Into the water; size 0..1 (a pebble's plip to a cannonball). */
  splash(size = 0.5) {
    const c = audio('splash')
    if (!c) return
    const t = c.currentTime
    burst(c, t, 'lowpass', 2600 - 1200 * size, 300, 0.25 + 0.5 * size, 0.08 + 0.2 * size, 0.7)
    tone(c, t, 'sine', 900 - 300 * size, 250, 0.12, 0.06, 0.003)
  },
  /** A skipping stone touching the water. */
  plip() {
    const c = audio('plip')
    if (c) tone(c, c.currentTime, 'sine', 1400, 600, 0.07, 0.07, 0.002)
  },
  /** Tin can knocked over. */
  clank(k = 0.7) {
    const c = audio('clank')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'square', 1800, 1500, 0.15, 0.04 * k + 0.02, 0.002)
    tone(c, t, 'triangle', 2700, 2400, 0.25, 0.04 * k, 0.002)
    burst(c, t, 'highpass', 3000, 3000, 0.08, 0.05 * k, 0.7)
  },
  /** A dull hit on wood, dirt or a hay bale. */
  thunk(k = 0.6) {
    const c = audio('thunk')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 180, 80, 0.15, 0.12 * k + 0.04, 0.002)
    burst(c, t, 'lowpass', 900, 200, 0.08, 0.06 * k, 0.7)
  },
  /** Balloon / bubble pop. */
  pop() {
    const c = audio('pop')
    if (!c) return
    burst(c, c.currentTime, 'highpass', 1500, 4000, 0.05, 0.18, 0.5)
  },
  /** Picking something up. */
  pickup() {
    const c = audio('pickup')
    if (c) tone(c, c.currentTime, 'sine', 600, 1200, 0.12, 0.08, 0.003)
  },
  /** Mole: a soft scrape of dirt. */
  dig(k = 0.6) {
    const c = audio('dig')
    if (!c) return
    burst(c, c.currentTime, 'bandpass', 700, 300, 0.16, 0.05 * k + 0.02, 1.2)
  },
  /** Mole: a worm slurped up (golden worms ring higher). */
  slurp(gold = false) {
    const c = audio('slurp')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 300, gold ? 1400 : 900, 0.18, 0.09, 0.005)
    if (gold) tone(c, t + 0.12, 'triangle', 1400, 1800, 0.2, 0.06, 0.005)
  },
  /** Mole: nose meets a stone. */
  clink() {
    const c = audio('clink')
    if (!c) return
    tone(c, c.currentTime, 'triangle', 2200, 1900, 0.12, 0.06, 0.002)
  },
  /** The hawk calling, far off: a soft falling "kee-eer" (not scary). */
  screech() {
    const c = audio('screech')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 2400, 1600, 0.5, 0.035, 0.06)
    tone(c, t, 'triangle', 2420, 1620, 0.5, 0.015, 0.06)
  },
  /** Mole pops out of a molehill. */
  popUp() {
    const c = audio('popUp')
    if (!c) return
    const t = c.currentTime
    burst(c, t, 'lowpass', 1200, 300, 0.12, 0.07, 0.8)
    tone(c, t, 'sine', 400, 700, 0.1, 0.06, 0.004)
  },
}

/** Older name, kept for the trampoline. */
export const boing = (impact: number) => sfx.boing(impact)
