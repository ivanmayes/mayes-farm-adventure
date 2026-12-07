import { useLayoutEffect, useMemo, useRef } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { makeRockMaterial } from './rockMaterial'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../terrain/heightmap'
import { mulberry32 } from '../world/geometry'
import { BLUFF_FULL, BLUFF_START } from './Terrain'
import { NATURE_URL, extractModels } from './natureModels'

const rockCache = new WeakMap<Heightmap, { matrices: THREE.Matrix4[]; colors: THREE.Color[] }>()

/**
 * Where every bluff outcrop and talus boulder sits (cached per heightmap).
 * Each matrix places a rock of about 1 m radius before scaling. Also used for colliders.
 */
export function bluffRocks(hm: Heightmap) {
  let r = rockCache.get(hm)
  if (!r) rockCache.set(hm, (r = placeBluffRocks(hm)))
  return r
}

function placeBluffRocks(hm: Heightmap) {
  const rand = mulberry32(99)
  const { sizeX, sizeZ } = hm.meta
  const matrices: THREE.Matrix4[] = []
  const colors: THREE.Color[] = []
  const m = new THREE.Matrix4()
  const e = new THREE.Euler()
  const q = new THREE.Quaternion()
  const light = new THREE.Color('#aaa391'), dark = new THREE.Color('#756f66')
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
      // The faces themselves are now the lidar-traced ledges (BluffLedges.tsx): keep one outcrop in
      // seven there, as a big block. A position hash, not rand(), so the talus stays where it was.
      // The colour's rand() is drawn first so a skipped outcrop doesn't shift every later rock.
      const shade = rand()
      if (steep && Math.abs(Math.sin(px * 12.9898 + pz * 78.233) * 43758.5453) % 1 > 0.15) continue
      matrices.push(m.compose(new THREE.Vector3(bx, y, bz), q, new THREE.Vector3(sx, sy, sz)).clone())
      colors.push(light.clone().lerp(dark, shade))
    }
  }
  return { matrices, colors }
}

const ROCK_MODELS = ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3']

/** A kit rock re-centred and scaled to a ~1 m radius, so it drops into the old unit-rock matrices. */
function unitRock(geo: THREE.BufferGeometry) {
  const g = geo.clone()
  g.computeBoundingBox()
  const box = g.boundingBox!
  const c = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  g.translate(-c.x, -c.y, -c.z)
  const s = 2 / Math.max(size.x, size.y, size.z)
  g.scale(s * 1.15, s * 1.15, s * 1.15)
  g.computeBoundingSphere()
  return g
}

/**
 * Limestone bluffs: the steep faces in the elevation data already show as rock
 * on the terrain. This adds 3D outcrops on the faces and talus boulders below
 * them (Quaternius rocks) so the bluff lines read as real cliffs and natural barriers.
 *
 * Later (climbing game) the same bluff detection gives the climbable faces.
 */
export function Bluffs({ hm }: { hm: Heightmap }) {
  const { scene } = useGLTF(NATURE_URL)
  const parts = useMemo(() => {
    const models = extractModels(scene)
    return ROCK_MODELS.map((n) => {
      const m = models.get(n)!
      // The kit's rock texture is dark green moss; Ozark limestone is pale grey, so
      // keep the kit's chiselled shape and colour it per rock instead.
      const material = makeRockMaterial({ moss: 0.55 })
      return { geometry: unitRock(m.mid[0].geometry), material }
    })
  }, [scene])
  const { matrices, colors } = useMemo(() => bluffRocks(hm), [hm])
  const split = useMemo(() => ROCK_MODELS.map((_, k) => matrices.map((_, i) => i).filter((i) => i % ROCK_MODELS.length === k)), [matrices])

  return (
    <group>
      {parts.map((p, k) => (
        <RockSet key={k} geometry={p.geometry} material={p.material} ids={split[k]} matrices={matrices} colors={colors} />
      ))}
    </group>
  )
}

function RockSet({ geometry, material, ids, matrices, colors }: {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  ids: number[]
  matrices: THREE.Matrix4[]
  colors: THREE.Color[]
}) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    ids.forEach((id, i) => {
      mesh.setMatrixAt(i, matrices[id])
      mesh.setColorAt(i, colors[id])
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [ids, matrices, colors])
  return <instancedMesh ref={ref} args={[geometry, material, ids.length]} castShadow receiveShadow />
}
