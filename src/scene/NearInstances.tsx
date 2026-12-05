import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

/**
 * Draws many copies of one model, but only the ones within `radius` of the
 * camera. Items are bucketed on a grid once; the instance list is refilled
 * when the camera has moved a few metres. One draw call per model part.
 */
export interface Placed {
  x: number
  z: number
  matrix: THREE.Matrix4
  color?: THREE.Color
}

export interface Part {
  geometry: THREE.BufferGeometry
  material: THREE.Material
}

const GRID = 32

export function NearInstances({ items, parts, radius, castShadow = true, visible = true }: { items: Placed[]; parts: Part[]; radius: number; castShadow?: boolean; visible?: boolean }) {
  const { grid, cap } = useMemo(() => {
    const grid = new Map<string, Placed[]>()
    for (const it of items) {
      const k = `${Math.floor(it.x / GRID)},${Math.floor(it.z / GRID)}`
      let cell = grid.get(k)
      if (!cell) grid.set(k, (cell = []))
      cell.push(it)
    }
    // Capacity: the most items inside any one camera radius (approximated by the busiest cells).
    const reach = Math.ceil(radius / GRID)
    let cap = 0
    for (const k of grid.keys()) {
      const [cx, cz] = k.split(',').map(Number)
      let n = 0
      for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) n += grid.get(`${cx + dx},${cz + dz}`)?.length ?? 0
      cap = Math.max(cap, n)
    }
    return { grid, cap: Math.max(1, cap) }
  }, [items, radius])

  const meshes = useMemo(
    () =>
      parts.map((p) => {
        const m = new THREE.InstancedMesh(p.geometry, p.material, cap)
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        m.frustumCulled = false
        m.castShadow = castShadow
        m.receiveShadow = true
        m.count = 0
        if (items.some((i) => i.color)) m.setColorAt(0, new THREE.Color(1, 1, 1))
        return m
      }),
    [parts, cap, castShadow, items],
  )
  const group = useRef<THREE.Group>(null)
  const last = useMemo(() => new THREE.Vector3(1e9, 0, 1e9), [])
  useEffect(() => {
    const g = group.current!
    meshes.forEach((m) => g.add(m))
    last.set(1e9, 0, 1e9)
    return () => meshes.forEach((m) => { g.remove(m); m.dispose() })
  }, [meshes, last])

  useFrame(({ camera }) => {
    if (camera.position.distanceTo(last) < 5) return
    last.copy(camera.position)
    let n = 0
    const cx = Math.floor(last.x / GRID), cz = Math.floor(last.z / GRID)
    const reach = Math.ceil(radius / GRID)
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        for (const it of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
          if (Math.hypot(it.x - last.x, it.z - last.z) > radius || n >= cap) continue
          for (const m of meshes) {
            m.setMatrixAt(n, it.matrix)
            if (it.color && m.instanceColor) m.setColorAt(n, it.color)
          }
          n++
        }
      }
    }
    for (const m of meshes) {
      m.count = n
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
  })

  return <group ref={group} visible={visible} />
}
