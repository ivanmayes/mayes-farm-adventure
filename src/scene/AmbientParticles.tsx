import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { mulberry32 } from '../world/geometry'
import { useTime } from '../world/time'
import { W, sky } from '../world/sky'
import { WIND_GLSL, WIND_UNIFORMS } from '../world/wind'
import { coverGrid } from './WoodsFloor'

/**
 * Life in the air around you, so the world is never still:
 *   - pollen and dandelion fluff drifting on the wind over sunny open ground (spring and summer),
 *     a little in the woods too, where it catches the light like dust motes;
 *   - fireflies blinking low over the grass on summer evenings and nights.
 *
 * Each is one draw call: a fixed pool of points in a box that wraps around the camera, moved
 * entirely in the vertex shader by the shared farm wind (world/wind.ts), so it costs next to nothing.
 */

const BOX = new THREE.Vector3(48, 7, 48)
const POLLEN = 700
const FIREFLIES = 260

const VERT = /* glsl */ `
  ${WIND_GLSL}
  attribute vec4 aSeed;
  uniform vec3 uCam;
  uniform float uGround;
  uniform vec3 uBox;
  uniform float uSize;
  uniform float uFirefly;
  varying float vAlpha;
  varying float vBlink;
  void main() {
    float t = uWindTime;
    vec3 p = aSeed.xyz * uBox;
    if (uFirefly > 0.5) {
      // Fireflies wander slowly, low over the grass.
      p.xz += vec2(sin(t * 0.21 + aSeed.w * 40.0), cos(t * 0.17 + aSeed.w * 23.0)) * 3.0;
      p.y = 0.3 + aSeed.y * 2.2 + sin(t * 0.6 + aSeed.w * 9.0) * 0.35;
    } else {
      // Pollen rides the wind (a little faster in a gust) and bobs.
      vec2 here = uCam.xz + p.xz - uBox.xz * 0.5;
      p.xz += uWindDir * t * (0.6 + 1.4 * uWindStrength) * (0.6 + 0.8 * aSeed.w);
      p.xz += windAt(here).xy * 0.15;
      p.y = 0.2 + aSeed.y * uBox.y + sin(t * 0.9 + aSeed.w * 30.0) * 0.4;
    }
    // Wrap around the camera.
    p.xz = mod(p.xz - uCam.xz + uBox.xz * 0.5, uBox.xz) + uCam.xz - uBox.xz * 0.5;
    p.y += uGround;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float d = length(p.xz - uCam.xz);
    // Fade out towards the edge of the box (no popping at the wrap) and right in front of the lens.
    vAlpha = (1.0 - smoothstep(uBox.x * 0.32, uBox.x * 0.48, d)) * smoothstep(0.6, 2.0, -mv.z);
    vBlink = uFirefly > 0.5 ? pow(max(0.0, sin(t * (1.1 + aSeed.w) + aSeed.w * 50.0)), 6.0) : 1.0;
    gl_PointSize = uSize * (0.6 + aSeed.w * 0.8) * 300.0 / max(-mv.z, 0.1);
  }
`
const FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  varying float vBlink;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    float soft = smoothstep(0.5, 0.0, r);
    float a = soft * soft * vAlpha * vBlink * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
  }
`

function makeLayer(count: number, seed: number, firefly: boolean) {
  const rand = mulberry32(seed)
  const g = new THREE.BufferGeometry()
  const seeds = new Float32Array(count * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand()
  g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4))
  // Positions are made in the shader; a dummy attribute keeps three.js happy.
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7)
  const m = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      ...WIND_UNIFORMS,
      uCam: { value: new THREE.Vector3() },
      uGround: { value: 0 },
      uBox: { value: BOX },
      uSize: { value: firefly ? 0.22 : 0.13 },
      uFirefly: { value: firefly ? 1 : 0 },
      uColor: { value: new THREE.Color(firefly ? '#d8ff6a' : '#fff6dc') },
      uOpacity: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: firefly ? THREE.AdditiveBlending : THREE.NormalBlending,
  })
  const pts = new THREE.Points(g, m)
  pts.frustumCulled = false
  pts.renderOrder = 3
  return pts
}

export function AmbientParticles({ hm }: { hm: Heightmap }) {
  const cover = useMemo(() => coverGrid(hm), [hm])
  const layers = useMemo(() => ({ pollen: makeLayer(POLLEN, 21, false), flies: makeLayer(FIREFLIES, 22, true) }), [])
  useEffect(
    () => () => {
      for (const l of [layers.pollen, layers.flies]) { l.geometry.dispose(); (l.material as THREE.Material).dispose() }
    },
    [layers],
  )
  const woods = useRef(0)
  useFrame(({ camera }, dt) => {
    const { season } = useTime.getState()
    const L = sky()
    const ground = sampleHeight(hm, camera.position.x, camera.position.z)
    const high = camera.position.y - ground > 40
    // Ease the woods / open mix as you walk in and out of the trees.
    const inWoods = cover(camera.position.x, camera.position.z) >= 2 ? 1 : 0
    woods.current += (inWoods - woods.current) * Math.min(1, dt * 0.8)
    const day = 1 - L.night
    const pollenSeason = season === 'summer' ? 1 : season === 'spring' ? 1.2 : season === 'fall' ? 0.45 : 0
    const flySeason = season === 'summer' ? 1 : season === 'spring' ? 0.6 : 0
    for (const [l, opacity] of [
      [layers.pollen, high ? 0 : day * pollenSeason * (1 - W.rain) * (1 - W.snow) * (0.75 - woods.current * 0.35)],
      [layers.flies, high ? 0 : (1 - W.rain) * flySeason * Math.max(0, Math.min(1, (L.night - 0.25) * 2.5)) * (1 - woods.current * 0.4)],
    ] as const) {
      const u = (l.material as THREE.ShaderMaterial).uniforms
      u.uCam.value.copy(camera.position)
      u.uGround.value = ground
      u.uOpacity.value = opacity
      l.visible = opacity > 0.01
    }
  })
  return (
    <>
      <primitive object={layers.pollen} />
      <primitive object={layers.flies} />
    </>
  )
}
