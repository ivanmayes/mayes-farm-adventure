import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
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

/** A ribbon of water following one creek (levels come from world/water.ts). */
function creekGeometry(creek: CreekWater) {
  const pts = creek.points
  const positions: number[] = []
  const index: number[] = []
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    let dx = next[0] - prev[0], dz = next[1] - prev[1]
    const len = Math.hypot(dx, dz) || 1
    dx /= len; dz /= len
    const hw = creek.halfWidths[i]
    const [x, z] = pts[i]
    const level = creek.levels[i]
    positions.push(x - dz * hw, level, z + dx * hw, x + dz * hw, level, z - dx * hw)
    if (i > 0) {
      const a = (i - 1) * 2, b = a + 1, c = a + 2, d = a + 3
      index.push(a, c, b, b, c, d)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(index)
  // Water always faces up, whatever the winding.
  const normals = new Float32Array(positions.length)
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  return geo
}

export function Water({ hm }: { hm: Heightmap }) {
  const creekWater = useWaterMaterial('#4d6b5e')
  // Ponds are deep now (see world/water.ts): a bit clearer so a swimmer stays visible.
  const pondWater = useWaterMaterial('#46707a', 0.7)

  // hm is only a dependency: water.ts has already computed levels from it.
  const creeks = useMemo(() => (hm ? getWater().creeks.map(creekGeometry) : []), [hm])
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
