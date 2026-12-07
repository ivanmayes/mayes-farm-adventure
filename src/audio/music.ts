/**
 * Music: a piece for each part of the farm and one for each mini game, all by
 * Kevin MacLeod (incompetech.com, CC BY 4.0; public/audio/CREDITS.md).
 *
 * Out exploring, a piece for the area you're in plays once, then a quiet rest
 * (40-100 s of just the outdoors) before the next, so it never nags. Walk into
 * a new area and, once you've stayed a while, the music crossfades. Start a game
 * and its own tune starts on the countdown and loops until the results card.
 * Menus pull it down (mixer.ts setMenu) and big moments duck it (mixer.ts duck).
 *
 * Files are public/audio/music/<file>.webm (Opus, loudness-matched to -18 LUFS).
 * musicDirector(state) decides; the player streams through <audio> elements into
 * the mixer's music bus. In ?test mode nothing plays but musicState still shows
 * what would (tests read it).
 */
import { audioCtx, bus, updateDucks } from './mixer'

export interface Track {
  file: string
  title: string
  /** Loudness trim for this piece (night tracks sit lower). */
  gain?: number
}

const T = (file: string, title: string, gain = 1): Track => ({ file, title, gain })
export const TRACKS = {
  carefree: T('carefree', 'Carefree'),
  figleaf: T('figleaf', 'Fig Leaf Rag'),
  porch: T('porch', 'Porch Swing Days'),
  wholesome: T('wholesome', 'Wholesome'),
  wallpaper: T('wallpaper', 'Wallpaper', 0.85),
  gymnopedie: T('gymnopedie', 'Gymnopedie No. 1', 0.8),
  latenight: T('latenight', 'Late Night Radio', 0.7),
  lobby: T('lobby', 'Lobby Time'),
  merrygo: T('merrygo', 'Merry Go'),
  meatball: T('meatball', 'Meatball Parade'),
  investigations: T('investigations', 'Investigations'),
  fluffing: T('fluffing', 'Fluffing a Duck'),
  easylemon: T('easylemon', 'Easy Lemon'),
  runamok: T('runamok', 'Run Amok'),
  monkeys: T('monkeys', 'Monkeys Spinning Monkeys'),
  pixelpolka: T('pixelpolka', 'Pixel Peeker Polka'),
  spazz: T('spazz', 'Spazzmatica Polka'),
  hyperfun: T('hyperfun', 'Hyperfun'),
  forecast: T('forecast', 'Local Forecast'),
  inspired: T('inspired', 'Inspired'),
  sneaky: T('sneaky', 'Sneaky Snitch'),
} as const
export type TrackId = keyof typeof TRACKS

export type Area = 'home' | 'fields' | 'woods' | 'water' | 'night'
/** Pieces for each area; one is picked at random (not the one just played). */
export const AREA_MUSIC: Record<Area, TrackId[]> = {
  home: ['carefree', 'figleaf'],
  fields: ['porch', 'wholesome'],
  woods: ['wallpaper', 'gymnopedie'],
  water: ['wholesome', 'wallpaper'],
  night: ['gymnopedie', 'latenight'],
}

/** A game's tune, by its place (src/world/places.ts) or failing that its id. First match wins. */
export const GAME_MUSIC: [RegExp, TrackId][] = [
  [/^trampoline$/, 'merrygo'],
  [/^swing$/, 'wholesome'],
  [/^targets$/, 'meatball'],
  [/^(mole|fox-den|bear-den)$/, 'investigations'],
  [/^whack$/, 'fluffing'],
  [/^rocks$/, 'easylemon'],
  [/^race-dash$/, 'monkeys'],
  [/^race-creek$/, 'pixelpolka'],
  [/^race-rally$/, 'spazz'],
  [/^race-tour$/, 'runamok'],
  [/^drone$/, 'hyperfun'],
  [/^haying$/, 'pixelpolka'],
  [/^fishing/, 'forecast'],
  [/^(climbing|eagle-nest)$/, 'inspired'],
  [/^snake-den$/, 'sneaky'],
  [/^(horse-herd|bull-ring)$/, 'spazz'],
  // By activity id, for games without a place.
  [/race|dash|rally/, 'runamok'],
  [/drone|balloon/, 'hyperfun'],
  [/fish/, 'forecast'],
  [/.*/, 'monkeys'],
]

export function gameTrack(place: string | undefined, id: string): TrackId {
  for (const [re, t] of GAME_MUSIC) if (place && re.test(place)) return t
  for (const [re, t] of GAME_MUSIC) if (re.test(id)) return t
  return 'monkeys'
}

/** What the world looks like to the music, sampled a few times a second. */
export interface MusicInput {
  /** Seconds (any steady clock). */
  now: number
  area: Area
  /** The running game: its place and id, and its phase. */
  game: { place?: string; id: string; phase: 'countdown' | 'running' | 'done' } | null
  title: boolean
  records: boolean
}

/** Rest between area pieces, seconds. */
export const REST = [40, 100] as const
/** Stay this long in a new area before its music takes over. */
export const AREA_SETTLE = 10
/** Rest after a game ends, before area music comes back. */
export const AFTER_GAME_REST = 15

/** What the director is doing (tests and the console read it). */
export const musicState = {
  /** The piece playing (or that would play in ?test mode), null in a rest. */
  track: null as TrackId | null,
  /** Why: 'title' | 'records' | 'game' | an area. */
  reason: '' as string,
  loop: false,
  area: 'home' as Area,
  /** Clock time the current rest ends. */
  restUntil: 0,
  changes: 0,
}

let areaSince = 0
let lastArea: Area | null = null
let lastAreaTrack: TrackId | null = null
/** When the current area piece will end (estimated; the player corrects it on 'ended'). */
let endsAt = Infinity
let inGame = false

/** Decides what should play; returns the change to make, or null to carry on. */
export function musicDirector(i: MusicInput): { track: TrackId | null; loop: boolean; fade: number } | null {
  if (i.area !== lastArea) { lastArea = i.area; areaSince = i.now }
  musicState.area = i.area
  // Fixed pieces: title screen, records room, a game.
  let fixed: { track: TrackId; reason: string } | null = null
  if (i.title) fixed = { track: 'figleaf', reason: 'title' }
  else if (i.records) fixed = { track: 'lobby', reason: 'records' }
  else if (i.game && i.game.phase !== 'done') fixed = { track: gameTrack(i.game.place, i.game.id), reason: 'game' }
  if (fixed) {
    inGame = fixed.reason === 'game'
    if (musicState.track === fixed.track && musicState.reason === fixed.reason) return null
    return set(fixed.track, fixed.reason, true, musicState.reason === 'game' ? 1.2 : 2)
  }
  // Leaving a game, the records room or the title: fade out and rest a little.
  if (musicState.reason === 'game' || musicState.reason === 'records' || musicState.reason === 'title') {
    const wasGame = musicState.reason === 'game'
    inGame = false
    musicState.restUntil = i.now + (wasGame ? AFTER_GAME_REST : 4)
    return set(null, 'rest', false, wasGame ? 2.5 : 2)
  }
  // Exploring.
  if (musicState.track) {
    const pool = AREA_MUSIC[i.area]
    // Moved somewhere this piece doesn't suit, and stayed: crossfade to that area's music.
    if (!pool.includes(musicState.track) && i.now - areaSince > AREA_SETTLE) return startArea(i, 4)
    // The piece finished: rest.
    if (i.now >= endsAt) {
      musicState.restUntil = i.now + REST[0] + Math.random() * (REST[1] - REST[0])
      return set(null, 'rest', false, 3)
    }
    return null
  }
  if (i.now >= musicState.restUntil) return startArea(i, 3)
  return null
}

function startArea(i: MusicInput, fade: number) {
  const pool = AREA_MUSIC[i.area].filter((t) => t !== lastAreaTrack)
  const t = pool[Math.floor(Math.random() * pool.length)] ?? AREA_MUSIC[i.area][0]
  lastAreaTrack = t
  endsAt = i.now + 150 // corrected by the player once it knows the length
  return set(t, i.area, false, fade)
}

function set(track: TrackId | null, reason: string, loop: boolean, fade: number) {
  musicState.track = track
  musicState.reason = reason
  musicState.loop = loop
  musicState.changes++
  if (!track) endsAt = Infinity
  return { track, loop, fade }
}

/** The player tells the director when an area piece will really end (clock seconds). */
export function setEndsAt(t: number) { endsAt = t }

// ---- Player: <audio> elements streamed into the music bus, crossfaded ----

interface Deck { el: HTMLAudioElement; gain: GainNode; track: TrackId }
let deck: Deck | null = null
const base = () => (import.meta.env?.BASE_URL ?? '/') + 'audio/music/'

/** Makes the change the director asked for. `clock` is the director's clock, for setEndsAt. */
export function playMusic(change: { track: TrackId | null; loop: boolean; fade: number }, clock: () => number) {
  const c = audioCtx()
  if (!c) return
  const t = c.currentTime
  const old = deck
  if (old) {
    old.gain.gain.cancelScheduledValues(t)
    old.gain.gain.setValueAtTime(old.gain.gain.value, t)
    old.gain.gain.linearRampToValueAtTime(0, t + change.fade)
    setTimeout(() => { old.el.pause(); old.el.removeAttribute('src'); old.el.load(); old.gain.disconnect() }, change.fade * 1000 + 200)
    deck = null
  }
  if (!change.track) return
  const tr = TRACKS[change.track]
  const el = new Audio()
  el.preload = 'auto'
  el.loop = change.loop
  el.src = base() + tr.file + '.webm'
  const src = c.createMediaElementSource(el)
  const gain = c.createGain()
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(tr.gain ?? 1, t + Math.max(0.3, change.fade))
  src.connect(gain).connect(bus('music'))
  const d: Deck = { el, gain, track: change.track }
  deck = d
  if (!change.loop) {
    el.addEventListener('loadedmetadata', () => {
      if (deck === d && isFinite(el.duration)) setEndsAt(clock() + el.duration - el.currentTime)
    })
    el.addEventListener('ended', () => { if (deck === d) setEndsAt(clock()) })
  }
  void el.play().catch(() => {
    // Not allowed yet (no gesture): try again on the next click or key.
    const retry = () => { if (deck === d) void el.play().catch(() => {}) }
    window.addEventListener('pointerdown', retry, { once: true })
    window.addEventListener('keydown', retry, { once: true })
  })
  updateDucks()
}

/** True while a game's tune is on. */
export const musicInGame = () => inGame
