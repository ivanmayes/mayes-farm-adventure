import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import type { Vec2 } from '../world/layout'

/**
 * The ranch entrance: a tall welded pipe arch over the driveway's cattle guard
 * where the drive leaves the county road. Two big pipe posts, a double top rail
 * with spindles between, and knee braces in the corners, in rusty dark steel.
 */

/** Centre of the arch (over the driveway cattle guard) and the drive's direction, atan2(dz, dx). */
export const ENTRANCE = { at: [-333, -587] as Vec2, roadAngle: 0.12, halfSpan: 4.2, height: 6.4 }

/** The two post positions (also used for colliders). */
export function entrancePosts(): Vec2[] {
  const { at, roadAngle, halfSpan } = ENTRANCE
  // Across the drive: perpendicular to its direction.
  const px = -Math.sin(roadAngle), pz = Math.cos(roadAngle)
  return [
    [at[0] + px * halfSpan, at[1] + pz * halfSpan],
    [at[0] - px * halfSpan, at[1] - pz * halfSpan],
  ]
}

const steel = new THREE.MeshStandardMaterial({ color: '#3a2b22', roughness: 0.55, metalness: 0.55 })

/** A pipe from a to b (local space). */
function pipe(a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const len = a.distanceTo(b)
  const g = new THREE.CylinderGeometry(r, r, len, 10, 1)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
  g.applyQuaternion(q)
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
  return g
}

export function Entrance({ hm }: { hm: Heightmap }) {
  const { geometry, position, rotation } = useMemo(() => {
    const [p0, p1] = entrancePosts()
    const y0 = sampleHeight(hm, p0[0], p0[1]), y1 = sampleHeight(hm, p1[0], p1[1])
    const base = Math.min(y0, y1)
    const H = ENTRANCE.height, S = ENTRANCE.halfSpan
    const V = (x: number, y: number) => new THREE.Vector3(x, y, 0)
    // Local frame: x across the drive (post to post), y up. Posts sink to each one's own ground.
    const parts: THREE.BufferGeometry[] = [
      pipe(V(-S, y0 - base - 0.5), V(-S, H + 0.35), 0.17),
      pipe(V(S, y1 - base - 0.5), V(S, H + 0.35), 0.17),
      // Post caps.
      pipe(V(-S, H + 0.35), V(-S, H + 0.42), 0.21),
      pipe(V(S, H + 0.35), V(S, H + 0.42), 0.21),
      // Top rails, overhanging the posts a little.
      pipe(V(-S - 0.5, H), V(S + 0.5, H), 0.09),
      pipe(V(-S, H - 0.85), V(S, H - 0.85), 0.07),
    ]
    // A cut-steel plate hung under the top rail on two short chains, spindles either side of it,
    // and a pair of knee braces.
    const plateW = S * 1.05
    parts.push(new THREE.BoxGeometry(plateW, 0.55, 0.04).translate(0, H - 0.5, 0))
    for (const x of [-plateW / 2 + 0.25, plateW / 2 - 0.25]) parts.push(pipe(V(x, H - 0.22), V(x, H), 0.012))
    for (let x = -S + 0.45; x < S - 0.3; x += 0.45) if (Math.abs(x) > plateW / 2 + 0.1) parts.push(pipe(V(x, H - 0.85), V(x, H), 0.025))
    parts.push(pipe(V(-S, H - 2.2), V(-S + 1.4, H - 0.85), 0.05), pipe(V(S, H - 2.2), V(S - 1.4, H - 0.85), 0.05))
    // Pipe-rail wings angling out from each post toward the road, where the roadside fence takes over.
    for (const [sx, gy] of [[-1, y0 - base], [1, y1 - base]] as const) {
      const a = V(sx * S, gy), b = new THREE.Vector3(sx * (S + 3.2), gy, 2.2)
      parts.push(pipe(new THREE.Vector3(b.x, gy - 0.3, b.z), new THREE.Vector3(b.x, gy + 1.5, b.z), 0.07))
      for (const h of [0.55, 1.05, 1.45]) parts.push(pipe(a.clone().setY(gy + h), b.clone().setY(gy + h), 0.035))
    }
    const geometry = mergeGeometries(parts.map((g) => g.toNonIndexed()))
    parts.forEach((g) => g.dispose())
    const mid: Vec2 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]
    // Local x points from p0 to p1.
    const across = Math.atan2(p1[1] - p0[1], p1[0] - p0[0])
    return { geometry, position: [mid[0], base, mid[1]] as [number, number, number], rotation: -across }
  }, [hm])

  return <mesh geometry={geometry} material={steel} position={position} rotation-y={rotation} castShadow receiveShadow />
}
