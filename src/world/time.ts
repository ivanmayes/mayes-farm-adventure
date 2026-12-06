import { create } from 'zustand'
import * as THREE from 'three'

/**
 * Time of day. December in the Ozarks: sunrise about 7:10, sunset about 5:00,
 * and the noon sun only ~31° up, so shadows stay long all day.
 *
 * Change it with [ and ] (half an hour), or open the game with #time=18.5.
 */
const SUNRISE = 7.1
const SUNSET = 17.1
const NOON_ELEVATION = 31 // degrees

const fromHash = () => {
  const m = typeof location === 'undefined' ? null : location.hash.match(/time=([\d.]+)/)
  return m ? Number(m[1]) % 24 : null
}

/**
 * Season: summer green, fall colour, or bare winter woods (cedars stay green).
 * Y cycles through them; #season=fall opens on one.
 */
export type Season = 'summer' | 'fall' | 'winter'
export const SEASONS: Season[] = ['summer', 'fall', 'winter']
const seasonFromHash = (): Season | null => {
  const m = typeof location === 'undefined' ? null : location.hash.match(/season=(summer|fall|winter)/)
  return m ? (m[1] as Season) : null
}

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

let cache: { hour: number; value: Lighting } | null = null

export function lightingAt(hour: number): Lighting {
  if (cache?.hour === hour) return cache.value
  const value = computeLighting(hour)
  cache = { hour, value }
  return value
}

function computeLighting(hour: number): Lighting {
  const dayFrac = (hour - SUNRISE) / (SUNSET - SUNRISE)
  // Below the horizon: drop steadily to about -30° (only used to fade light and colours).
  const hoursDark = dayFrac < 0 ? SUNRISE - hour : hour - SUNSET
  const elev = dayFrac >= 0 && dayFrac <= 1 ? NOON_ELEVATION * Math.sin(Math.PI * dayFrac) : -Math.min(30, hoursDark * 8)
  // Azimuth measured from due south; the winter sun rises ~60° east of south.
  const az = THREE.MathUtils.degToRad(((hour - (SUNRISE + SUNSET) / 2) / ((SUNSET - SUNRISE) / 2)) * 60)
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
  const mist = hour < 12 ? smooth(4.5, 6.5, hour) * (1 - smooth(8.2, 10.2, hour)) : 0
  // Fireflies from dusk to late evening (in summer they'd be out; we take the artistic licence).
  const fireflies = smooth(16.8, 17.8, hour) * (1 - smooth(22.5, 23.5, hour))

  return { dir, skyDir, elevation: elev, sunColor, sunIntensity, skyColor, groundColor, hemiIntensity: 0.25 + 0.65 * day, fog, mist, fireflies, night }
}
