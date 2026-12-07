import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { mulberry32 } from '../world/geometry'
import { useTime } from '../world/time'
import { sky } from '../world/sky'

/**
 * Fireflies at dusk: a few hundred blinking points drifting low over the grass
 * around the camera. The swarm lives in a box that wraps with the camera, so
 * it costs the same anywhere on the map.
 */

const COUNT = 350
const BOX = 90

const vertex = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uAmount;
  varying float vGlow;
  void main() {
    float blink = pow(max(0.0, sin(uTime * (0.7 + aSeed * 0.8) + aSeed * 40.0)), 6.0);
    vGlow = blink * step(aSeed, uAmount);
    vec4 mv = viewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (2.0 + 4.0 * blink) * clamp(60.0 / -mv.z, 0.6, 6.0);
  }
`
const fragment = /* glsl */ `
  varying float vGlow;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = (1.0 - smoothstep(0.0, 0.5, d)) * vGlow;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.85, 1.0, 0.35) * 2.0, a);
  }
`

export function Fireflies({ hm }: { hm: Heightmap }) {
  const points = useRef<THREE.Points>(null)
  const { geometry, material, base } = useMemo(() => {
    const rand = mulberry32(31)
    const base = new Float32Array(COUNT * 3)
    const seeds = new Float32Array(COUNT)
    for (let i = 0; i < COUNT; i++) {
      base[i * 3] = rand() * BOX
      base[i * 3 + 1] = 0.4 + rand() * 2.2
      base[i * 3 + 2] = rand() * BOX
      seeds[i] = rand()
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3))
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    const mat = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uAmount: { value: 0 } },
    })
    return { geometry: geo, material: mat, base }
  }, [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])

  useFrame(({ camera }, dt) => {
    const L = sky()
    // Fireflies are a summer thing.
    const on = L.fireflies > 0.01 && (useTime.getState().season === 'summer' || useTime.getState().season === 'spring')
    if (points.current) points.current.visible = on
    if (!on) return
    const t = (material.uniforms.uTime.value += Math.min(dt, 0.1))
    material.uniforms.uAmount.value = L.fireflies
    const pos = geometry.attributes.position as THREE.BufferAttribute
    const cx = camera.position.x - BOX / 2, cz = camera.position.z - BOX / 2
    for (let i = 0; i < COUNT; i++) {
      const s = i * 0.37
      // Wrap each firefly into the box around the camera, with a lazy drift.
      const x = cx + ((((base[i * 3] + Math.sin(t * 0.3 + s) * 3 - cx) % BOX) + BOX) % BOX)
      const z = cz + ((((base[i * 3 + 2] + Math.cos(t * 0.25 + s) * 3 - cz) % BOX) + BOX) % BOX)
      pos.setXYZ(i, x, sampleHeight(hm, x, z) + base[i * 3 + 1] + Math.sin(t * 0.8 + s) * 0.3, z)
    }
    pos.needsUpdate = true
  })

  return <points ref={points} geometry={geometry} material={material} frustumCulled={false} />
}
