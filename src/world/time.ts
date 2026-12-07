import { create } from 'zustand'
import * as THREE from 'three'

/**
 * Time of day. The sun follows the season at the farm (36° N, clock times as the
 * family would read them): a December sun rises about 7:10, sets about 5:00 and
 * gets only ~31° up at noon; a July sun is up from about 6:05 to 8:25 and nearly overhead.
 *
 * The clock runs by itself (src/world/sky.ts, day length in the pause menu settings);
 * [ and ] still move it half an hour, and #time=18.5 opens the game at a time.
 */
export interface SunTimes {
  sunrise: number
  sunset: number
  /** Noon elevation in degrees. */
  noon: number
  /** How far east/west of due south the sun rises and sets (degrees). */
  swing: number
}
export const SUN: Record<Season, SunTimes> = {
  spring: { sunrise: 6.75, sunset: 19.75, noon: 60, swing: 95 },
  summer: { sunrise: 6.1, sunset: 20.4, noon: 77, swing: 118 },
  fall: { sunrise: 7.3, sunset: 18.75, noon: 46, swing: 78 },
  winter: { sunrise: 7.1, sunset: 17.1, noon: 31, swing: 60 },
}

const fromHash = () => {
  const m = typeof location === 'undefined' ? null : location.hash.match(/time=([\d.]+)/)
  return m ? Number(m[1]) % 24 : null
}

/**
 * Season: fresh spring green with redbud and dogwood, summer green, fall colour, or bare
 * winter woods (cedars stay green). Y cycles through them; #season=fall opens on one.
 */
export type Season = 'spring' | 'summer' | 'fall' | 'winter'
export const SEASONS: Season[] = ['spring', 'summer', 'fall', 'winter']
const seasonFromHash = (): Season | null => {
  const m = typeof location === 'undefined' ? null : location.hash.match(/season=(spring|summer|fall|winter)/)
  return m ? (m[1] as Season) : null
}

/** Ground and grass tint per season (multiplied on, so blades stay matched to the ground). */
export const GROUND_TINT: Record<Season, [number, number, number]> = {
  spring: [0.9, 1.06, 0.88],
  summer: [1, 1, 1],
  fall: [1.07, 0.98, 0.8],
  winter: [1.18, 0.92, 0.6],
}
/** Systems that only know the three leafy looks treat spring like summer. */
export const leafSeason = (s: Season): Exclude<Season, 'spring'> => (s === 'spring' ? 'summer' : s)

interface TimeState {
  hour: number
  setHour: (h: number) => void
  season: Season
  setSeason: (s: Season) => void
}

export const useTime = create<TimeState>((set) => ({
  hour: fromHash() ?? 10.5,
  setHour: (h) => set({ hour: ((h % 24) + 24) % 24 }),
  season: seasonFromHash() ?? 'summer',
  setSeason: (season) => set({ season }),
}))

const c = (hex: string) => new THREE.Color(hex)
const lerpC = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, Math.min(1, Math.max(0, t)))
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export interface Lighting {
  /** Unit vector towards the sun (or the moon at night): the shadow-casting light. */
  dir: THREE.Vector3
  /** Unit vector towards the true sun, below the horizon at night (for the sky). */
  skyDir: THREE.Vector3
  /** Sun elevation in degrees (negative at night). */
  elevation: number
  sunColor: THREE.Color
  sunIntensity: number
  skyColor: THREE.Color
  groundColor: THREE.Color
  hemiIntensity: number
  fog: THREE.Color
  /** 0..1: how thick the creek-bottom mist is (dawn). */
  mist: number
  /** 0..1: how many fireflies are out (dusk and evening). */
  fireflies: number
  night: number
}

let cache: { hour: number; season: Season; value: Lighting } | null = null

/**
 * The clear-sky light at an hour (in the current season unless given). For the light you
 * actually see, with clouds, rain and the mini-game night lift, read sky() in world/sky.ts.
 */
export function lightingAt(hour: number, season: Season = useTime.getState().season): Lighting {
  if (cache?.hour === hour && cache.season === season) return cache.value
  const value = computeLighting(hour, SUN[season])
  cache = { hour, season, value }
  return value
}

/** Is the sun up at this hour in the current season? */
export function isDaytime(hour: number, season: Season = useTime.getState().season) {
  const s = SUN[season]
  return hour > s.sunrise && hour < s.sunset
}

function computeLighting(hour: number, sun: SunTimes): Lighting {
  const { sunrise: SUNRISE, sunset: SUNSET, noon: NOON_ELEVATION, swing } = sun
  const dayFrac = (hour - SUNRISE) / (SUNSET - SUNRISE)
  // Below the horizon: drop steadily to about -30° (only used to fade light and colours).
  const hoursDark = dayFrac < 0 ? SUNRISE - hour : hour - SUNSET
  const elev = dayFrac >= 0 && dayFrac <= 1 ? NOON_ELEVATION * Math.sin(Math.PI * dayFrac) : -Math.min(30, hoursDark * 8)
  // Azimuth measured from due south; the winter sun rises ~60° east of south, the summer sun ~118°.
  const az = THREE.MathUtils.degToRad(THREE.MathUtils.clamp((hour - (SUNRISE + SUNSET) / 2) / ((SUNSET - SUNRISE) / 2), -1.6, 1.6) * swing)
  const el = THREE.MathUtils.degToRad(Math.max(elev, 4))
  const day = smooth(-6, 6, elev) // 0 night .. 1 day
  const golden = 1 - smooth(4, 16, elev) // warm light near the horizon
  const night = 1 - day

  const trueEl = THREE.MathUtils.degToRad(elev)
  const skyDir = new THREE.Vector3(-Math.sin(az) * Math.cos(trueEl), Math.sin(trueEl), Math.cos(az) * Math.cos(trueEl)).normalize()
  let dir = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize()
  if (night > 0.5) dir = new THREE.Vector3(-0.3, 0.75, -0.55).normalize() // moon high in the south-west sky

  const sunColor = night > 0.5 ? c('#9fb4e0') : lerpC(c('#fff3e0'), c('#ffb46b'), golden)
  const sunIntensity = night > 0.5 ? 0.35 * night : 2.4 * day * (1 - 0.35 * golden)
  const skyColor = lerpC(lerpC(c('#dfe9f3'), c('#f2c9a0'), golden * day), c('#1b2740'), night)
  const groundColor = lerpC(c('#5b5a3a'), c('#151a22'), night)
  const fog = lerpC(lerpC(c('#c9d6dc'), c('#e3c6a8'), golden * day), c('#141b28'), night)

  // Mist: thickest around sunrise, burned off by mid-morning.
  const mist = hour < 12 ? smooth(SUNRISE - 2.6, SUNRISE - 0.6, hour) * (1 - smooth(SUNRISE + 1.1, SUNRISE + 3.1, hour)) : 0
  // Fireflies from dusk to late evening.
  const fireflies = smooth(SUNSET - 0.3, SUNSET + 0.7, hour) * (1 - smooth(Math.max(22.5, SUNSET + 2), 23.5, hour))

  return { dir, skyDir, elevation: elev, sunColor, sunIntensity, skyColor, groundColor, hemiIntensity: 0.25 + 0.65 * day, fog, mist, fireflies, night }
}
