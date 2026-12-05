import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../terrain/heightmap'
import { mulberry32 } from '../world/geometry'
import { BLUFF_FULL, BLUFF_START } from './Terrain'

/**
 * Limestone bluffs: the steep faces in the elevation data already show as rock
 * on the terrain. This adds 3D outcrops on the faces and talus boulders below
 * them so the bluff lines read as real cliffs and natural barriers.
 *
 * Later (climbing game) the same bluff detection gives the climbable faces.
 */
export function Bluffs({ hm }: { hm: Heightmap }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const { matrices, colors } = useMemo(() => {
    const rand = mulberry32(99)
    const { sizeX, sizeZ } = hm.meta
    const matrices: THREE.Matrix4[] = []
    const colors: THREE.Color[] = []
    const m = new THREE.Matrix4()
    const e = new THREE.Euler()
    const q = new THREE.Quaternion()
    const light = new THREE.Color('#c4bcaa'), dark = new THREE.Color('#8a8475')
    const step = 4
    for (let z = -sizeZ / 2 + step; z < sizeZ / 2 - step; z += step) {
      for (let x = -sizeX / 2 + step; x < sizeX / 2 - step; x += step) {
        const px = x + (rand() - 0.5) * step
        const pz = z + (rand() - 0.5) * step
        const slope = slopeDegrees(hm, px, pz)
        if (slope < BLUFF_START) continue
        const steep = slope > BLUFF_FULL
        if (rand() > (steep ? 0.8 : 0.3)) continue
        // Downhill direction, to push talus to the foot of the face.
        const gx = sampleHeight(hm, px + 2, pz) - sampleHeight(hm, px - 2, pz)
        const gz = sampleHeight(hm, px, pz + 2) - sampleHeight(hm, px, pz - 2)
        const gl = Math.hypot(gx, gz) || 1
        const out = steep ? 0 : 2 + rand() * 4
        const bx = px - (gx / gl) * out
        const bz = pz - (gz / gl) * out
        const size = steep ? 2.6 + rand() * 3.2 : 0.7 + rand() * 1.8
        // Outcrops are flat slabs following the bedding; talus is chunky.
        const sx = size * (steep ? 1.6 : 1)
        const sy = size * (steep ? 0.7 : 0.8)
        const sz = size * (steep ? 1.3 : 1)
        e.set((rand() - 0.5) * 0.3, Math.atan2(gx, gz) + (rand() - 0.5) * 0.6, (rand() - 0.5) * 0.3)
        q.setFromEuler(e)
        const y = sampleHeight(hm, bx, bz) + sy * (steep ? 0.1 : 0.25)
        matrices.push(m.compose(new THREE.Vector3(bx, y, bz), q, new THREE.Vector3(sx, sy, sz)).clone())
        colors.push(light.clone().lerp(dark, rand()))
      }
    }
    return { matrices, colors }
  }, [hm])

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    matrices.forEach((mm, i) => mesh.setMatrixAt(i, mm))
    colors.forEach((c, i) => mesh.setColorAt(i, c))
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [matrices, colors])

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, matrices.length]} castShadow receiveShadow>
      <dodecahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color="#ffffff" roughness={0.95} flatShading />
    </instancedMesh>
  )
}
