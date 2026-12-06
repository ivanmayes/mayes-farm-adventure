import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { sampleHeight, type Heightmap } from '../terrain/heightmap'
import { getWater, type CreekWater } from '../world/water'

/** Shared water material with a slow ripple so it doesn't look like glass. */
function useWaterMaterial(color: string, opacity = 0.85) {
  return useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.12,
      metalness: 0.35,
      transparent: true,
      opacity,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
    const uniforms = { uTime: { value: 0 } }
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vWorldPos;')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          vec2 p = vWorldPos.xz;
          float rx = sin(p.x * 0.9 + uTime * 1.3) * 0.5 + sin(p.x * 2.3 - p.y * 1.7 + uTime * 2.1) * 0.3;
          float rz = sin(p.y * 1.1 - uTime * 1.1) * 0.5 + sin(p.y * 2.7 + p.x * 1.3 + uTime * 1.7) * 0.3;
          normal = normalize(normal + vec3(rx, 0.0, rz) * 0.08);`,
        )
    }
    return { mat, uniforms }
  }, [color, opacity])
}

/**
 * A sheet of water following one creek (levels come from world/water.ts). It is drawn wider than
 * the water and the banks clip it: each vertex carries the water depth over the (carved) ground,
 * so the shader fades the shore out where the depth runs to zero, wherever that falls. Other
 * attributes: across (-1..1 edge to edge), along (metres downstream), fade (head of the creek)
 * and the flow direction.
 */
const EDGE_OVERLAP = 1.25
const ACROSS = 9
function creekGeometry(hm: Heightmap, creek: CreekWater) {
  const pts = creek.points
  const positions: number[] = [], across: number[] = [], along: number[] = [], fade: number[] = [], flow: number[] = [], depth: number[] = []
  const index: number[] = []
  let dist = 0
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    let dx = next[0] - prev[0], dz = next[1] - prev[1]
    const len = Math.hypot(dx, dz) || 1
    dx /= len; dz /= len
    if (i > 0) dist += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    const hw = creek.halfWidths[i] * EDGE_OVERLAP
    const [x, z] = pts[i]
    const level = creek.levels[i]
    for (let k = 0; k < ACROSS; k++) {
      const s = (k / (ACROSS - 1)) * 2 - 1
      const px = x + dz * hw * s, pz = z - dx * hw * s
      positions.push(px, level, pz)
      depth.push(level - sampleHeight(hm, px, pz))
      across.push(s)
      along.push(dist)
      fade.push(creek.fade[i])
      flow.push(dx, dz)
    }
    if (i > 0) {
      const a = (i - 1) * ACROSS
      for (let k = 0; k < ACROSS - 1; k++) index.push(a + k, a + k + ACROSS, a + k + 1, a + k + 1, a + k + ACROSS, a + k + ACROSS + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1))
  geo.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1))
  geo.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 1))
  geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2))
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1))
  geo.setIndex(index)
  // Water always faces up, whatever the winding.
  const normals = new Float32Array(positions.length)
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geo.computeBoundingSphere()
  return geo
}

/**
 * Moving creek water, all in the shader: ripples that travel downstream with the current, a
 * soft shoreline that fades into the bank (no hard edge), tea-brown shallows over the shale going
 * to green in the middle, a few drifting foam streaks near the banks, and a fade-in at the head.
 */
function useCreekMaterial() {
  return useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.16,
      metalness: 0.12,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
    const uniforms = { uTime: { value: 0 } }
    mat.customProgramCacheKey = () => 'creek-water'
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aAcross; attribute float aAlong; attribute float aFade; attribute vec2 aFlow; attribute float aDepth;
          varying float vDepth; varying float vAcross; varying float vAlong; varying float vFade; varying vec2 vFlow; varying vec3 vWorldPos;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vDepth = aDepth; vAcross = aAcross; vAlong = aAlong; vFade = aFade; vFlow = aFlow;
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          varying float vDepth; varying float vAcross; varying float vAlong; varying float vFade; varying vec2 vFlow; varying vec3 vWorldPos;
          float wHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
          float wNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(wHash(i), wHash(i + vec2(1, 0)), f.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), f.x), f.y);
          }`,
        )
        .replace(
          'vec4 diffuseColor = vec4( diffuse, opacity );',
          `// The shore is wherever the depth over the ground runs out; the sheet's own edge only
          // fades in case the bank there is lower than the water.
          float a = abs(vAcross);
          float edge = smoothstep(0.0, 0.22, vDepth) * (1.0 - smoothstep(0.85, 1.0, a));
          float centre = smoothstep(0.08, 0.7, vDepth);
          // Current: noise in a frame that moves downstream, faster mid-stream.
          vec2 side = vec2(-vFlow.y, vFlow.x);
          float speed = 0.35 + 0.5 * centre;
          vec2 q = vec2(vAlong - uTime * speed, dot(vWorldPos.xz, side));
          float n1 = wNoise(q * vec2(0.9, 1.6));
          float n2 = wNoise(q * vec2(2.3, 3.1) + 7.0);
          float foam = smoothstep(0.62, 0.82, wNoise(q * vec2(0.6, 2.4) + 13.0)) * (1.0 - smoothstep(0.06, 0.35, vDepth)) * edge;
          vec3 shallow = vec3(0.16, 0.15, 0.08);
          vec3 deep = vec3(0.025, 0.07, 0.055);
          vec3 waterCol = mix(shallow, deep, centre);
          waterCol += (n1 - 0.5) * 0.03 + foam * 0.35;
          vec4 diffuseColor = vec4(waterCol, mix(0.62, 0.95, centre) * edge * vFade);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            vec2 g = vec2(n1 - wNoise(q * vec2(0.9, 1.6) + vec2(0.15, 0.0)), n2 - wNoise(q * vec2(2.3, 3.1) + 7.0 + vec2(0.0, 0.15)));
            vec3 bump = vec3(g.x * vFlow.x + g.y * side.x, 0.0, g.x * vFlow.y + g.y * side.y);
            normal = normalize(normal + (viewMatrix * vec4(bump * 0.9, 0.0)).xyz);
          }`,
        )
    }
    return { mat, uniforms }
  }, [])
}

export function Water({ hm }: { hm: Heightmap }) {
  const creekWater = useCreekMaterial()
  // Ponds are deep now (see world/water.ts): a bit clearer so a swimmer stays visible.
  const pondWater = useWaterMaterial('#46707a', 0.7)

  // hm is only a dependency: water.ts has already computed levels from it.
  const creeks = useMemo(() => (hm ? getWater().creeks.map((c) => creekGeometry(hm, c)) : []), [hm])
  const ponds = useMemo(() => (hm ? getWater().ponds : []), [hm])

  useFrame((_, dt) => {
    creekWater.uniforms.uTime.value += dt
    pondWater.uniforms.uTime.value += dt * 0.5
  })

  return (
    <group>
      {creeks.map((g, i) => (
        <mesh key={i} geometry={g} material={creekWater.mat} receiveShadow />
      ))}
      {ponds.map((p) => (
        <mesh
          key={p.id}
          position={[p.center[0], p.level, p.center[1]]}
          rotation={[-Math.PI / 2, 0, p.rotation ?? 0]}
          scale={[p.radius[0], p.radius[1], 1]}
          material={pondWater.mat}
          receiveShadow
        >
          <circleGeometry args={[1, 40]} />
        </mesh>
      ))}
    </group>
  )
}
