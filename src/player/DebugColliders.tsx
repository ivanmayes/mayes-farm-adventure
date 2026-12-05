import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import { player } from './motor'

const RADIUS = 35 // meters around the character
const MAX = 400

/**
 * Debug view: wireframes of the colliders near the character (trees, rocks,
 * buildings, bales). The terrain heightfield is left out; it is the ground you see.
 */
export function DebugColliders() {
  const { world, rapier } = useRapier()
  const group = useRef<THREE.Group>(null)
  const timer = useRef(1)
  const mats = useMemo(() => ({
    box: new THREE.MeshBasicMaterial({ color: '#ff5a36', wireframe: true }),
    round: new THREE.MeshBasicMaterial({ color: '#3ad1ff', wireframe: true }),
  }), [])
  const geos = useMemo(() => ({
    box: new THREE.BoxGeometry(2, 2, 2),
    cyl: new THREE.CylinderGeometry(1, 1, 2, 10, 1),
    ball: new THREE.SphereGeometry(1, 10, 6),
  }), [])

  useFrame((_, dt) => {
    timer.current += dt
    const g = group.current
    const m = player.motor
    if (!g || !m || timer.current < 0.5) return
    timer.current = 0
    g.clear()
    const T = rapier.ShapeType
    let n = 0
    world.collidersWithAabbIntersectingAabb(
      { x: m.pos.x, y: m.pos.y, z: m.pos.z },
      { x: RADIUS, y: RADIUS, z: RADIUS },
      (c) => {
        if (n++ > MAX || c.handle === m.collider.handle) return true
        const t = c.translation()
        const r = c.rotation()
        let mesh: THREE.Mesh | null = null
        switch (c.shapeType()) {
          case T.Cuboid: {
            const h = c.halfExtents()
            mesh = new THREE.Mesh(geos.box, mats.box)
            mesh.scale.set(h.x, h.y, h.z)
            break
          }
          case T.Cylinder: {
            mesh = new THREE.Mesh(geos.cyl, mats.round)
            mesh.scale.set(c.radius(), c.halfHeight(), c.radius())
            break
          }
          case T.Ball: {
            mesh = new THREE.Mesh(geos.ball, mats.round)
            mesh.scale.setScalar(c.radius())
            break
          }
        }
        if (mesh) {
          mesh.position.set(t.x, t.y, t.z)
          mesh.quaternion.set(r.x, r.y, r.z, r.w)
          g.add(mesh)
        }
        return true
      },
    )
  })

  return <group ref={group} />
}
