import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { CREEK_TREE_FLOW, layout } from '../world/layout'
import { mulberry32 } from '../world/geometry'
import { lightingAt, useTime } from '../world/time'

/**
 * Morning mist: soft, slowly drifting banks of fog that sit low in the creek
 * bottoms and over the ponds around sunrise, then burn off by mid-morning.
 * One instanced draw of camera-facing soft cards.
 */

const vertex = /* glsl */ `
  attribute vec4 iPosSize; // xyz, size
  attribute float iSeed;
  uniform float uTime;
  varying vec2 vUv;
  varying float vSeed;
  varying float vFade;
  #include <fog_pars_vertex>
  void main() {
    vec3 p = iPosSize.xyz + vec3(sin(uTime * 0.05 + iSeed * 6.28) * 6.0, 0.0, cos(uTime * 0.04 + iSeed * 3.1) * 6.0);
    vec3 toCam = cameraPosition - p;
    vec2 d = normalize(toCam.xz + 1e-4);
    vec3 right = vec3(d.y, 0.0, -d.x);
    vec3 wp = p + right * position.x * iPosSize.w + vec3(0.0, position.y * iPosSize.w * 0.5, 0.0);
    vUv = position.xy + vec2(0.5, 0.5);
    vSeed = iSeed;
    // Fade cards out when the camera is inside them, so there are no hard edges.
    vFade = smoothstep(4.0, 25.0, length(toCam));
    vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const fragment = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vSeed;
  varying float vFade;
  #include <fog_pars_fragment>
  void main() {
    vec2 q = vUv * 2.0 - 1.0;
    q.y *= 1.6;
    float a = pow(1.0 - smoothstep(0.0, 1.0, length(q)), 1.8) * uOpacity * vFade * (0.6 + 0.4 * vSeed);
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor, a);
    #include <fog_fragment>
  }
`

export function Mist({ hm }: { hm: Heightmap }) {
  const mesh = useRef<THREE.Mesh>(null)
  const { geometry, material } = useMemo(() => {
    const rand = mulberry32(5)
    const cards: number[] = []
    const seeds: number[] = []
    const add = (x: number, z: number, size: number) => {
      cards.push(x, sampleHeight(hm, x, z) + 5 + rand() * 5, z, size)
      seeds.push(rand())
    }
    for (const c of layout.creeks) {
      let since = 0
      for (let i = 0; i < c.points.length - 1; i++) {
        const [a, b] = [c.points[i], c.points[i + 1]]
        since += Math.hypot(b[0] - a[0], b[1] - a[1])
        if (c.flow[i] < CREEK_TREE_FLOW || since < 12) continue
        since = 0
        add(a[0] + (rand() - 0.5) * 16, a[1] + (rand() - 0.5) * 16, 45 + rand() * 45)
      }
    }
    for (const p of layout.ponds) for (let k = 0; k < 3; k++) add(p.center[0] + (rand() - 0.5) * p.radius[0], p.center[1] + (rand() - 0.5) * p.radius[1], 25 + rand() * 20)

    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3))
    geo.setIndex([0, 1, 2, 0, 2, 3])
    geo.setAttribute('iPosSize', new THREE.InstancedBufferAttribute(new Float32Array(cards), 4))
    geo.setAttribute('iSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1))
    geo.instanceCount = seeds.length
    const mat = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uTime: { value: 0 }, uOpacity: { value: 0 }, uColor: { value: new THREE.Color('#e8eef0') } },
      ]),
    })
    return { geometry: geo, material: mat }
  }, [hm])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])

  useFrame((_, dt) => {
    const L = lightingAt(useTime.getState().hour)
    material.uniforms.uTime.value += Math.min(dt, 0.1)
    material.uniforms.uOpacity.value = L.mist * 0.7
    if (mesh.current) mesh.current.visible = L.mist > 0.01
  })

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />
}
