import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleCreekBed, sampleHeight, slopeDegrees } from '../terrain/heightmap'
import { waterLevelAt } from '../world/water'
import { layout } from '../world/layout'
import { distToPolyline } from '../world/geometry'
import { treeSpots } from './Trees'
import { NATURE_URL, extractModels } from './natureModels'
import { marksAt } from '../world/groundMarks'
import { PLANT_CLEAR_GLSL, plantClear, updatePlantClear } from './plantClear'

/** A copy of the plant's material that shrinks it near you and between you and the camera (plantClear.ts). */
function clearingMaterial(src: THREE.Material | THREE.Material[]): THREE.Material {
  const mat = (Array.isArray(src) ? src[0] : src).clone()
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, plantClear)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PLANT_CLEAR_GLSL}`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        #ifdef USE_INSTANCING
        vec2 plantAway;
        float plantKeep = plantClear((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz, plantAway);
        transformed *= vec3(mix(1.0, plantKeep, 0.5), plantKeep, mix(1.0, plantKeep, 0.5));
        #endif`)
  }
  mat.customProgramCacheKey = () => 'plant-clear'
  return mat
}

/**
 * Small plants around the camera only: ferns and bushes under the trees,
 * grass tufts in the pastures. They fill the forest floor so the woods read as
 * dense, but have no colliders, so the player walks straight through them.
 *
 * Positions come from a jittered grid hashed by cell, so a spot always gets
 * the same plant; only cells within RADIUS of the camera are drawn.
 */

const RADIUS = 60
const CELL = 2.5
const REBUILD_MOVE = 5
const COVER_CELL = 10

const KINDS = [
  { model: 'Fern_1', scale: [1.1, 1.8] },
  { model: 'Bush_Common_Flowers', scale: [0.9, 1.6] },
  { model: 'Grass_Common_Tall', scale: [0.4, 0.7] },
  { model: 'Grass_Wispy_Tall', scale: [0.4, 0.65] },
] as const

const hash = (x: number, z: number, k: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453
  return s - Math.floor(s)
}

/** Coarse map of how many trees stand in each 10 m cell: the "is this woods?" test. */
function treeCoverGrid(hm: Heightmap) {
  const { sizeX, sizeZ } = hm.meta
  const w = Math.ceil(sizeX / COVER_CELL), d = Math.ceil(sizeZ / COVER_CELL)
  const grid = new Uint8Array(w * d)
  for (const t of treeSpots(hm)) {
    const c = Math.floor((t.x + sizeX / 2) / COVER_CELL), r = Math.floor((t.z + sizeZ / 2) / COVER_CELL)
    if (c >= 0 && r >= 0 && c < w && r < d) grid[r * w + c] = Math.min(255, grid[r * w + c] + 1)
  }
  return (x: number, z: number) => {
    const c = Math.floor((x + sizeX / 2) / COVER_CELL), r = Math.floor((z + sizeZ / 2) / COVER_CELL)
    return c >= 0 && r >= 0 && c < w && r < d ? grid[r * w + c] : 0
  }
}

export function Understory({ hm }: { hm: Heightmap }) {
  const { scene } = useGLTF(NATURE_URL)
  const cover = useMemo(() => treeCoverGrid(hm), [hm])

  const meshes = useMemo(() => {
    const models = extractModels(scene)
    return KINDS.map((k) => {
      const m = models.get(k.model)
      if (!m) throw new Error(`nature.glb has no ${k.model}`)
      // Grass and ferns are cheap enough at full detail; the bush uses its lighter copy.
      const parts = k.model.startsWith('Bush') ? m.mid : m.near
      return parts.map((p) => {
        const mesh = new THREE.InstancedMesh(p.geometry, clearingMaterial(p.material), 4000)
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        mesh.frustumCulled = false
        mesh.receiveShadow = true
        mesh.count = 0
        return mesh
      })
    })
  }, [scene])

  const group = useRef<THREE.Group>(null)
  useEffect(() => {
    const g = group.current
    if (!g) return
    const all = meshes.flat()
    all.forEach((m) => g.add(m))
    return () => all.forEach((m) => { g.remove(m); m.dispose() })
  }, [meshes])

  const last = useMemo(() => new THREE.Vector3(1e9, 0, 1e9), [])
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) }), [])
  const { sizeX, sizeZ } = hm.meta

  useFrame(({ camera, clock }) => {
    updatePlantClear(clock.elapsedTime)
    if (camera.position.distanceTo(last) < REBUILD_MOVE) return
    last.copy(camera.position)
    const counts = KINDS.map(() => 0)
    // Too high up to see small plants: draw none.
    if (camera.position.y - sampleHeight(hm, camera.position.x, camera.position.z) < RADIUS) {
      const near = layout.paths.filter((p) => p.points.some(([x, z]) => Math.hypot(x - last.x, z - last.z) < RADIUS + 400))
      const c0 = Math.floor((last.x - RADIUS) / CELL), c1 = Math.ceil((last.x + RADIUS) / CELL)
      const r0 = Math.floor((last.z - RADIUS) / CELL), r1 = Math.ceil((last.z + RADIUS) / CELL)
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const x = (c + hash(c, r, 1)) * CELL, z = (r + hash(c, r, 2)) * CELL
          if (Math.abs(x) > sizeX / 2 - 2 || Math.abs(z) > sizeZ / 2 - 2) continue
          if (Math.hypot(x - last.x, z - last.z) > RADIUS) continue
          const trees = cover(x, z)
          const woods = trees >= 2
          const roll = hash(c, r, 3)
          // Woods: about a third of cells get a fern or bush. Pasture: a fifth get a tuft.
          if (roll > (woods ? 0.34 : trees === 1 ? 0.12 : 0.2)) continue
          const kind = woods ? (roll < 0.22 ? 0 : 1) : roll < 0.14 ? 2 : 3
          if (slopeDegrees(hm, x, z) > 30) continue
          if (near.some((p) => distToPolyline([x, z], p.points) < p.width / 2 + 0.8)) continue
          if (layout.ponds.some((pd) => Math.hypot((x - pd.center[0]) / pd.radius[0], (z - pd.center[1]) / pd.radius[1]) < 1.1)) continue
          if (layout.buildings.some((b) => Math.hypot(x - b.position[0], z - b.position[1]) < 14)) continue
          if (layout.bare.some((b) => Math.abs(x - b.center[0]) < b.half[0] + 1 && Math.abs(z - b.center[1]) < b.half[1] + 1)) continue
          // Nothing grows on a trodden trail or in the mud.
          const mk = marksAt(hm, x, z)
          if (mk.dirt > 0.3 || mk.mud > 0.3) continue
          // Nor in the creek, on its bed or its gravel bars.
          if (waterLevelAt(x, z) > sampleHeight(hm, x, z) - 0.1) continue
          const cb = sampleCreekBed(hm, x, z)
          if (cb.bed + cb.bar > 0.25) continue
          const k = KINDS[kind]
          const i = counts[kind]
          if (i >= 4000) continue
          const h = hash(c, r, 4)
          tmp.p.set(x, sampleHeight(hm, x, z) - 0.05, z)
          tmp.q.setFromAxisAngle(tmp.up, h * Math.PI * 2)
          tmp.m.compose(tmp.p, tmp.q, tmp.s.setScalar(k.scale[0] + (k.scale[1] - k.scale[0]) * hash(c, r, 5)))
          for (const mesh of meshes[kind]) mesh.setMatrixAt(i, tmp.m)
          counts[kind]++
        }
      }
    }
    meshes.forEach((parts, kind) => {
      for (const mesh of parts) {
        mesh.count = counts[kind]
        mesh.instanceMatrix.needsUpdate = true
      }
    })
  })

  return <group ref={group} />
}
