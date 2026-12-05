import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, sampleTreeCover, slopeDegrees } from '../terrain/heightmap'
import { CREEK_TREE_FLOW, layout, type Vec2 } from '../world/layout'
import { distToPolyline, distToSegment, mulberry32, pointInPolygon } from '../world/geometry'
import { BLUFF_START } from './Terrain'

interface TreeSpot {
  x: number
  z: number
  y: number
  scale: number
  conifer: boolean
  tint: number
}

/** Grid spacing for forest scatter, meters. */
const SPACING = 7.5

/**
 * Where every tree goes. With the aerial photo, trees follow the real canopy
 * (trees.bin). Without it, everything outside the property is forest and the
 * farm gets trees along creeks and hedgerows. Deterministic between loads.
 */
function scatterTrees(hm: Heightmap): TreeSpot[] {
  const rand = mulberry32(2024)
  const spots: TreeSpot[] = []
  const { sizeX, sizeZ } = hm.meta
  const creekSegs: [Vec2, Vec2][] = []
  for (const c of layout.creeks) {
    for (let i = 0; i < c.points.length - 1; i++) if (c.flow[i] >= CREEK_TREE_FLOW) creekSegs.push([c.points[i], c.points[i + 1]])
  }
  const nearCreek = (p: Vec2, d: number) =>
    creekSegs.some(([a, b]) => {
      if (Math.min(a[0], b[0]) - d > p[0] || Math.max(a[0], b[0]) + d < p[0]) return false
      if (Math.min(a[1], b[1]) - d > p[1] || Math.max(a[1], b[1]) + d < p[1]) return false
      return distToSegment(p, a, b).dist < d
    })

  const blocked = (p: Vec2) => {
    if (layout.paths.some((path) => distToPolyline(p, path.points) < path.width / 2 + 2.5)) return true
    if (layout.ponds.some((pd) => Math.hypot((p[0] - pd.center[0]) / pd.radius[0], (p[1] - pd.center[1]) / pd.radius[1]) < 1.3)) return true
    if (layout.buildings.some((b) => Math.hypot(p[0] - b.position[0], p[1] - b.position[1]) < 22)) return true
    if (nearCreek(p, 5)) return true // keep the channel itself open
    return false
  }
  const add = (x: number, z: number, conifer: boolean, scale: number) => {
    spots.push({ x, z, y: sampleHeight(hm, x, z), scale, conifer, tint: rand() })
  }

  for (let gz = -sizeZ / 2; gz < sizeZ / 2; gz += SPACING) {
    for (let gx = -sizeX / 2; gx < sizeX / 2; gx += SPACING) {
      const p: Vec2 = [gx + (rand() - 0.5) * SPACING * 0.9, gz + (rand() - 0.5) * SPACING * 0.9]
      let cover = sampleTreeCover(hm, p[0], p[1])
      if (cover === undefined) {
        const inside = pointInPolygon(p, layout.boundary)
        // Inside the farm: creek-side woods, plus clumps of shade trees in the pastures.
        const clump = Math.max(0, Math.sin(p[0] * 0.031 + Math.sin(p[1] * 0.017) * 3) * Math.sin(p[1] * 0.027 + Math.cos(p[0] * 0.013) * 2))
        cover = inside ? (nearCreek(p, 22) ? 0.55 : 0.012 + (clump > 0.8 ? 0.5 : 0)) : 0.92
      } else {
        cover = Math.min(1, Math.max(0, (cover - 0.25) / 0.5))
      }
      // Bluff faces stay bare so the rock lines read from the valley.
      const slope = slopeDegrees(hm, p[0], p[1])
      if (slope > BLUFF_START - 5) continue
      if (slope > BLUFF_START - 10) cover *= 0.3
      if (rand() > cover || blocked(p)) continue
      // Ozark hardwoods (oak/hickory) with scattered cedars.
      add(p[0], p[1], rand() < 0.12, 0.75 + rand() * 0.55)
    }
  }

  for (const line of layout.treeLines) {
    for (let i = 0; i < line.points.length - 1; i++) {
      const [a, b] = [line.points[i], line.points[i + 1]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      for (let d = 0; d < len; d += line.spacing) {
        const t = d / len
        const x = a[0] + (b[0] - a[0]) * t + (rand() - 0.5) * 3
        const z = a[1] + (b[1] - a[1]) * t + (rand() - 0.5) * 3
        if (!blocked([x, z])) add(x, z, rand() < 0.2, 0.85 + rand() * 0.4)
      }
    }
  }
  return spots
}

const CHUNK = 300 // meters; each chunk is culled on its own
const LOD_NEAR = 450 // meters; closer chunks get rounder canopies

function InstancedPart({
  matrices,
  colors,
  geometry,
  castShadow = true,
}: {
  matrices: THREE.Matrix4[]
  colors?: THREE.Color[]
  geometry: THREE.BufferGeometry
  castShadow?: boolean
}) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m))
    colors?.forEach((c, i) => mesh.setColorAt(i, c))
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [matrices, colors])
  if (!matrices.length) return null
  return (
    <instancedMesh ref={ref} args={[geometry, undefined, matrices.length]} castShadow={castShadow} receiveShadow>
      <meshStandardMaterial color={colors ? '#ffffff' : '#5a4330'} roughness={0.9} flatShading />
    </instancedMesh>
  )
}

interface ChunkData {
  center: THREE.Vector3
  trunks: THREE.Matrix4[]
  leafy: THREE.Matrix4[]
  leafyColors: THREE.Color[]
  cedars: THREE.Matrix4[]
  cedarColors: THREE.Color[]
}

const geos = {
  trunk: new THREE.CylinderGeometry(0.35, 0.5, 1, 5),
  leafNear: new THREE.IcosahedronGeometry(1, 1),
  leafFar: new THREE.IcosahedronGeometry(1, 0),
  cedar: new THREE.ConeGeometry(1, 1, 6),
}

/** One chunk of forest: full detail when close, simple canopies only when far. */
function Chunk({ data }: { data: ChunkData }) {
  const near = useRef<THREE.Group>(null)
  const far = useRef<THREE.Group>(null)
  useFrame(({ camera }) => {
    const close = camera.position.distanceTo(data.center) < LOD_NEAR
    if (near.current) near.current.visible = close
    if (far.current) far.current.visible = !close
  })
  return (
    <>
      <group ref={near}>
        <InstancedPart matrices={data.trunks} geometry={geos.trunk} castShadow={false} />
        <InstancedPart matrices={data.leafy} colors={data.leafyColors} geometry={geos.leafNear} />
        <InstancedPart matrices={data.cedars} colors={data.cedarColors} geometry={geos.cedar} />
      </group>
      <group ref={far} visible={false}>
        <InstancedPart matrices={data.leafy} colors={data.leafyColors} geometry={geos.leafFar} castShadow={false} />
        <InstancedPart matrices={data.cedars} colors={data.cedarColors} geometry={geos.cedar} castShadow={false} />
      </group>
    </>
  )
}

export function Trees({ hm }: { hm: Heightmap }) {
  const chunks = useMemo(() => {
    const spots = scatterTrees(hm)
    const byKey = new Map<string, ChunkData>()
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    // December in the Ozarks: oaks hold russet leaves, the rest are olive/grey-green.
    const leafA = new THREE.Color('#5b7330'), leafB = new THREE.Color('#7a6a3a'), leafC = new THREE.Color('#455f28')
    const cedarA = new THREE.Color('#2f4f2c'), cedarB = new THREE.Color('#3b5a30')

    for (const t of spots) {
      const cx = Math.floor(t.x / CHUNK), cz = Math.floor(t.z / CHUNK)
      const key = `${cx},${cz}`
      let ch = byKey.get(key)
      if (!ch) {
        const x = (cx + 0.5) * CHUNK, z = (cz + 0.5) * CHUNK
        ch = { center: new THREE.Vector3(x, sampleHeight(hm, x, z), z), trunks: [], leafy: [], leafyColors: [], cedars: [], cedarColors: [] }
        byKey.set(key, ch)
      }
      const s = t.scale
      q.setFromAxisAngle(up, t.tint * Math.PI * 2)
      if (t.conifer) {
        ch.trunks.push(m.compose(new THREE.Vector3(t.x, t.y + 1.5 * s, t.z), q, new THREE.Vector3(0.4 * s, 3 * s, 0.4 * s)).clone())
        ch.cedars.push(m.compose(new THREE.Vector3(t.x, t.y + 6 * s, t.z), q, new THREE.Vector3(2.4 * s, 9 * s, 2.4 * s)).clone())
        ch.cedarColors.push(cedarA.clone().lerp(cedarB, t.tint))
      } else {
        ch.trunks.push(m.compose(new THREE.Vector3(t.x, t.y + 3.5 * s, t.z), q, new THREE.Vector3(0.6 * s, 7 * s, 0.6 * s)).clone())
        const w = (4.6 + t.tint * 1.6) * s
        ch.leafy.push(m.compose(new THREE.Vector3(t.x, t.y + 10 * s, t.z), q, new THREE.Vector3(w, w * 0.85, w)).clone())
        ch.leafyColors.push(t.tint < 0.5 ? leafA.clone().lerp(leafB, t.tint * 2) : leafA.clone().lerp(leafC, (t.tint - 0.5) * 2))
      }
    }
    return [...byKey.entries()]
  }, [hm])

  return (
    <group>
      {chunks.map(([key, data]) => (
        <Chunk key={key} data={data} />
      ))}
    </group>
  )
}
