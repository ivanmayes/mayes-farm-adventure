import * as THREE from 'three'
import { create } from 'zustand'
import { SEASONS, lightingAt, useTime, type Lighting, type Season } from './time'
import { settings, useSettings, type WeatherMode } from '../ui/hud/settings'
import { TEST_MODE } from '../debug/testHooks'
import { activeRun } from '../games/activities'
import { weatherWind } from './wind'

/**
 * The running clock and the weather. No React: Atmosphere.tsx calls tickSky() once a frame,
 * first thing, and everything that wants the light you actually see reads sky().
 *
 *   Clock    one game day takes settings().dayMinutes real minutes (0 stops it); nights go by
 *            3x faster so most of the play is in daylight. Pauses during a mini game.
 *   Weather  clear, cloudy, rain, storm (lightning, thunder, strong wind), fog, snow (winter).
 *            In 'auto' it changes every few minutes with odds for the season; U cycles it.
 *            The ground gets wet in rain and dries after; snow settles in winter and melts.
 *   Games    during a run the weather holds, rain eases, fog thins, no lightning, and night
 *            brightens to a strong moonlight so the targets stay easy to see.
 *
 * ?test runs keep the clock still and the sky clear unless the URL asks:
 *   #clock=on  #weather=rain  #wet=1  #snowcover=1
 */

export type WeatherKind = Exclude<WeatherMode, 'auto'>
export const WEATHER_KINDS: WeatherKind[] = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow']
export const WEATHER_LABEL: Record<WeatherKind, string> = { clear: 'clear', cloudy: 'cloudy', rain: 'rain', storm: 'storm', fog: 'fog', snow: 'snow' }

interface Look {
  /** Sky covered by cloud shapes, 0..1. */
  cloud: number
  /** How grey and flat the sky and light are, 0..1. */
  overcast: number
  rain: number
  snow: number
  /** 0 clear air .. 1 thick fog. */
  fog: number
  /** Added wind strength. */
  wind: number
  lightning: boolean
}
const LOOKS: Record<WeatherKind, Look> = {
  clear: { cloud: 0.3, overcast: 0, rain: 0, snow: 0, fog: 0, wind: 0, lightning: false },
  cloudy: { cloud: 0.75, overcast: 0.55, rain: 0, snow: 0, fog: 0.12, wind: 0.2, lightning: false },
  rain: { cloud: 0.95, overcast: 0.9, rain: 0.55, snow: 0, fog: 0.42, wind: 0.3, lightning: false },
  storm: { cloud: 1, overcast: 1, rain: 1, snow: 0, fog: 0.6, wind: 0.85, lightning: true },
  fog: { cloud: 0.6, overcast: 0.75, rain: 0, snow: 0, fog: 1, wind: 0, lightning: false },
  snow: { cloud: 0.9, overcast: 0.85, rain: 0, snow: 0.8, fog: 0.5, wind: 0.15, lightning: false },
}
/** Odds of each weather when it changes by itself, per season. Mostly fine days. */
const ODDS: Record<Season, Partial<Record<WeatherKind, number>>> = {
  spring: { clear: 4, cloudy: 2, rain: 2.4, storm: 1.2, fog: 0.8 },
  summer: { clear: 6, cloudy: 1.5, rain: 1, storm: 1.3, fog: 0.3 },
  fall: { clear: 5, cloudy: 2, rain: 1.2, storm: 0.4, fog: 1.3 },
  winter: { clear: 3.5, cloudy: 2.5, rain: 0.8, fog: 1.2, snow: 2.4 },
}

const hash = typeof location === 'undefined' ? '' : location.hash
const hashWeather = (hash.match(/weather=(clear|cloudy|rain|storm|fog|snow)/)?.[1] ?? null) as WeatherKind | null
const hashNum = (k: string) => { const m = hash.match(new RegExp(`${k}=([\\d.]+)`)); return m ? Number(m[1]) : null }
const CLOCK_RUNS = !TEST_MODE || /clock=on/.test(hash)

const initialKind = (): WeatherKind => {
  if (hashWeather) return hashWeather
  if (TEST_MODE) return 'clear'
  const m = settings().weather
  return m === 'auto' ? 'clear' : m
}

export const useWeather = create<{ kind: WeatherKind; /** Game days gone by (midnights passed). */ day: number }>(() => ({ kind: initialKind(), day: 0 }))

/** Shared with the ground shader (Terrain.tsx) and anything else that gets wet or snowy. */
export const WEATHER_UNIFORMS = {
  /** 0..1 how wet the ground is (lags the rain, dries after). */
  uWet: { value: 0 },
  /** 0..1 snow lying on flat ground. */
  uSnowCover: { value: 0 },
  /** What a puddle reflects: roughly the sky at the horizon. */
  uPuddleSky: { value: new THREE.Color('#9fb0c0') },
  /** Seconds, for rain rings on puddles. */
  uRainTime: { value: 0 },
  /** 0..1 how hard it is raining now. */
  uRain: { value: 0 },
}

/** The weather as it is right now (eased between kinds). Read-only outside this file. */
export const W = {
  cloud: 0.3, overcast: 0, rain: 0, snow: 0, fog: 0, wind: 0,
  wet: 0, snowCover: 0,
  /** 0..1 lightning flash brightness. */
  flash: 0,
  /** 0..1 how much the mini-game night lift is on. */
  lift: 0,
  /** Seconds until the weather changes by itself. */
  timer: 240,
}
{
  const k = initialKind(), look = LOOKS[k]
  Object.assign(W, { cloud: look.cloud, overcast: look.overcast, rain: look.rain, snow: look.snow, fog: look.fog, wind: look.wind })
  W.wet = hashNum('wet') ?? (look.rain > 0 ? 1 : 0)
  W.snowCover = hashNum('snowcover') ?? (look.snow > 0 ? 0.8 : 0)
  W.timer = 180 + Math.random() * 240
}

/** The sky's light after weather and the game lift: same shape as Lighting, plus fog distances. */
export interface SkyLight extends Lighting {
  fogNear: number
  fogFar: number
  /** 0..1 stars showing. */
  stars: number
}
const S: SkyLight = {
  ...lightingAt(useTime.getState().hour),
  dir: new THREE.Vector3(), skyDir: new THREE.Vector3(), sunColor: new THREE.Color(), skyColor: new THREE.Color(),
  groundColor: new THREE.Color(), fog: new THREE.Color(), fogNear: 700, fogFar: 4200, stars: 0,
}
/** The light you see this frame (time of day + weather + mini-game lift). */
export const sky = (): SkyLight => S

const thunderListeners = new Set<(delay: number, loud: number) => void>()
/** Ambience listens here to play thunder after a flash (delay in seconds). */
export function onThunder(fn: (delay: number, loud: number) => void) { thunderListeners.add(fn); return () => { thunderListeners.delete(fn) } }

/** Pick the weather (U key, the pause menu, or the auto timer). */
export function setWeather(kind: WeatherKind) {
  useWeather.setState({ kind })
  W.timer = durationFor(kind)
}
/** U: step to the next weather and hold it there. */
export function cycleWeather() {
  const season = useTime.getState().season
  const list = WEATHER_KINDS.filter((k) => k !== 'snow' || season === 'winter')
  const i = list.indexOf(useWeather.getState().kind)
  const next = list[(i + 1) % list.length]
  useSettings.getState().set({ weather: next })
  setWeather(next)
}

const durationFor = (k: WeatherKind) => (k === 'clear' ? 300 + Math.random() * 300 : 140 + Math.random() * 160)

function pickWeather(season: Season, now: WeatherKind): WeatherKind {
  const odds = ODDS[season]
  // Storms come after rain or cloud, not out of a clear sky.
  const entries = (Object.entries(odds) as [WeatherKind, number][]).map(([k, o]) => [k, k === 'storm' && now === 'clear' ? 0 : k === now ? o * 0.3 : o] as const)
  const total = entries.reduce((s, [, o]) => s + o, 0)
  let r = Math.random() * total
  for (const [k, o] of entries) if ((r -= o) < 0) return k
  return 'clear'
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const ease = (v: number, target: number, rate: number, dt: number) => v + (target - v) * Math.min(1, rate * dt)
const OVERCAST_SKY = new THREE.Color('#b3bcc4')
const OVERCAST_FOG = new THREE.Color('#a9b2b9')
const OVERCAST_SUN = new THREE.Color('#dfe4ea')
const FLASH = new THREE.Color('#e8eeff')
/** The mini games' night: a big bright moon. */
const MOON = { sun: new THREE.Color('#c9d6f2'), sky: new THREE.Color('#8ea4cc'), ground: new THREE.Color('#3b4049'), fog: new THREE.Color('#3e4d68') }
const tmp = new THREE.Color()

let clockAcc = 0
let lastSeason: Season | null = null
let flicker = 0

/** Advance the clock and the weather, and work out this frame's light. Call once a frame. */
export function tickSky(dt: number) {
  dt = Math.min(dt, 0.1)
  const time = useTime.getState()
  const playing = activeRun() !== null
  const base = lightingAt(time.hour)

  // ---- Clock ----
  const minutes = settings().dayMinutes
  if (CLOCK_RUNS && minutes > 0 && !playing) {
    clockAcc += (24 / (minutes * 60)) * (base.night > 0.6 ? 3 : 1) * dt
    // The store (and the HUD clock) moves a game minute at a time.
    if (clockAcc >= 1 / 60) {
      const next = time.hour + clockAcc
      clockAcc = 0
      time.setHour(next)
      if (next >= 24) {
        const day = useWeather.getState().day + 1
        useWeather.setState({ day })
        if (settings().seasonsChange && day % 2 === 0) time.setSeason(SEASONS[(SEASONS.indexOf(time.season) + 1) % SEASONS.length])
      }
    }
  }

  // ---- Which weather ----
  const season = useTime.getState().season
  // ?test runs stay clear unless the URL or a key/menu picks a weather (never random).
  const chosen = settings().weather
  const mode = chosen !== 'auto' ? chosen : hashWeather ?? (TEST_MODE ? 'clear' : 'auto')
  let kind = useWeather.getState().kind
  if (mode !== 'auto') {
    if (kind !== mode) setWeather((kind = mode))
  } else if (!playing) {
    W.timer -= dt
    const wrongSeason = kind === 'snow' && season !== 'winter'
    if (W.timer <= 0 || wrongSeason || (lastSeason !== null && lastSeason !== season && kind === 'snow')) setWeather((kind = pickWeather(season, kind)))
  }
  lastSeason = season

  // ---- Ease towards it ----
  const look = LOOKS[kind]
  const tRain = playing ? Math.min(look.rain, 0.4) : look.rain
  const tFog = playing ? Math.min(look.fog, 0.25) : look.fog
  W.cloud = ease(W.cloud, look.cloud, 1 / 30, dt)
  W.overcast = ease(W.overcast, look.overcast, 1 / 30, dt)
  W.rain = ease(W.rain, tRain, 1 / 15, dt)
  W.snow = ease(W.snow, look.snow, 1 / 15, dt)
  W.fog = ease(W.fog, tFog, 1 / 25, dt)
  W.wind = ease(W.wind, look.wind, 1 / 20, dt)
  weatherWind.boost = W.wind

  // Wet ground: soaks in over ~40 s of rain, dries in a few minutes (faster in sun).
  if (W.rain > 0.05) W.wet = Math.min(1, W.wet + (dt * W.rain) / 40)
  else W.wet = Math.max(0, W.wet - dt / (base.night < 0.5 ? 150 + 250 * W.overcast : 600))
  // Snow settles while it snows; melts slowly on a winter day, fast in any other season.
  if (W.snow > 0.05) W.snowCover = Math.min(1, W.snowCover + (dt * W.snow) / 80)
  else W.snowCover = Math.max(0, W.snowCover - dt * (season !== 'winter' ? 1 / 20 : W.overcast < 0.3 && base.night < 0.5 ? 1 / 400 : 1 / 2000))

  // Lightning: in a storm, a flash every several seconds, thunder after it.
  if (look.lightning && !playing && W.rain > 0.7 && W.flash < 0.05 && Math.random() < dt / 9) {
    W.flash = 1
    flicker = Math.random() < 0.6 ? 0.12 : 0
    const dist = Math.random()
    for (const fn of thunderListeners) fn(0.4 + dist * 4, 1 - dist * 0.6)
  }
  W.flash = Math.max(0, W.flash - dt * 4)
  if (flicker > 0 && (flicker -= dt) <= 0) W.flash = 0.8

  // Mini games at night: lift to bright moonlight.
  W.lift = ease(W.lift, playing ? 1 : 0, 1.5, dt)

  // ---- This frame's light ----
  const night = base.night
  const oc = W.overcast
  const daylight = 0.12 + 0.88 * (1 - night)
  S.dir.copy(base.dir)
  S.skyDir.copy(base.skyDir)
  S.elevation = base.elevation
  S.mist = Math.max(base.mist, W.fog * 0.6)
  S.fireflies = base.fireflies * (1 - W.rain)
  S.night = night
  S.sunColor.copy(base.sunColor).lerp(OVERCAST_SUN, oc * 0.6)
  S.sunIntensity = base.sunIntensity * (1 - 0.82 * smooth(0.25, 1, oc))
  S.hemiIntensity = base.hemiIntensity * (1 + 0.3 * oc * (1 - night)) * (1 - 0.15 * W.rain)
  S.skyColor.copy(base.skyColor).lerp(tmp.copy(OVERCAST_SKY).multiplyScalar(daylight), oc * 0.8)
  S.groundColor.copy(base.groundColor)
  S.fog.copy(base.fog).lerp(tmp.copy(OVERCAST_FOG).multiplyScalar(daylight * (1 - 0.25 * W.rain)), Math.max(oc * 0.75, W.fog))
  const nearClear = 700 - 400 * night, farClear = 4200 - 2400 * night
  S.fogNear = THREE.MathUtils.lerp(nearClear, 4, W.fog)
  S.fogFar = THREE.MathUtils.lerp(farClear, 150, Math.pow(W.fog, 0.8))
  S.stars = night * (1 - oc) * (1 - W.fog)

  const lift = W.lift * smooth(0.15, 0.6, night)
  if (lift > 0.001) {
    S.sunColor.lerp(MOON.sun, lift)
    S.sunIntensity = THREE.MathUtils.lerp(S.sunIntensity, 1.15 * (1 - 0.5 * oc), lift)
    S.hemiIntensity = THREE.MathUtils.lerp(S.hemiIntensity, 0.8, lift)
    S.skyColor.lerp(MOON.sky, lift)
    S.groundColor.lerp(MOON.ground, lift)
    S.fog.lerp(MOON.fog, lift)
    S.fogNear = THREE.MathUtils.lerp(S.fogNear, Math.max(S.fogNear, 500), lift)
    S.fogFar = THREE.MathUtils.lerp(S.fogFar, Math.max(S.fogFar, 2600), lift)
  }
  if (W.flash > 0) {
    S.hemiIntensity += W.flash * 2.2
    S.skyColor.lerp(FLASH, W.flash * 0.8)
    S.fog.lerp(tmp.copy(FLASH).multiplyScalar(0.7), W.flash * 0.35)
  }

  const u = WEATHER_UNIFORMS
  u.uWet.value = W.wet
  u.uSnowCover.value = season === 'winter' || W.snowCover > 0.01 ? W.snowCover : 0
  u.uPuddleSky.value.copy(S.fog).lerp(S.skyColor, 0.4)
  u.uRainTime.value += dt
  u.uRain.value = W.rain
}
