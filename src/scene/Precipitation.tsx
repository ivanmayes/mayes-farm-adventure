import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { W, sky, useWeather } from '../world/sky'
import { useTime } from '../world/time'
import { WIND_UNIFORMS } from '../world/wind'
import { registerGameState } from '../debug/testHooks'

/**
 * Rain and snow: one instanced draw each, falling through a box that wraps around the camera,
 * so they cost the same anywhere. Everything moves in the vertex shader; the CPU only sets a
 * few uniforms and how many drops to draw.
 *
 *   rain  thin streaks along their fall line, slanted by the wind
 *   snow  soft flakes drifting and swaying down
 */

const RAIN_MAX = 9000
const SNOW_MAX = 6000

const vertex = /* glsl */ `
  attribute vec4 aSeed;
  uniform vec3 uCam;
  uniform float uTime;
  uniform float uBox;
  uniform float uHeight;
  uniform float uFall;
  uniform vec2 uWind;
  uniform float uLen;
  uniform float uWidth;
  uniform float uSnow;
  varying float vFade;
  varying vec2 vUv;
  void main() {
    float fall = uFall * (0.8 + 0.4 * aSeed.w);
    // 0 at the bottom of the box .. 1 at the top; the drop moves down through it.
    float t = fract(aSeed.z - uTime * fall / uHeight);
    float y = t * uHeight;
    vec3 v = vec3(uWind.x, -fall, uWind.y);
    // Wind carries it sideways the further it has fallen; snow sways too.
    vec2 drift = -uWind * (y / fall);
    if (uSnow > 0.5) drift += vec2(sin(uTime * 0.9 + aSeed.w * 30.0), cos(uTime * 0.7 + aSeed.x * 30.0)) * 0.6;
    vec2 xz = aSeed.xy * uBox + drift;
    // Wrap into the box around the camera.
    xz = uCam.xz - uBox * 0.5 + mod(xz - uCam.xz + uBox * 0.5, uBox);
    vec3 p = vec3(xz.x, uCam.y - uHeight * 0.45 + y, xz.y);

    vec3 toCam = normalize(cameraPosition - p);
    vec3 axis = uSnow > 0.5 ? vec3(0.0, 1.0, 0.0) : normalize(v);
    vec3 side = normalize(cross(axis, toCam));
    if (uSnow > 0.5) axis = normalize(cross(toCam, side));
    p += side * position.x * uWidth + axis * position.y * uLen;

    float dist = length(p.xz - uCam.xz);
    vFade = (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, dist)) * smoothstep(0.6, 2.0, length(p - cameraPosition));
    vUv = position.xy + 0.5;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`
const fragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uSnow;
  varying float vFade;
  varying vec2 vUv;
  void main() {
    float a;
    if (uSnow > 0.5) {
      a = 1.0 - smoothstep(0.15, 0.5, length(vUv - 0.5));
    } else {
      a = (1.0 - abs(vUv.x - 0.5) * 2.0) * smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
    }
    a *= vFade * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

function makeLayer(max: number, seed: number, snow: boolean) {
  const geo = new THREE.InstancedBufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  const seeds = new Float32Array(max * 4)
  let s = seed
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand()
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4))
  geo.instanceCount = 0
  const mat = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uCam: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uBox: { value: snow ? 50 : 44 },
      uHeight: { value: snow ? 24 : 26 },
      uFall: { value: snow ? 1.3 : 11 },
      uWind: { value: new THREE.Vector2() },
      uLen: { value: snow ? 0.07 : 0.75 },
      uWidth: { value: snow ? 0.07 : 0.018 },
      uSnow: { value: snow ? 1 : 0 },
      uColor: { value: new THREE.Color(snow ? '#ffffff' : '#c8d2dc') },
      uOpacity: { value: snow ? 0.95 : 0.55 },
    },
  })
  return { geo, mat, max }
}

export function Precipitation() {
  const rainMesh = useRef<THREE.Mesh>(null)
  const snowMesh = useRef<THREE.Mesh>(null)
  const layers = useMemo(() => ({ rain: makeLayer(RAIN_MAX, 7, false), snow: makeLayer(SNOW_MAX, 11, true) }), [])
  useEffect(() => () => { for (const l of Object.values(layers)) { l.geo.dispose(); l.mat.dispose() } }, [layers])
  useEffect(() => registerGameState('weather', () => ({
    kind: useWeather.getState().kind, hour: +useTime.getState().hour.toFixed(3), season: useTime.getState().season,
    rainDrops: layers.rain.geo.instanceCount, snowFlakes: layers.snow.geo.instanceCount,
    wet: +W.wet.toFixed(2), snowCover: +W.snowCover.toFixed(2), overcast: +W.overcast.toFixed(2), fog: +W.fog.toFixed(2),
    lift: +W.lift.toFixed(2), sunIntensity: +sky().sunIntensity.toFixed(3), hemiIntensity: +sky().hemiIntensity.toFixed(3),
  })), [layers])

  useFrame(({ camera }, dt) => {
    const L = sky()
    const wd = WIND_UNIFORMS.uWindDir.value, ws = WIND_UNIFORMS.uWindStrength.value
    for (const [l, mesh, amount, push] of [[layers.rain, rainMesh.current, W.rain, 2.2], [layers.snow, snowMesh.current, W.snow, 1.4]] as const) {
      const n = Math.round(l.max * Math.min(1, amount))
      l.geo.instanceCount = n
      if (mesh) mesh.visible = n > 10
      if (n <= 10) continue
      const u = l.mat.uniforms
      u.uCam.value.copy(camera.position)
      u.uTime.value += Math.min(dt, 0.1)
      u.uWind.value.set(wd.x, wd.y).multiplyScalar(ws * push)
      // Lit by the sky: bright drops by day, faint at night, white in a lightning flash.
      const k = 0.25 + 0.75 * (1 - L.night) + W.flash
      u.uColor.value.set(l === layers.snow ? '#ffffff' : '#c8d2dc').multiplyScalar(Math.min(1.4, k))
    }
  })

  return (
    <>
      <mesh ref={rainMesh} geometry={layers.rain.geo} material={layers.rain.mat} frustumCulled={false} renderOrder={5} visible={false} />
      <mesh ref={snowMesh} geometry={layers.snow.geo} material={layers.snow.mat} frustumCulled={false} renderOrder={5} visible={false} />
    </>
  )
}
