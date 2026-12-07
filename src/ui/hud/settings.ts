import { create } from 'zustand'

/**
 * Player settings from the pause menu, kept between visits (not in ?test runs,
 * which always use the defaults). Read them in per-frame code with settings().
 */
export interface Settings {
  /** HUD size multiplier for the compass, minimap, goal, prompts and toasts. */
  hudScale: number
  /** Minimap turns with the camera, or stays north-up with the arrow turning. */
  minimapNorthUp: boolean
  compass: boolean
  /** Dashed line from you to the thing you're following, on the minimap and map. */
  routeLine: boolean
  /** Mouse and right-stick look speed multiplier. */
  lookSpeed: number
  invertY: boolean
  /** 0..1 */
  volume: number
  ambience: number
  effects: number
  /** Real minutes for one whole game day (night goes by faster); 0 stops the clock. */
  dayMinutes: number
  /** 'auto' lets the weather change by itself; otherwise it stays as chosen. */
  weather: WeatherMode
  /** Seasons move on by themselves every few game days, or stay put (Y still changes them). */
  seasonsChange: boolean
  /** Music (src/audio/music.ts), 0..1. */
  music: number
  /** Vehicles and the drone. */
  engines: number
  /** Farm animals and wildlife calls. */
  animals: number
}

export type WeatherMode = 'auto' | 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow'

export const DEFAULTS: Settings = {
  hudScale: 1,
  minimapNorthUp: false,
  compass: true,
  routeLine: true,
  lookSpeed: 1,
  invertY: false,
  volume: 0.8,
  ambience: 1,
  effects: 1,
  dayMinutes: 24,
  weather: 'auto',
  seasonsChange: false,
  music: 0.7,
  engines: 0.8,
  animals: 1,
}

const TEST = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test')
const KEY = 'farm-adventure.settings.v1'

const load = (): Partial<Settings> => {
  if (TEST || typeof localStorage === 'undefined') return {}
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} }
}

export const useSettings = create<Settings & { set: (p: Partial<Settings>) => void; reset: () => void }>((set) => ({
  ...DEFAULTS,
  ...load(),
  set: (p) => set(p),
  reset: () => set(DEFAULTS),
}))

if (!TEST && typeof localStorage !== 'undefined') {
  useSettings.subscribe((s) => {
    const out: Settings = {
      hudScale: s.hudScale, minimapNorthUp: s.minimapNorthUp, compass: s.compass, routeLine: s.routeLine,
      lookSpeed: s.lookSpeed, invertY: s.invertY, volume: s.volume, ambience: s.ambience, effects: s.effects,
      dayMinutes: s.dayMinutes, weather: s.weather, seasonsChange: s.seasonsChange,
      music: s.music, engines: s.engines, animals: s.animals,
    }
    try { localStorage.setItem(KEY, JSON.stringify(out)) } catch { /* private mode */ }
  })
}

/** Non-reactive read for per-frame code. */
export const settings = () => useSettings.getState()
