import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { CREEK_WATER_FLOW, layout, type Creek } from '../world/layout'
import { creekHalfWidth } from './Terrain'

/** Shared water material with a slow ripple so it doesn't look like glass. */
function useWaterMaterial(color: string) {
  return useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.12,
      metalness: 0.35,
      transparent: true,
      opacity: 0.85,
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
  }, [color])
}

/** A ribbon of water following one creek polyline, always flowing downhill. */
function creekGeometry(hm: Heightmap, creek: Creek) {
  const pts = creek.points
  const left: THREE.Vector3[] = []
  const right: THREE.Vector3[] = []
  let level = Infinity
  for (let i = 0; i < pts.length; i++) {
    if (creek.flow[i] < CREEK_WATER_FLOW && left.length === 0) continue
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    let dx = next[0] - prev[0], dz = next[1] - prev[1]
    const len = Math.hypot(dx, dz) || 1
    dx /= len; dz /= len
    const hw = creekHalfWidth(creek.flow[i]) * 0.75
    const [x, z] = pts[i]
    // Lowest ground across the channel, so the water sits in the bed.
    let bed = Infinity
    for (const o of [-hw, 0, hw]) bed = Math.min(bed, sampleHeight(hm, x - dz * o, z + dx * o))
    level = Math.min(level, bed + 0.35)
    left.push(new THREE.Vector3(x - dz * hw, level, z + dx * hw))
    right.push(new THREE.Vector3(x + dz * hw, level, z - dx * hw))
  }
  if (left.length < 2) return null
  const positions: number[] = []
  const index: number[] = []
  for (let i = 0; i < left.length; i++) {
    positions.push(left[i].x, left[i].y, left[i].z, right[i].x, right[i].y, right[i].z)
    if (i > 0) {
      const a = (i - 1) * 2, b = a + 1, c = a + 2, d = a + 3
      index.push(a, c, b, b, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(index)
  geo.computeVertexNormals()
  // Normals can flip depending on winding; water should always face up.
  const n = geo.attributes.normal as THREE.BufferAttribute
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0)
  return geo
}

export function Water({ hm }: { hm: Heightmap }) {
  const creekWater = useWaterMaterial('#4d6b5e')
  const pondWater = useWaterMaterial('#3e5f66')

  const creeks = useMemo(
    () => layout.creeks.map((c) => creekGeometry(hm, c)).filter((g): g is THREE.BufferGeometry => !!g),
    [hm],
  )

  const ponds = useMemo(
    () =>
      layout.ponds.map((p) => {
        // Water surface: the flat pond surface in the elevation data, a touch above.
        let level = Infinity
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
          level = Math.min(level, sampleHeight(hm, p.center[0] + Math.cos(a) * p.radius[0] * 0.5, p.center[1] + Math.sin(a) * p.radius[1] * 0.5))
        }
        level = Math.min(level, sampleHeight(hm, p.center[0], p.center[1])) + 0.35
        return { ...p, level }
      }),
    [hm],
  )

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
