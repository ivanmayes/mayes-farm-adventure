/**
 * Recorded sounds (public/audio/sfx/*.webm): footsteps and farm animal calls.
 * Fetched and decoded the first time the audio starts, then played from memory.
 * A sound that isn't decoded yet just doesn't play (callers fall back to synth).
 *
 *   playSample('cow', { gain: 0.6, rate: 0.9, dest })   true if it played
 *
 * Sources and credits: public/audio/CREDITS.md.
 */
import { audioCtx } from './mixer'

/** Each sample name and how many variants it has (name-0.webm .. or name-1.webm ..). */
const SETS = {
  'step-grass': { files: [0, 1, 2, 3, 4].map((i) => `step-grass-${i}`) },
  'step-gravel': { files: [0, 1, 2, 3, 4].map((i) => `step-gravel-${i}`) },
  'step-wood': { files: [0, 1, 2, 3, 4].map((i) => `step-wood-${i}`) },
  'step-stone': { files: [0, 1, 2, 3, 4].map((i) => `step-stone-${i}`) },
  cow: { files: ['cow-1', 'cow-2'] },
  horse: { files: ['horse-1'] },
  donkey: { files: ['donkey-1'] },
  hen: { files: ['hen-1', 'hen-2', 'hen-3'] },
  rooster: { files: ['rooster-1'] },
  goose: { files: ['goose-1'] },
  crow: { files: ['crow-1', 'crow-2'] },
  owl: { files: ['owl-1', 'owl-2'] },
} satisfies Record<string, { files: string[] }>
export type SampleName = keyof typeof SETS

const buffers = new Map<SampleName, AudioBuffer[]>()
let loading = false
/** Last variant played per set, so the same step doesn't repeat twice running. */
const lastPick = new Map<string, number>()
/** Samples played, by name (tests read this). */
export const sampleLog: string[] = []

const base = () => (import.meta.env?.BASE_URL ?? '/') + 'audio/sfx/'

/** Starts fetching every sample (once). Called when the audio wakes up. */
export function loadSamples() {
  const c = audioCtx()
  if (!c || loading) return
  loading = true
  for (const [name, set] of Object.entries(SETS) as [SampleName, { files: string[] }][]) {
    void Promise.all(
      set.files.map(async (f) => {
        try {
          const res = await fetch(base() + f + '.webm')
          if (!res.ok) return null
          return await c.decodeAudioData(await res.arrayBuffer())
        } catch {
          return null
        }
      }),
    ).then((list) => {
      const ok = list.filter((b): b is AudioBuffer => !!b)
      if (ok.length) buffers.set(name, ok)
    })
  }
}

export const samplesReady = (name: SampleName) => buffers.has(name)

/**
 * Plays one variant of a sample into `dest`. `rate` shifts pitch and speed together
 * (a bull is a cow at 0.8); `jitter` adds a random ± to the rate so repeats differ.
 */
export function playSample(name: SampleName, o: { gain?: number; rate?: number; jitter?: number; dest: AudioNode; delay?: number }): boolean {
  sampleLog.push(name)
  if (sampleLog.length > 50) sampleLog.shift()
  const list = buffers.get(name)
  const c = audioCtx()
  if (!list || !c) {
    loadSamples()
    return false
  }
  let i = Math.floor(Math.random() * list.length)
  if (list.length > 1 && i === lastPick.get(name)) i = (i + 1) % list.length
  lastPick.set(name, i)
  const src = c.createBufferSource()
  src.buffer = list[i]
  src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * (o.jitter ?? 0.04))
  const g = c.createGain()
  g.gain.value = o.gain ?? 1
  src.connect(g).connect(o.dest)
  src.start(c.currentTime + (o.delay ?? 0))
  return true
}
