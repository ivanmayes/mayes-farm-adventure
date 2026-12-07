/**
 * One wind for the whole farm. Grass, trees, bushes and flowers sway with it, and anything else
 * that should move in the wind (hair, manes, capes, flags, pollen, falling leaves) reads it here,
 * so a gust you see rolling across the hay field is the same gust that lifts a kid's hair.
 *
 *   GPU: include WIND_GLSL and merge WIND_UNIFORMS into the shader's uniforms, then call
 *        windGust(vec2 xz) -> 0..1 and windAt(vec2 xz) -> vec2 push (metres/second-ish).
 *   CPU: windAt(x, z) -> { x, z, gust } with the same numbers.
 *
 * The wind blows mostly one way, veering slowly, and its strength breathes over a minute or so.
 * Gusts are bands across the wind that travel downwind at GUST_SPEED, so you see them coming.
 */

import * as THREE from 'three'

/** How fast gust fronts travel across the ground (m/s). */
export const GUST_SPEED = 7
/** Gust fronts per metre along the wind (a front every ~40 m). */
const GUST_FREQ = 0.025

export const WIND_UNIFORMS = {
  uWindTime: { value: 0 },
  /** Unit direction the wind blows towards, in world x/z. */
  uWindDir: { value: new THREE.Vector2(0.8, -0.6) },
  /** 0..1 overall strength. */
  uWindStrength: { value: 0.6 },
}

export const WIND_GLSL = /* glsl */ `
uniform float uWindTime;
uniform vec2 uWindDir;
uniform float uWindStrength;
float wHash(float n) { return fract(sin(n) * 43758.5453); }
float wNoise(float x) { float i = floor(x), f = fract(x); return mix(wHash(i), wHash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
float windGust(vec2 p) {
  float along = dot(p, uWindDir);
  float across = dot(p, vec2(-uWindDir.y, uWindDir.x));
  float x = (along - uWindTime * ${GUST_SPEED.toFixed(1)}) * ${GUST_FREQ} + wNoise(across * 0.012 + 3.0) * 2.0;
  float g = wNoise(x) * 0.7 + wNoise(x * 2.3 + 5.0) * 0.3;
  return smoothstep(0.35, 0.9, g) * (0.4 + 0.6 * uWindStrength);
}
vec2 windAt(vec2 p) { return uWindDir * uWindStrength * (0.35 + 0.65 * windGust(p)) * 6.0; }
`

const hash = (n: number) => {
  const s = Math.sin(n) * 43758.5453
  return s - Math.floor(s)
}
const noise = (x: number) => {
  const i = Math.floor(x), f = x - i
  return hash(i) + (hash(i + 1) - hash(i)) * f * f * (3 - 2 * f)
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** 0..1 gust strength at (x, z) now. */
export function windGust(x: number, z: number) {
  const d = WIND_UNIFORMS.uWindDir.value, t = WIND_UNIFORMS.uWindTime.value
  const along = x * d.x + z * d.y, across = -x * d.y + z * d.x
  const u = (along - t * GUST_SPEED) * GUST_FREQ + noise(across * 0.012 + 3) * 2
  const g = noise(u) * 0.7 + noise(u * 2.3 + 5) * 0.3
  return smooth(0.35, 0.9, g) * (0.4 + 0.6 * WIND_UNIFORMS.uWindStrength.value)
}

/** The wind's push at (x, z) now: direction times speed (about 0-6 m/s), and the gust 0..1. */
export function windAt(x: number, z: number) {
  const d = WIND_UNIFORMS.uWindDir.value, s = WIND_UNIFORMS.uWindStrength.value
  const gust = windGust(x, z)
  const k = s * (0.35 + 0.65 * gust) * 6
  return { x: d.x * k, z: d.y * k, gust }
}

/** Weather's share of the wind (world/sky.ts): 0 calm .. 1 a storm. Added to the strength below. */
export const weatherWind = { boost: 0 }

/** Advance the wind; call once per frame. */
export function tickWind(dt: number) {
  const u = WIND_UNIFORMS
  const t = (u.uWindTime.value += Math.min(dt, 0.1))
  // Veers slowly around a south-westerly (blowing to the north-east), and breathes.
  const a = 0.65 + Math.sin(t * 0.011) * 0.35 + Math.sin(t * 0.037) * 0.12
  u.uWindDir.value.x = Math.cos(a)
  u.uWindDir.value.y = -Math.sin(a)
  u.uWindStrength.value = 0.55 + 0.25 * Math.sin(t * 0.05) + 0.12 * Math.sin(t * 0.13 + 1) + weatherWind.boost * (0.55 + 0.2 * Math.sin(t * 0.31))
}
