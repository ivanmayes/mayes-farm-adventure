/**
 * One-shot sound effects, mostly synthesized with Web Audio; animal calls use
 * recorded samples (samples.ts) once they've loaded. Everything goes through the
 * mixer (mixer.ts): game sounds on the effects bus, calls on the animals bus, and
 * big moments (fanfare, cheer, finish) duck the music. Silent in ?test mode.
 *
 *   import { sfx } from '../audio/sfx'
 *   sfx.ding()            sfx.splash(0.8)       sfx.boing(impact)
 *
 * Each takes an optional strength 0..1 where it makes sense. Add a sound by
 * writing a function here: a few oscillators or a burst of filtered noise.
 */
import { audioCtx, bus, duck, isMuted, type BusName } from './mixer'
import { playSample, type SampleName } from './samples'
import { stepSample, type StepSurface } from './steps'

let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null
/** Sounds played, by name (tests read this; also handy in the console). */
export const sfxLog: string[] = []

/** Calls that go on the animals bus (their own slider); everything else is a game sound. */
const ANIMAL = new Set(['snort', 'bugle', 'chatter', 'caw', 'honk', 'scream', 'croak', 'peep', 'hiss', 'yip', 'hoot', 'bark', 'huff', 'cluck', 'squawk', 'bawk', 'crow', 'moo', 'whinny', 'bray'])

/** Where the next sound goes: set by spatial() for the one sound it plays, else the speakers. */
let place: { pan: number; muffle: number } | null = null
let out: AudioNode | null = null
let target: BusName = 'effects'

function audio(name: string): AudioContext | null {
  sfxLog.push(name)
  if (sfxLog.length > 50) sfxLog.shift()
  if (isMuted()) return null
  ctx = audioCtx()
  if (!ctx) return null
  target = ANIMAL.has(name) ? 'animals' : 'effects'
  out = null
  if (place) {
    // Left/right from where it is, and duller the farther away (high notes fade first in the woods).
    const pan = ctx.createStereoPanner()
    pan.pan.value = place.pan
    const dull = ctx.createBiquadFilter()
    dull.type = 'lowpass'
    dull.frequency.value = 18000 * Math.pow(0.09, place.muffle)
    pan.connect(dull).connect(masterOut(ctx))
    out = pan
  }
  return ctx
}

/** Plays a recorded sample through the current place (pan / muffle) and bus; false if not loaded yet. */
function sample(c: AudioContext, name: SampleName, gain: number, rate = 1, jitter = 0.04) {
  return playSample(name, { gain, rate, jitter, dest: out ?? masterOut(c) })
}

/**
 * Plays one sound from a place in the world: `pan` -1 (left) .. 1 (right),
 * `muffle` 0 (close) .. 1 (far off, low-passed).
 *   spatial(0.6, 0.4, () => sfx.snort(0.5))
 */
export function spatial(pan: number, muffle: number, play: () => void) {
  place = { pan: Math.max(-1, Math.min(1, pan)), muffle: Math.max(0, Math.min(1, muffle)) }
  try {
    play()
  } finally {
    place = null
    out = null
  }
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
  // A zero peak (a call from out of earshot) would make the ramp throw.
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  g.connect(out ?? masterOut(c))
  return g
}

/** The bus this sound goes to (effects, or animals for calls); the mixer applies the sliders. */
function masterOut(_c: AudioContext) {
  return bus(target)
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
  ding(k = 0.6, pitch = 1) {
    const c = audio('ding')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 1320 * pitch, 1320 * pitch, 0.4, 0.12 * k + 0.04, 0.003)
    tone(c, t, 'sine', 1980 * pitch, 1980 * pitch, 0.25, 0.05 * k, 0.003)
  },
  /** New best: a little rising arpeggio. */
  fanfare() {
    const c = audio('fanfare')
    if (!c) return
    duck('stinger')
    const t = c.currentTime
    ;[523, 659, 784, 1047].forEach((f, i) => tone(c, t + i * 0.11, 'triangle', f, f, i === 3 ? 0.6 : 0.16, 0.13, 0.005))
  },
  /**
   * Race gate: a bell that climbs as you get round (`k` 0..1). Ahead of your best adds a bright
   * rising note, behind a low one; none without a best.
   */
  gate(k = 0, vs: 'ahead' | 'behind' | null = null) {
    const c = audio('gate')
    if (!c) return
    const t = c.currentTime, f = 880 * Math.pow(2, k * 0.75)
    tone(c, t, 'sine', f, f, 0.45, 0.11, 0.003)
    tone(c, t, 'sine', f * 2.01, f * 2.01, 0.25, 0.035, 0.003)
    if (vs === 'ahead') tone(c, t + 0.1, 'triangle', f * 1.5, f * 1.5, 0.3, 0.07, 0.004)
    if (vs === 'behind') tone(c, t + 0.1, 'triangle', f * 0.5, f * 0.47, 0.32, 0.07, 0.004)
  },
  /** A heavy landing off a jump: a low thump and a scuff of dirt. */
  land(k = 0.6) {
    const c = audio('land')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 120, 38, 0.3, 0.12 + 0.2 * k, 0.004)
    burst(c, t, 'lowpass', 1400, 300, 0.35, 0.05 + 0.1 * k, 0.7)
  },
  /** Across the finish line: a crowd-ish cheer and, after it, a jingle for the medal. */
  finishLine(medal: 'gold' | 'silver' | 'bronze' | null) {
    const c = audio('finish')
    if (!c) return
    duck('stinger')
    const t = c.currentTime
    burst(c, t, 'bandpass', 1800, 1200, 1.4, 0.09, 0.8)
    burst(c, t + 0.15, 'bandpass', 2600, 1700, 1.1, 0.06, 1.2)
    const notes = medal === 'gold' ? [523, 659, 784, 1047, 1319] : medal === 'silver' ? [523, 659, 784, 988] : medal === 'bronze' ? [392, 523, 659] : [392, 440]
    notes.forEach((f, i) => tone(c, t + 0.75 + i * 0.12, medal === 'gold' ? 'square' : 'triangle', f, f, i === notes.length - 1 ? 0.8 : 0.18, medal === 'gold' ? 0.06 : 0.1, 0.005))
    if (medal === 'gold') [1047, 1319, 1568].forEach((f) => tone(c, t + 0.75 + notes.length * 0.12, 'sine', f, f, 1.1, 0.05, 0.01))
  },
  /** Run over without a result: two falling notes. */
  fail() {
    const c = audio('fail')
    if (!c) return
    duck('blip')
    const t = c.currentTime
    tone(c, t, 'triangle', 392, 392, 0.2, 0.1)
    tone(c, t + 0.2, 'triangle', 294, 262, 0.45, 0.1)
  },
  /** Something thrown: an airy whoosh. */
  whoosh(k = 0.6) {
    const c = audio('whoosh')
    if (c) burst(c, c.currentTime, 'bandpass', 500, 2200, 0.25, 0.05 + 0.08 * k, 1.2)
  },
  /**
   * A footstep. Grass is a soft brush, gravel a short crunch, dirt a dull pat, water a
   * slosh. k 0..1 is how hard the foot comes down (speed; crouching is quieter). The
   * pitch wanders a little so a run doesn't sound like a metronome.
   */
  step(surface: StepSurface, k = 0.5) {
    const c = audio('step')
    if (!c) return
    // Recorded footsteps first (steps.ts); the synth below while they load, and for water and mud.
    if (stepSample(surface, k, out ?? masterOut(c))) return
    const t = c.currentTime, v = 0.85 + Math.random() * 0.3
    if (surface === 'gravel') {
      burst(c, t, 'bandpass', 2400 * v, 1200 * v, 0.09, 0.025 + 0.05 * k, 1.1)
      burst(c, t + 0.015, 'highpass', 3200 * v, 2000 * v, 0.06, 0.012 + 0.025 * k, 0.8)
    } else if (surface === 'water') {
      burst(c, t, 'lowpass', 1600 * v, 400, 0.16, 0.03 + 0.05 * k, 0.8)
    } else if (surface === 'mud' || surface === 'dirt') {
      burst(c, t, 'lowpass', 700 * v, 200, 0.08, 0.03 + 0.05 * k, 0.9)
    } else {
      burst(c, t, 'bandpass', 1100 * v, 500 * v, 0.08, 0.018 + 0.04 * k, 0.7)
    }
    tone(c, t, 'sine', 95 * v, 55, 0.06, 0.012 + 0.03 * k, 0.003)
  },
  /** A bubble rising: a quick upward blip. */
  bubble() {
    const c = audio('bubble')
    if (!c) return
    const f = 500 + Math.random() * 500
    tone(c, c.currentTime, 'sine', f, f * 2.2, 0.06, 0.02, 0.002)
  },
  /** A water drop landing. */
  drip() {
    const c = audio('drip')
    if (!c) return
    const f = 1300 + Math.random() * 700
    tone(c, c.currentTime, 'sine', f, f * 0.55, 0.07, 0.015, 0.002)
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
  plip(n = 0) {
    // n-th skip of a throw: each one a step up a pentatonic scale, so a long run climbs.
    const c = audio('plip')
    const step = [0, 2, 4, 7, 9][n % 5] + 12 * Math.min(2, Math.floor(n / 5))
    const f = 700 * 2 ** (step / 12)
    if (c) tone(c, c.currentTime, 'sine', f * 2, f, 0.07, 0.07, 0.002)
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
  /** Flying through leaves: a soft rustle. */
  rustle() {
    const c = audio('rustle')
    if (c) burst(c, c.currentTime, 'bandpass', 3200, 1400, 0.35, 0.07, 0.6)
  },
  /** The swing's rope creaking on the limb at the end of a swing; k 0..1 with how high it goes. */
  creak(k = 0.5) {
    const c = audio('creak')
    if (!c) return
    const t = c.currentTime
    burst(c, t, 'bandpass', 380 + 260 * k, 240 + 120 * k, 0.22 + 0.1 * k, 0.025 + 0.05 * k, 9)
    tone(c, t, 'sawtooth', 120 + 50 * k, 95 + 30 * k, 0.18, 0.012 + 0.02 * k, 0.03)
  },
  /** Picking something up. */
  pickup() {
    const c = audio('pickup')
    if (c) tone(c, c.currentTime, 'sine', 600, 1200, 0.12, 0.08, 0.003)
  },
  /** Fishing reel: one ratchet click (played a few times a second while reeling). */
  reel(k = 0.5) {
    const c = audio('reel')
    if (c) burst(c, c.currentTime, 'bandpass', 3200, 2600, 0.03, 0.03 + 0.04 * k, 4)
  },
  /** Fishing line snapping: a sharp twang that drops away. */
  snap() {
    const c = audio('snap')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sawtooth', 1800, 220, 0.25, 0.08, 0.002)
    burst(c, t, 'highpass', 4000, 1500, 0.06, 0.1, 0.7)
  },
  /** A fish running: the reel's drag screaming out, about a second of fast clicks. */
  drag() {
    const c = audio('drag')
    if (!c) return
    const t = c.currentTime
    for (let i = 0; i < 26; i++) burst(c, t + i * 0.038, 'bandpass', 4200 - i * 40, 3400, 0.025, 0.07 * (1 - i / 34), 5)
  },
  /** A fish in your hands: a happy little rising tune (the fanfare is for a new best). */
  caught(p = 1) {
    // p: frequency ratio, a step up the pitch ladder for each catch in a row.
    const c = audio('caught')
    if (!c) return
    duck('blip')
    const t = c.currentTime
    ;[392, 523, 659].forEach((f, i) => tone(c, t + i * 0.09, 'triangle', f * p, f * p, i === 2 ? 0.4 : 0.12, 0.12, 0.005))
  },
  /** A fish nibbling the bobber: a tiny water tick. */
  nibble() {
    const c = audio('nibble')
    if (c) tone(c, c.currentTime, 'sine', 1100, 800, 0.05, 0.04, 0.002)
  },
  /** Mole: a soft scrape of dirt. */
  dig(k = 0.6) {
    const c = audio('dig')
    if (!c) return
    burst(c, c.currentTime, 'bandpass', 700, 300, 0.16, 0.05 * k + 0.02, 1.2)
  },
  /** Mole: a worm slurped up (golden worms ring higher); pitch climbs with a streak. */
  slurp(gold = false, pitch = 1) {
    const c = audio('slurp')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 300 * pitch, (gold ? 1400 : 900) * pitch, 0.18, 0.09, 0.005)
    // A little chime on top that climbs with the streak.
    tone(c, t + 0.08, 'triangle', 1046 * pitch, 1046 * pitch, 0.22, 0.05, 0.004)
    if (gold) tone(c, t + 0.12, 'triangle', 1400 * pitch, 1800 * pitch, 0.2, 0.06, 0.005)
  },
  /** Mole: nose meets a stone. */
  clink() {
    const c = audio('clink')
    if (!c) return
    tone(c, c.currentTime, 'triangle', 2200, 1900, 0.12, 0.06, 0.002)
  },
  /** The hawk calling, far off: a soft falling "kee-eer" (not scary). */
  screech(k = 1) {
    const c = audio('screech')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 2400, 1600, 0.5, 0.035 * k, 0.06)
    tone(c, t, 'triangle', 2420, 1620, 0.5, 0.015 * k, 0.06)
  },
  /** Bale Dash: a bell for a bale in the row; pitch climbs one note per bale (pitchLadder). */
  chime(pitch = 1, perfect = false) {
    const c = audio('chime')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 660 * pitch, 660 * pitch, 0.55, 0.1, 0.003)
    tone(c, t, 'triangle', 1320 * pitch, 1320 * pitch, 0.3, 0.035, 0.003)
    if (perfect) tone(c, t + 0.09, 'sine', 990 * pitch, 990 * pitch, 0.5, 0.07, 0.003)
  },
  /** Climbing: a hand slaps a hold (a soft chalky tap); `pitch` climbs with a clean-move streak. */
  hold(pitch = 1) {
    const c = audio('hold')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'triangle', 260, 140, 0.06, 0.06, 0.002)
    tone(c, t + 0.01, 'sine', 660 * pitch, 660 * pitch, 0.18, 0.035, 0.004)
  },
  /** Garden Guard: a cartoon squeak from a bonked mole; pitch climbs with the streak. */
  squeak(pitch = 1) {
    const c = audio('squeak')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'triangle', 900 * pitch, 1500 * pitch, 0.09, 0.07, 0.003)
    tone(c, t + 0.08, 'sine', 1500 * pitch, 700 * pitch, 0.14, 0.05, 0.003)
  },
  /** Garden Guard: a carrot yanked down into the dirt. */
  tug() {
    const c = audio('tug')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 520, 140, 0.32, 0.08, 0.01)
    burst(c, t + 0.18, 'lowpass', 900, 200, 0.2, 0.06, 0.8)
  },
  /** Garden Guard: the ground grumbling as the mole rush starts. */
  rumble() {
    const c = audio('rumble')
    if (!c) return
    const t = c.currentTime
    burst(c, t, 'lowpass', 260, 90, 1.1, 0.16, 1)
    tone(c, t, 'sine', 70, 45, 1.0, 0.1, 0.08)
  },
  /** Garden Guard: the barn cat's offended "mrrow" (cute, not scary). */
  mrrow() {
    const c = audio('mrrow')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'triangle', 620, 880, 0.12, 0.06, 0.01)
    tone(c, t + 0.11, 'triangle', 880, 520, 0.3, 0.06, 0.01)
  },
  /** Garden Guard: three rising notes as saved carrots are counted. */
  tally(n = 0) {
    const c = audio('tally')
    if (!c) return
    tone(c, c.currentTime, 'sine', 660 * Math.pow(1.122, n), 660 * Math.pow(1.122, n), 0.16, 0.07, 0.003)
  },
  /** Mole pops out of a molehill. */
  popUp() {
    const c = audio('popUp')
    if (!c) return
    const t = c.currentTime
    burst(c, t, 'lowpass', 1200, 300, 0.12, 0.07, 0.8)
    tone(c, t, 'sine', 400, 700, 0.1, 0.06, 0.004)
  },

  // ---- Wildlife calls (src/wildlife/calls.ts); k is loudness 0..1 after distance ----
  /** Deer: a sharp blown snort. */
  snort(k = 1) {
    const c = audio('snort')
    if (c) burst(c, c.currentTime, 'bandpass', 900, 500, 0.28, 0.12 * k, 1.5)
  },
  /** Elk bugle: a rising whistle that breaks and falls, then a grunt. */
  bugle(k = 1) {
    const c = audio('bugle')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 600, 1700, 0.9, 0.06 * k, 0.15)
    tone(c, t + 0.9, 'sine', 1700, 900, 0.7, 0.05 * k, 0.02)
    tone(c, t + 1.7, 'sawtooth', 120, 90, 0.3, 0.03 * k)
  },
  /** Squirrel: a rapid chatter. */
  chatter(k = 1) {
    const c = audio('chatter')
    if (!c) return
    const t = c.currentTime
    for (let i = 0; i < 9; i++) tone(c, t + i * 0.07, 'square', 2400, 1900, 0.04, 0.025 * k, 0.003)
  },
  /** Crow: two hoarse caws. */
  caw(k = 1) {
    const c = audio('caw')
    if (!c) return
    if (sample(c, 'crow', 0.5 * k)) return
    const t = c.currentTime
    for (let i = 0; i < 2; i++) {
      tone(c, t + i * 0.35, 'sawtooth', 620, 480, 0.22, 0.05 * k, 0.02)
      burst(c, t + i * 0.35, 'bandpass', 1400, 1000, 0.22, 0.04 * k, 2)
    }
  },
  /** Canada goose: a nasal two-note honk ("ah-honk"). */
  honk(k = 1) {
    const c = audio('honk')
    if (!c) return
    if (sample(c, 'goose', 0.5 * k, 1, 0.08)) return
    const t = c.currentTime
    tone(c, t, 'sawtooth', 330, 360, 0.09, 0.035 * k, 0.01)
    tone(c, t + 0.11, 'sawtooth', 440, 400, 0.18, 0.045 * k, 0.015)
    burst(c, t + 0.11, 'bandpass', 1100, 900, 0.18, 0.02 * k, 4)
  },
  /** Red-tailed hawk: a falling, hoarse scream. */
  scream(k = 1) {
    const c = audio('scream')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sawtooth', 2600, 1500, 1.1, 0.035 * k, 0.08)
    burst(c, t, 'bandpass', 3000, 1800, 1.1, 0.03 * k, 3)
  },
  /** Heron flushing: a deep croak. */
  croak(k = 1) {
    const c = audio('croak')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sawtooth', 220, 160, 0.35, 0.07 * k, 0.02)
    burst(c, t, 'lowpass', 700, 300, 0.35, 0.05 * k)
  },
  /** Frogs at night: a bullfrog "jug-o-rum" or a peeper's peep. */
  peep(k = 1) {
    const c = audio('peep')
    if (!c) return
    const t = c.currentTime
    if (Math.random() < 0.4) {
      for (let i = 0; i < 3; i++) tone(c, t + i * 0.28, 'sine', 140, 110, 0.22, 0.08 * k, 0.03)
    } else tone(c, t, 'sine', 2600, 3200, 0.12, 0.03 * k, 0.01)
  },
  /** Opossum: a hiss. */
  hiss(k = 1) {
    const c = audio('hiss')
    if (c) burst(c, c.currentTime, 'highpass', 3000, 2500, 0.6, 0.05 * k, 0.7)
  },
  /** Coyotes: a run of yips sliding into a short howl. */
  yip(k = 1) {
    const c = audio('yip')
    if (!c) return
    const t = c.currentTime
    for (let i = 0; i < 5; i++) tone(c, t + i * 0.16, 'triangle', 900 + Math.random() * 300, 1300, 0.09, 0.04 * k, 0.01)
    tone(c, t + 0.9, 'sine', 700, 1100, 1.0, 0.035 * k, 0.2)
  },
  /** Barred owl: "who cooks for you". */
  hoot(k = 1) {
    const c = audio('hoot')
    if (!c) return
    if (sample(c, 'owl', 0.6 * k)) return
    const t = c.currentTime
    ;[0, 0.35, 0.7, 1.4, 1.75, 2.1].forEach((d, i) => tone(c, t + d, 'sine', i === 5 ? 380 : 340, i === 5 ? 260 : 320, i === 5 ? 0.6 : 0.25, 0.07 * k, 0.04))
  },
  /** Fox: a short sharp bark. */
  bark(k = 1) {
    const c = audio('bark')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sawtooth', 700, 400, 0.12, 0.06 * k, 0.005)
    burst(c, t, 'bandpass', 1200, 700, 0.12, 0.05 * k, 1.5)
  },
  /** Bear: a deep huff. */
  huff(k = 1) {
    const c = audio('huff')
    if (c) burst(c, c.currentTime, 'lowpass', 500, 150, 0.4, 0.15 * k, 0.7)
  },

  // ---- Playable animals (src/animals/sounds.ts) ----
  /** Mouse caught or bolting: a tiny squeak. */
  mouseSqueak() {
    const c = audio('mouseSqueak')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 3200, 4200, 0.06, 0.03, 0.004)
    tone(c, t + 0.08, 'sine', 3600, 4600, 0.05, 0.025, 0.004)
  },
  /** Fox pounce, bear leap: a soft push of air. */
  pounce(k = 0.6) {
    const c = audio('pounce')
    if (c) burst(c, c.currentTime, 'bandpass', 700, 300, 0.22, 0.06 * k, 1.2)
  },
  /** Eagle wing beat: a low feathery whump. */
  flap(k = 0.7) {
    const c = audio('flap')
    if (!c) return
    const t = c.currentTime
    burst(c, t, 'lowpass', 900, 200, 0.18, 0.09 * k, 0.9)
    burst(c, t + 0.02, 'bandpass', 2200, 900, 0.12, 0.03 * k, 1)
  },
  /** Horse: a whinny, a wobbling call that falls away. */
  whinny(k = 1) {
    const c = audio('whinny')
    if (!c) return
    const t = c.currentTime
    for (let i = 0; i < 6; i++) tone(c, t + i * 0.09, 'sawtooth', 900 - i * 60, 760 - i * 70, 0.1, 0.035 * k, 0.01)
    burst(c, t + 0.55, 'lowpass', 600, 200, 0.3, 0.05 * k)
  },
  /** Bull: a deep bellow. */
  bellow(k = 1) {
    const c = audio('bellow')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sawtooth', 95, 70, 0.8, 0.08 * k, 0.08)
    tone(c, t, 'square', 190, 140, 0.8, 0.025 * k, 0.08)
  },
  /** Hooves on turf: one dull clop. */
  clop(k = 0.5) {
    const c = audio('clop')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 180, 90, 0.07, 0.07 * k, 0.003)
    burst(c, t, 'lowpass', 900, 300, 0.05, 0.04 * k)
  },
  /** Bear sniffing: three quick snuffs. */
  sniff(k = 1) {
    const c = audio('sniff')
    if (!c) return
    const t = c.currentTime
    for (let i = 0; i < 3; i++) burst(c, t + i * 0.13, 'bandpass', 2600, 1800, 0.08, 0.05 * k, 2)
  },
  /** Bees round a hive: a buzzing hum. */
  buzz(k = 1) {
    const c = audio('buzz')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sawtooth', 220, 235, 0.9, 0.02 * k, 0.1)
    tone(c, t, 'sawtooth', 227, 215, 0.9, 0.02 * k, 0.1)
  },
  /**
   * Score boards: a bright chime run with a shimmer. 0 = a new personal best, 1 = a podium place,
   * 2 = a family record (longer, higher, with a low "ta-da" under it). `pitch` lifts it (a pitch ladder).
   */
  cheer(level: 0 | 1 | 2 = 0, pitch = 1) {
    const c = audio('cheer')
    if (!c) return
    duck('stinger')
    const t = c.currentTime
    const notes = level === 2 ? [784, 988, 1175, 1568, 1976] : level === 1 ? [659, 880, 1109, 1319] : [784, 1047, 1319]
    notes.forEach((f, i) => {
      const last = i === notes.length - 1
      tone(c, t + i * 0.08, 'sine', f * pitch, f * pitch, last ? 0.9 : 0.22, last ? 0.12 : 0.09, 0.004)
      tone(c, t + i * 0.08, 'triangle', f * 2 * pitch, f * 2 * pitch, 0.15, 0.025, 0.003)
    })
    burst(c, t + notes.length * 0.08, 'highpass', 6000, 9000, 0.5 + 0.2 * level, 0.03 + 0.015 * level, 0.8)
    if (level === 2) {
      tone(c, t, 'triangle', 262, 262, 0.25, 0.08, 0.01)
      tone(c, t + 0.3, 'triangle', 392, 392, 0.9, 0.09, 0.01)
    }
  },
  /** Snake swallowing an egg: a soft wet gulp that drops away. */
  gulp(k = 1, p = 1) {
    // p: frequency ratio, a step up the pitch ladder for each egg in a row (fx.ts pitchLadder).
    const c = audio('gulp')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'sine', 320 * p, 110 * p, 0.22, 0.14 * k, 0.01)
    tone(c, t + 0.12, 'sine', 180 * p, 70 * p, 0.25, 0.1 * k, 0.02)
    burst(c, t, 'lowpass', 900, 250, 0.18, 0.04 * k, 2)
    tone(c, t + 0.16, 'triangle', 880 * p, 880 * p, 0.12, 0.05 * k, 0.004)
  },
  /** Spotted! A short rising two-note sting. */
  sting(k = 1) {
    const c = audio('sting')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'square', 660, 660, 0.08, 0.06 * k, 0.003)
    tone(c, t + 0.08, 'square', 990, 990, 0.16, 0.07 * k, 0.003)
  },
  /** A hen muttering: two or three short clucks. */
  cluck(k = 1) {
    const c = audio('cluck')
    if (!c) return
    if (sample(c, 'hen', 0.45 * k, 1, 0.1)) return
    const t = c.currentTime
    const n = 2 + Math.floor(Math.random() * 2)
    for (let i = 0; i < n; i++) {
      const f = 520 + Math.random() * 160
      tone(c, t + i * 0.13, 'square', f * 1.3, f, 0.06, 0.03 * k, 0.003)
      burst(c, t + i * 0.13, 'bandpass', 1400, 900, 0.05, 0.03 * k, 3)
    }
  },
  /** A hen that's seen you: an alarmed, rising "buh-GAWK!". */
  squawk(k = 1) {
    const c = audio('squawk')
    if (!c) return
    const t = c.currentTime
    tone(c, t, 'square', 600, 650, 0.08, 0.04 * k, 0.003)
    tone(c, t + 0.12, 'sawtooth', 700, 1250, 0.18, 0.05 * k, 0.01)
    tone(c, t + 0.3, 'sawtooth', 1250, 650, 0.25, 0.045 * k, 0.01)
    burst(c, t + 0.12, 'bandpass', 2200, 1400, 0.35, 0.05 * k, 2)
  },
  /** A hen that's just laid: "bawk bawk bawk ba-GAWK". */
  bawk(k = 1) {
    const c = audio('bawk')
    if (!c) return
    const t = c.currentTime
    ;[0, 0.16, 0.32].forEach((d) => tone(c, t + d, 'square', 560, 520, 0.08, 0.035 * k, 0.004))
    tone(c, t + 0.5, 'square', 520, 560, 0.08, 0.035 * k, 0.004)
    tone(c, t + 0.62, 'sawtooth', 640, 1150, 0.3, 0.045 * k, 0.01)
  },
  /** The rooster: cock-a-doodle-doo. */
  crow(k = 1) {
    const c = audio('crow')
    if (!c) return
    if (sample(c, 'rooster', 0.55 * k)) return
    const t = c.currentTime
    const notes: [number, number, number, number][] = [[0, 520, 600, 0.14], [0.17, 640, 700, 0.12], [0.32, 700, 760, 0.14], [0.5, 820, 640, 0.75]]
    for (const [d, f0, f1, len] of notes) {
      tone(c, t + d, 'sawtooth', f0, f1, len, 0.04 * k, 0.02)
      burst(c, t + d, 'bandpass', f0 * 2.2, f1 * 2, len, 0.025 * k, 4)
    }
  },

  // ---- Farm animals (src/audio/farmCalls.ts): recorded, so they only play once loaded ----
  /** A cow's moo; a bull is the same voice lower and slower. */
  moo(k = 1, bull = false) {
    const c = audio('moo')
    if (c) sample(c, 'cow', 0.55 * k, bull ? 0.78 : 1, 0.06)
  },
  /** A horse's whinny. */
  whinny(k = 1) {
    const c = audio('whinny')
    if (c) sample(c, 'horse', 0.45 * k, 1, 0.05)
  },
  /** The donkey's hee-haw. */
  bray(k = 1) {
    const c = audio('bray')
    if (c) sample(c, 'donkey', 0.45 * k)
  },
}

/** Older name, kept for the trampoline. */
export const boing = (impact: number) => sfx.boing(impact)

/**
 * Sounds that keep going (the mole's digging, the hum underground): call
 * loop(name, level) every frame with a level 0..1; 0 fades it out. Built once,
 * then only the volume (and tone) moves, so it costs nothing to hold.
 */
type LoopName = 'dig' | 'hum' | 'wind'
const loops = new Map<LoopName, { gain: GainNode; filter: BiquadFilterNode }>()
export function loop(name: LoopName, level: number) {
  let l = loops.get(name)
  if (!l) {
    if (level <= 0) return
    const c = audio(`loop:${name}`)
    if (!c) return
    const src = c.createBufferSource()
    src.buffer = noiseBuffer(c)
    src.loop = true
    const filter = c.createBiquadFilter()
    filter.type = name === 'dig' || name === 'wind' ? 'bandpass' : 'lowpass'
    filter.frequency.value = name === 'dig' ? 500 : name === 'wind' ? 400 : 140
    filter.Q.value = name === 'dig' ? 0.9 : name === 'wind' ? 0.6 : 0.7
    const gain = c.createGain()
    gain.gain.value = 0
    src.connect(filter).connect(gain).connect(bus('effects'))
    src.start()
    if (name === 'hum') {
      // A low steady note under the rumble, like being inside the earth.
      const o = c.createOscillator()
      o.frequency.value = 55
      const og = c.createGain()
      og.gain.value = 0.35
      o.connect(og).connect(gain)
      o.start()
    }
    l = { gain, filter }
    loops.set(name, l)
  }
  const c = l.gain.context
  const k = isMuted() ? 0 : Math.max(0, Math.min(1, level))
  const peak = name === 'dig' ? 0.07 : name === 'wind' ? 0.045 : 0.09
  if (Math.abs(l.gain.gain.value - k * peak) > 0.001) l.gain.gain.setTargetAtTime(k * peak, c.currentTime, name === 'wind' ? 0.35 : 0.08)
  if (name === 'dig') l.filter.frequency.setTargetAtTime(320 + k * 520, c.currentTime, 0.1)
  // Wind past your ears: a soft, dark rush that opens up a little as you go faster (not a hiss).
  if (name === 'wind') l.filter.frequency.setTargetAtTime(260 + k * 520, c.currentTime, 0.35)
}
