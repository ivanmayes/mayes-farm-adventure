import { useEffect, useMemo, useRef } from 'react'
import { audioCtx, bus } from './mixer'
import { useFrame } from '@react-three/fiber'
import type { Heightmap } from '../terrain/heightmap'
import * as THREE from 'three'
import { getWater } from '../world/water'
import { creekFeatures } from '../world/creekFeatures'
import { lightingAt, useTime } from '../world/time'
import { W, onThunder } from '../world/sky'
import { TEST_MODE } from '../debug/testHooks'
import { coverGrid } from '../scene/WoodsFloor'

/**
 * Sound, made entirely in the browser (Web Audio, no sound files):
 *   creek   filtered noise that swells as you get near running water
 *   birds   short synthesized songs by day, more of them in the woods
 *   insects a cricket chorus on summer and fall nights
 *   wind    a low, slowly gusting rush (louder in a storm)
 *   rain    a soft hiss and patter that follows the weather (world/sky.ts); thunder after lightning
 * Built while the farm loads; plays from the first click or key press (browsers require a gesture).
 * It plays on the mixer's ambience bus (mixer.ts), which applies the Outdoors slider and M mute.
 */

function noiseBuffer(ctx: AudioContext, seconds: number, pink: boolean) {
  const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate)
  const d = buf.getChannelData(0)
  let b0 = 0, b1 = 0, b2 = 0
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1
    if (!pink) { d[i] = w; continue }
    b0 = 0.99765 * b0 + w * 0.099046
    b1 = 0.963 * b1 + w * 0.2965164
    b2 = 0.57 * b2 + w * 1.0526913
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2
  }
  return buf
}

class Soundscape {
  ctx = audioCtx()!
  master = this.ctx.createGain()
  creek = this.ctx.createGain()
  wind = this.ctx.createGain()
  insects = this.ctx.createGain()
  birds = this.ctx.createGain()
  /** White water at a riffle or ford: a brighter splashing rush, panned towards it. */
  riffle = this.ctx.createGain()
  rifflePan = this.ctx.createStereoPanner()
  rain = this.ctx.createGain()
  /** The synthesized creek, riffle and wind, until the recordings below have loaded. */
  private synth = { creek: this.ctx.createGain(), riffle: this.ctx.createGain(), wind: this.ctx.createGain() }
  private noise: AudioBuffer
  private nextBird = 0
  birdRate = 0

  constructor() {
    const { ctx } = this
    this.master.connect(bus('ambience'))
    for (const g of [this.creek, this.wind, this.insects, this.birds, this.rain]) { g.gain.value = 0; g.connect(this.master) }
    this.noise = noiseBuffer(ctx, 4, true)
    // Rain: a bright hiss over a soft pink-noise wash, with a slow swell.
    const drops = ctx.createBufferSource()
    drops.buffer = noiseBuffer(ctx, 5, false)
    drops.loop = true
    const dHi = ctx.createBiquadFilter()
    dHi.type = 'bandpass'; dHi.frequency.value = 5200; dHi.Q.value = 0.6
    const dHiGain = ctx.createGain(); dHiGain.gain.value = 0.35
    const wash = ctx.createBufferSource()
    wash.buffer = this.noise
    wash.loop = true
    const wLp = ctx.createBiquadFilter()
    wLp.type = 'lowpass'; wLp.frequency.value = 1400
    const swell = ctx.createOscillator(); swell.frequency.value = 0.11
    const swellDepth = ctx.createGain(); swellDepth.gain.value = 350
    swell.connect(swellDepth).connect(wLp.frequency)
    drops.connect(dHi).connect(dHiGain).connect(this.rain)
    wash.connect(wLp).connect(this.rain)
    drops.start(); wash.start(); swell.start()
    this.birds.gain.value = 0.5
    this.riffle.gain.value = 0
    this.riffle.connect(this.rifflePan).connect(this.master)
    // Riffle: hissing high band plus a mid band that chops quickly, like water tumbling over stones.
    const rush = ctx.createBufferSource()
    rush.buffer = noiseBuffer(ctx, 5, false)
    rush.loop = true
    const rHi = ctx.createBiquadFilter()
    rHi.type = 'highpass'; rHi.frequency.value = 2200
    const rHiGain = ctx.createGain(); rHiGain.gain.value = 0.15
    const rMid = ctx.createBiquadFilter()
    rMid.type = 'bandpass'; rMid.frequency.value = 900; rMid.Q.value = 1.4
    const chop = ctx.createOscillator(); chop.frequency.value = 3.3
    const chopDepth = ctx.createGain(); chopDepth.gain.value = 380
    chop.connect(chopDepth).connect(rMid.frequency)
    const chop2 = ctx.createOscillator(); chop2.frequency.value = 5.1
    const chop2Depth = ctx.createGain(); chop2Depth.gain.value = 220
    chop2.connect(chop2Depth).connect(rMid.frequency)
    this.synth.riffle.connect(this.riffle)
    rush.connect(rHi).connect(rHiGain).connect(this.synth.riffle)
    rush.connect(rMid).connect(this.synth.riffle)
    rush.start(); chop.start(); chop2.start()
    // Creek: two bands of noise, the higher one wobbling like water over gravel.
    const water = ctx.createBufferSource()
    water.buffer = noiseBuffer(ctx, 4, false)
    water.loop = true
    const hi = ctx.createBiquadFilter()
    hi.type = 'bandpass'; hi.frequency.value = 1600; hi.Q.value = 0.8
    const lo = ctx.createBiquadFilter()
    lo.type = 'lowpass'; lo.frequency.value = 420
    const babble = ctx.createOscillator()
    babble.frequency.value = 0.7
    const babbleDepth = ctx.createGain()
    babbleDepth.gain.value = 500
    babble.connect(babbleDepth).connect(hi.frequency)
    const loGain = ctx.createGain(); loGain.gain.value = 0.6
    this.synth.creek.connect(this.creek)
    water.connect(hi).connect(this.synth.creek)
    water.connect(lo).connect(loGain).connect(this.synth.creek)
    water.start(); babble.start()
    // Wind: pink noise, low-passed, with a slow gust swell.
    const air = ctx.createBufferSource()
    air.buffer = noiseBuffer(ctx, 6, true)
    air.loop = true
    const airLp = ctx.createBiquadFilter()
    airLp.type = 'lowpass'; airLp.frequency.value = 500
    const gust = ctx.createOscillator(); gust.frequency.value = 0.07
    const gustDepth = ctx.createGain(); gustDepth.gain.value = 250
    gust.connect(gustDepth).connect(airLp.frequency)
    this.synth.wind.connect(this.wind)
    air.connect(airLp).connect(this.synth.wind)
    air.start(); gust.start()
    // Crickets: a 4.6 kHz tone, gated on and off by a fast trill, inside slower pulses.
    const chirp = ctx.createOscillator(); chirp.frequency.value = 4600
    const gate = (rate: number) => {
      const g = ctx.createGain(); g.gain.value = 0.5
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = rate
      const depth = ctx.createGain(); depth.gain.value = 0.5
      o.connect(depth).connect(g.gain)
      o.start()
      return g
    }
    const trill = gate(28), pulse = gate(1.3)
    const cricketLevel = ctx.createGain(); cricketLevel.gain.value = 0.08
    chirp.connect(trill).connect(pulse).connect(cricketLevel).connect(this.insects)
    chirp.start()
  }

  /** One short song: a few whistled notes, each a quick pitch slide. */
  private song(t0: number) {
    const { ctx } = this
    const pan = ctx.createStereoPanner()
    pan.pan.value = Math.random() * 1.6 - 0.8
    const level = ctx.createGain()
    level.gain.value = 0.05 + Math.random() * 0.08
    pan.connect(level).connect(this.birds)
    const kind = Math.random()
    const notes = kind < 0.4 ? 3 + Math.floor(Math.random() * 4) : 2
    const base = 2200 + Math.random() * 1800
    let t = t0
    for (let i = 0; i < notes; i++) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      const dur = kind < 0.4 ? 0.07 + Math.random() * 0.05 : 0.35
      // Kind A: quick chips. Kind B: a two-note "cheer" whistle sliding down.
      const f0 = kind < 0.4 ? base * (0.9 + Math.random() * 0.3) : base * 1.25
      const f1 = kind < 0.4 ? f0 * (1.1 + Math.random() * 0.3) : base * 0.75
      o.frequency.setValueAtTime(f0, t)
      o.frequency.exponentialRampToValueAtTime(f1, t + dur)
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(1, t + 0.015)
      g.gain.exponentialRampToValueAtTime(0.001, t + dur)
      o.connect(g).connect(pan)
      o.start(t)
      o.stop(t + dur + 0.02)
      t += dur + (kind < 0.4 ? 0.04 + Math.random() * 0.06 : 0.12)
    }
  }

  /**
   * Swaps the synthesized creek, riffle and wind for looped field recordings (Ivan 2026-12-07:
   * the synth water and wind weren't pleasant). Each is trimmed to sit where the synth did;
   * if a file fails to load, its synth stays.
   */
  async useRecordings() {
    const { ctx } = this
    const base = (import.meta.env?.BASE_URL ?? '/') + 'audio/sfx/'
    const parts: [keyof Soundscape['synth'], string, number][] = [['creek', 'amb-creek', 0.55], ['riffle', 'amb-riffle', 0.5], ['wind', 'amb-wind', 1.2]]
    await Promise.all(parts.map(async ([name, file, trim]) => {
      try {
        const res = await fetch(base + file + '.webm')
        if (!res.ok) return
        const buf = await ctx.decodeAudioData(await res.arrayBuffer())
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.loop = true
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, ctx.currentTime)
        g.gain.linearRampToValueAtTime(trim, ctx.currentTime + 2)
        // Start somewhere in the loop so it doesn't always begin the same way.
        src.connect(g).connect(this[name])
        src.start(0, Math.random() * buf.duration)
        this.synth[name].gain.setTargetAtTime(0, ctx.currentTime, 0.6)
      } catch { /* keep the synth */ }
    }))
  }

  tick() {
    const now = this.ctx.currentTime
    if (this.birdRate <= 0) return
    if (now >= this.nextBird) {
      this.song(now + 0.05)
      this.nextBird = now + (1 + Math.random() * 4) / this.birdRate
    }
  }

  /** A thunder roll: a crack (if close) then a long low rumble. */
  thunder(delay: number, loud: number) {
    const { ctx } = this
    const t = ctx.currentTime + delay
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    src.loop = true
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(loud > 0.7 ? 1800 : 500, t)
    lp.frequency.exponentialRampToValueAtTime(90, t + 1.5)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.9 * loud, t + 0.08 + (1 - loud) * 0.4)
    g.gain.setTargetAtTime(0.5 * loud, t + 0.5, 0.4)
    g.gain.setTargetAtTime(0, t + 1.6, 1.1)
    src.connect(lp).connect(g).connect(this.master)
    src.start(t, Math.random() * 3)
    src.stop(t + 7)
  }

  set(g: GainNode, v: number) {
    g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.6)
  }
}

export function Ambience({ hm }: { hm: Heightmap }) {
  const sound = useRef<Soundscape | null>(null)
  const cover = useMemo(() => coverGrid(hm), [hm])

  useEffect(() => {
    if (TEST_MODE) return
    // Build the audio graph and noise buffers while the farm loads. The context starts
    // suspended (browsers need a gesture), so the first click or key press only resumes it.
    const build = () => {
      if (sound.current) return
      if (!audioCtx()) return
      try { sound.current = new Soundscape() } catch { return }
      void sound.current.useRecordings()
    }
    const idle = typeof requestIdleCallback === 'function'
      ? requestIdleCallback(build, { timeout: 3000 })
      : window.setTimeout(build, 500)
    const start = () => {
      build()
      if (sound.current?.ctx.state === 'suspended') void sound.current.ctx.resume()
    }
    const offThunder = onThunder((delay, loud) => sound.current?.thunder(delay, loud))
    window.addEventListener('pointerdown', start)
    window.addEventListener('keydown', start)
    return () => {
      offThunder()
      if (typeof cancelIdleCallback === 'function') cancelIdleCallback(idle)
      else window.clearTimeout(idle)
      window.removeEventListener('pointerdown', start)
      window.removeEventListener('keydown', start)
      // The context is shared (mixer.ts): just unplug the soundscape.
      sound.current?.master.disconnect()
      sound.current = null
    }
  }, [])

  const acc = useRef(0)
  const riffles = useMemo(() => creekFeatures(hm).riffles, [hm])
  const fwd = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera }, dt) => {
    const s = sound.current
    if (!s) return
    s.tick()
    acc.current += dt
    if (acc.current < 0.25) return
    acc.current = 0
    const { x, z } = camera.position
    // Nearest running water.
    let best = Infinity
    for (const c of getWater().creeks) {
      for (let i = 0; i < c.points.length; i += 2) {
        const d = Math.hypot(c.points[i][0] - x, c.points[i][1] - z) - c.halfWidths[i]
        if (d < best) best = d
      }
    }
    // Nearest white water, and which side of you it is on.
    let rBest = Infinity, rx = 0, rz = 0
    for (const r of riffles) {
      const d = Math.hypot(r.x - x, r.z - z) - r.width / 2
      if (d < rBest) { rBest = d; rx = r.x; rz = r.z }
    }
    const { hour, season } = useTime.getState()
    const L = lightingAt(hour)
    const day = 1 - L.night
    const woods = cover(x, z) >= 2 ? 1 : 0.4
    s.set(s.creek, 0.22 * Math.max(0, 1 - Math.max(0, best) / 70) ** 2)
    s.set(s.riffle, 0.12 * Math.max(0, 1 - Math.max(0, rBest) / 30) ** 2)
    if (rBest < 60) {
      // Camera right vector in xz, from its forward direction.
      camera.getWorldDirection(fwd)
      const ax = rx - x, az = rz - z, len = Math.hypot(ax, az) || 1
      const pan = ((-fwd.z) * ax + fwd.x * az) / (len * (Math.hypot(fwd.x, fwd.z) || 1))
      s.rifflePan.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, pan * 0.8)), s.ctx.currentTime, 0.3)
    }
    s.set(s.wind, 0.05 + 0.04 * (season === 'winter' ? 1 : 0) + 0.12 * W.wind)
    s.set(s.insects, season === 'winter' ? 0 : L.night * (season === 'summer' ? 1 : season === 'spring' ? 0.8 : 0.5) * (1 - W.rain))
    s.set(s.rain, 0.3 * W.rain * (woods > 0.5 ? 1.15 : 1))
    s.birdRate = day * woods * (season === 'winter' ? 0.35 : 1) * (1 - W.rain * 0.9)
  })

  return null
}
