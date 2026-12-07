/**
 * The vehicle you're driving, as sound: an engine built from oscillators that
 * follows the pretend gearbox (drivetrain.ts), plus tyres rolling and scrubbing
 * on gravel / dirt / grass / mud, water washing past, wind, the starter, the
 * horn and landing thumps. Web Audio, no sound files; shares the M mute setting
 * and is silent in ?test mode, like src/audio/sfx.ts.
 * Plays on the mixer's engines bus (the Engines slider).
 *
 *   vehicleAudio.frame(state)   every frame while you're in a vehicle (null when you're not)
 *   vehicleAudio.thump(k)       a landing / bottoming-out, 0..1
 *   vehicleAudio.start(voice)   the starter when you get in
 */
import { audioCtx, bus, isMuted } from '../audio/mixer'
import type { EngineVoice } from './drivetrain'
import type { Surface } from './sim'


export interface VehicleSound {
  voice: EngineVoice
  rpm: number
  load: number
  /** Engine running (false when flooded). */
  running: boolean
  /** m/s along the ground. */
  speed: number
  /** Sideways sliding, m/s. */
  sideSlip: number
  /** Wheel spin beyond road speed, m/s. */
  wheelSlip: number
  wheelsOnGround: number
  surface: Surface
  waterDepth: number
  horn: boolean
  /** Water splutter: the engine coughing in deep water. */
  splutter: boolean
}

/** What the sound is doing (tests and the console read it; it works in ?test mode too). */
export const vehicleAudioState = { engine: false, rpm: 0, horn: false, thumps: 0, starts: 0, crashes: 0 }
let duckUntil = 0

let rig: ReturnType<typeof build> | null = null

/** The shared context (mixer.ts); null in ?test mode. Vehicles play on the engines bus. */
const context = (): AudioContext | null => audioCtx()

function noise(c: AudioContext, seconds: number) {
  const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return b
}

function softClip(amount: number) {
  const n = 1024, curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount)
  }
  return curve
}

function build(c: AudioContext) {
  const master = c.createGain()
  master.gain.value = 0
  master.connect(bus('engines'))
  const buf = noise(c, 2)
  const loop = () => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 2); return s }

  // ---- Engine: firing pulses (saw), a sub (square at half), a raspy upper saw, diesel clatter ----
  const engine = c.createGain()
  engine.gain.value = 0
  const shaper = c.createWaveShaper()
  shaper.curve = softClip(2.5)
  const tone = c.createBiquadFilter()
  tone.type = 'lowpass'; tone.Q.value = 2.2
  const body = c.createBiquadFilter() // chassis resonance
  body.type = 'peaking'; body.frequency.value = 140; body.Q.value = 1.2; body.gain.value = 6
  shaper.connect(tone).connect(body).connect(engine).connect(master)
  const pulse = c.createOscillator(); pulse.type = 'sawtooth'
  const sub = c.createOscillator(); sub.type = 'square'
  const rasp = c.createOscillator(); rasp.type = 'sawtooth'
  const pulseG = c.createGain(), subG = c.createGain(), raspG = c.createGain()
  pulseG.gain.value = 0.55; subG.gain.value = 0.35; raspG.gain.value = 0.12
  pulse.connect(pulseG).connect(shaper)
  sub.connect(subG).connect(shaper)
  rasp.connect(raspG).connect(shaper)
  // Uneven firing: the sub's amplitude wobbles at the cam rate.
  const lump = c.createOscillator(); lump.type = 'sine'
  const lumpG = c.createGain(); lumpG.gain.value = 0.18
  lump.connect(lumpG).connect(subG.gain)
  // Diesel clatter: bright noise chopped at the firing rate.
  const clatter = c.createGain(); clatter.gain.value = 0
  const clatBand = c.createBiquadFilter(); clatBand.type = 'bandpass'; clatBand.frequency.value = 2600; clatBand.Q.value = 1.4
  const chop = c.createGain(); chop.gain.value = 0
  const chopOsc = c.createOscillator(); chopOsc.type = 'square'
  chopOsc.connect(chop.gain)
  loop().connect(clatBand).connect(chop).connect(clatter).connect(engine)
  // Intake / exhaust roar: low noise that grows with load.
  const roar = c.createGain(); roar.gain.value = 0
  const roarF = c.createBiquadFilter(); roarF.type = 'lowpass'; roarF.frequency.value = 380
  loop().connect(roarF).connect(roar).connect(engine)
  for (const o of [pulse, sub, rasp, lump, chopOsc]) o.start()

  // ---- Tyres, water, wind ----
  const band = (type: BiquadFilterType, f: number, q: number) => {
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q
    const g = c.createGain(); g.gain.value = 0
    loop().connect(fl).connect(g).connect(master)
    return { f: fl, g }
  }
  const roll = band('lowpass', 500, 0.7)
  const crunch = band('bandpass', 1800, 0.8) // gravel popping under the tyres
  const scrub = band('bandpass', 1100, 2.5)
  const wash = band('bandpass', 650, 0.7)
  // Wind: a soft band of noise that breathes in slow gusts (Ivan 2026-12-07: the old bright
  // high-passed hiss sounded like static and drowned the engine in races).
  const wind = band('bandpass', 420, 0.8)
  const gust = c.createOscillator(); gust.frequency.value = 0.23
  const gustG = c.createGain(); gustG.gain.value = 140
  gust.connect(gustG).connect(wind.f.frequency); gust.start()
  // Gravel crunch is grainy: chop it with a fast random-ish LFO.
  const grain = c.createOscillator(); grain.type = 'square'; grain.frequency.value = 23
  const grainG = c.createGain(); grainG.gain.value = 0.4
  grain.connect(grainG).connect(crunch.g.gain); grain.start()
  const slosh = c.createOscillator(); slosh.frequency.value = 1.3
  const sloshG = c.createGain(); sloshG.gain.value = 250
  slosh.connect(sloshG).connect(wash.f.frequency); slosh.start()

  // ---- Horn: two detuned squares through a horn-ish band ----
  const horn = c.createGain(); horn.gain.value = 0
  const hornF = c.createBiquadFilter(); hornF.type = 'bandpass'; hornF.frequency.value = 900; hornF.Q.value = 0.9
  const h1 = c.createOscillator(), h2 = c.createOscillator()
  h1.type = h2.type = 'square'
  h1.connect(hornF); h2.connect(hornF)
  hornF.connect(horn).connect(master)
  h1.start(); h2.start()

  return { master, engine, tone, pulse, sub, rasp, raspG, lump, clatter, chopOsc, roar, roll, crunch, scrub, wash, wind, horn, h1, h2 }
}

const SURFACE_ROLL: Record<Surface, { roll: number; crunch: number; f: number }> = {
  gravel: { roll: 0.8, crunch: 1, f: 700 },
  dirt: { roll: 0.7, crunch: 0.25, f: 500 },
  grass: { roll: 0.45, crunch: 0.08, f: 380 },
  mud: { roll: 0.6, crunch: 0, f: 260 },
  water: { roll: 0.2, crunch: 0, f: 300 },
}

function set(p: AudioParam, v: number, t: number, tc = 0.05) {
  p.setTargetAtTime(v, t, tc)
}

export const vehicleAudio = {
  frame(s: VehicleSound | null) {
    vehicleAudioState.engine = !!s?.running
    vehicleAudioState.rpm = s ? Math.round(s.rpm) : 0
    vehicleAudioState.horn = !!s?.horn
    if (!s || isMuted()) {
      if (rig) set(rig.master.gain, 0, rig.master.context.currentTime, 0.15)
      return
    }
    const c = context()
    if (!c) return
    rig ??= build(c)
    const r = rig, t = c.currentTime, v = s.voice
    if (performance.now() > duckUntil) set(r.master.gain, 0.9, t, 0.2)

    // Engine
    const rpmFrac = Math.min(1, s.rpm / v.redline)
    const f = Math.max(8, (s.rpm / 60) * v.pulses)
    set(r.pulse.frequency, f, t, 0.03)
    set(r.sub.frequency, f / 2, t, 0.03)
    set(r.rasp.frequency, f * 2.02, t, 0.03)
    set(r.lump.frequency, f / Math.max(1, v.pulses * 2), t, 0.05)
    set(r.chopOsc.frequency, f, t, 0.03)
    set(r.raspG.gain, 0.04 + v.rasp * (0.06 + 0.2 * rpmFrac * s.load), t)
    set(r.tone.frequency, 220 + 300 * v.pulses * 0.3 + 2600 * rpmFrac * (0.35 + 0.65 * s.load) + (1 - v.diesel) * 200, t, 0.06)
    const running = s.running && s.rpm > 80
    const loud = running ? v.volume * (0.08 + 0.06 * s.load + 0.07 * rpmFrac) * (s.splutter ? 0.6 + 0.4 * Math.random() : 1) : 0
    set(r.engine.gain, loud, t, s.splutter ? 0.01 : 0.06)
    set(r.clatter.gain, running ? v.diesel * (0.05 + 0.05 * s.load) : 0, t)
    set(r.roar.gain, running ? 0.5 * s.load * (0.3 + rpmFrac) : 0, t)

    // Ground
    const sp = Math.abs(s.speed)
    const grounded = s.wheelsOnGround > 0 ? 1 : 0
    const sr = SURFACE_ROLL[s.surface] ?? SURFACE_ROLL.grass
    const k = Math.min(1, sp / 15)
    // Tyre rumble stays low and dark at speed so the engine leads (it used to open up into a hiss).
    set(r.roll.g.gain, grounded * sr.roll * 0.1 * k, t, 0.08)
    set(r.roll.f.frequency, Math.min(sr.f * 0.6 + sp * 10, 650), t, 0.1)
    set(r.crunch.g.gain, grounded * sr.crunch * 0.055 * Math.min(1, sp / 6), t, 0.08)
    // Scrubbing: sliding sideways or spinning the wheels (hard ground squeals a bit, mud squelches low).
    const slide = Math.min(1, Math.max(0, Math.abs(s.sideSlip) - 1) / 5 + Math.max(0, s.wheelSlip - 1.5) / 8)
    set(r.scrub.g.gain, grounded * slide * (s.surface === 'mud' ? 0.12 : 0.09), t, 0.04)
    set(r.scrub.f.frequency, s.surface === 'mud' ? 320 : s.surface === 'grass' ? 700 : 1300, t, 0.1)
    // Water: a wash that grows with speed and depth.
    const wet = Math.min(1, s.waterDepth / 0.4)
    set(r.wash.g.gain, wet * (0.05 + 0.25 * Math.min(1, sp / 6)), t, 0.08)
    set(r.wind.g.gain, 0.022 * Math.min(1, (sp / 25) ** 2), t, 0.3)
    set(r.wind.f.frequency, 320 + 18 * Math.min(sp, 30), t, 0.4)

    // Horn: each vehicle has its own note.
    const hz = v.pulses <= 1.5 ? (v.diesel > 0.5 ? 300 : 420) : v.diesel > 0.5 ? 260 : 330
    set(r.h1.frequency, hz, t, 0.01)
    set(r.h2.frequency, hz * 1.26, t, 0.01)
    set(r.horn.gain, s.horn ? 0.09 : 0, t, 0.015)
  },

  /** A landing or bottoming out, 0..1. */
  thump(k: number) {
    vehicleAudioState.thumps++
    if (isMuted()) return
    const c = context()
    if (!c) return
    const t = c.currentTime
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.25 + 0.45 * k, t + 0.008)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35)
    g.connect(bus('engines'))
    const o = c.createOscillator()
    o.type = 'sine'
    o.frequency.setValueAtTime(95, t)
    o.frequency.exponentialRampToValueAtTime(38, t + 0.3)
    o.connect(g); o.start(t); o.stop(t + 0.4)
    // A rattle of loose metal on top.
    const n = c.createBufferSource()
    n.buffer = noise(c, 0.3)
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 3
    const ng = c.createGain()
    ng.gain.setValueAtTime(0.06 * k, t)
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.25)
    n.connect(f).connect(ng).connect(bus('engines'))
    n.start(t)
  },

  /** A crash: a crunch of metal and the vehicle's sound ducks for a moment, like your ears ringing. k 0..1. */
  crash(k: number) {
    vehicleAudioState.crashes++
    if (isMuted()) return
    const c = context()
    if (!c) return
    const t = c.currentTime
    if (rig) {
      rig.master.gain.cancelScheduledValues(t)
      rig.master.gain.setValueAtTime(rig.master.gain.value, t)
      rig.master.gain.linearRampToValueAtTime(0.25, t + 0.04)
      rig.master.gain.setTargetAtTime(0.9, t + 0.25 + 0.4 * k, 0.25)
      duckUntil = performance.now() + (250 + 400 * k) + 600
    }
    const n = c.createBufferSource()
    n.buffer = noise(c, 0.6)
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.8
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.35 + 0.35 * k, t + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45)
    n.connect(f).connect(g).connect(bus('engines'))
    n.start(t)
    // Metal: a couple of clangy partials.
    for (const hz of [310, 520 + 200 * k]) {
      const o = c.createOscillator(); o.type = 'square'; o.frequency.value = hz
      const og = c.createGain()
      og.gain.setValueAtTime(0.0001, t)
      og.gain.exponentialRampToValueAtTime(0.05 * (0.5 + k), t + 0.005)
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.3)
      o.connect(og).connect(bus('engines')); o.start(t); o.stop(t + 0.32)
    }
  },

  /** The starter motor cranking, about 0.7 s. */
  start(voice: EngineVoice) {
    vehicleAudioState.starts++
    if (isMuted()) return
    const c = context()
    if (!c) return
    const t = c.currentTime
    const len = voice.diesel > 0.5 ? 0.9 : 0.6
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.03)
    g.gain.setValueAtTime(0.08, t + len - 0.1)
    g.gain.exponentialRampToValueAtTime(0.0001, t + len)
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400
    f.connect(g).connect(bus('engines'))
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 210
    // The starter labours against each compression stroke.
    const wob = c.createOscillator(); wob.frequency.value = voice.diesel > 0.5 ? 7 : 9
    const wobG = c.createGain(); wobG.gain.value = 60
    wob.connect(wobG).connect(o.frequency)
    o.connect(f)
    o.start(t); wob.start(t); o.stop(t + len); wob.stop(t + len)
  },
}
