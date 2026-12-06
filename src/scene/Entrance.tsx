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
export const ENTRANCE = { at: [-333, -587] as Vec2, roadAngle: 0.12, halfSpan: 3.8, height: 5.6 }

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
    // Spindles between the rails, and a pair of knee braces.
    for (let x = -S + 0.45; x < S - 0.3; x += 0.45) parts.push(pipe(V(x, H - 0.85), V(x, H), 0.025))
    parts.push(pipe(V(-S, H - 2.0), V(-S + 1.2, H - 0.85), 0.05), pipe(V(S, H - 2.0), V(S - 1.2, H - 0.85), 0.05))
    const geometry = mergeGeometries(parts.map((g) => g.toNonIndexed()))
    parts.forEach((g) => g.dispose())
    const mid: Vec2 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2]
    // Local x points from p0 to p1.
    const across = Math.atan2(p1[1] - p0[1], p1[0] - p0[0])
    return { geometry, position: [mid[0], base, mid[1]] as [number, number, number], rotation: -across }
  }, [hm])

  return <mesh geometry={geometry} material={steel} position={position} rotation-y={rotation} castShadow receiveShadow />
}
