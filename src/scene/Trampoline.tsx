import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { TRAMPOLINES, matDip, matTop, trampolineFx, type Trampoline as Tramp } from '../world/trampolines'
import { player } from '../player/motor'

/**
 * A round backyard trampoline, modelled in code in the chunky flat-shaded
 * style of the props: galvanized frame on W legs, a padded blue edge, a black
 * mat that dips when someone lands on it, and the springs around the rim.
 */

const mat = {
  steel: new THREE.MeshStandardMaterial({ color: '#9aa3a7', metalness: 0.6, roughness: 0.4, flatShading: true }),
  pad: new THREE.MeshStandardMaterial({ color: '#2f6fd0', roughness: 0.55, flatShading: true }),
  mat: new THREE.MeshStandardMaterial({ color: '#1d1f22', roughness: 0.85, side: THREE.DoubleSide }),
  spring: new THREE.MeshStandardMaterial({ color: '#c9cfd2', metalness: 0.7, roughness: 0.3 }),
}

const RINGS = 8
const SEGS = 36

function TrampolineModel({ hm, t }: { hm: Heightmap; t: Tramp }) {
  const top = matTop(hm, t)
  const ground = top - t.height
  const R = t.radius
  const frameR = R + 0.32
  // Mat: a disc with rings of vertices so the centre can dip.
  const geo = useMemo(() => {
    const g = new THREE.CircleGeometry(R, SEGS)
    // CircleGeometry has only a centre + rim; rebuild with rings for a smooth dip.
    const pos: number[] = [], idx: number[] = []
    for (let r = 0; r <= RINGS; r++) {
      for (let s = 0; s <= SEGS; s++) {
        const a = (s / SEGS) * Math.PI * 2, rr = (r / RINGS) * R
        pos.push(Math.cos(a) * rr, 0, Math.sin(a) * rr)
      }
    }
    for (let r = 0; r < RINGS; r++) {
      for (let s = 0; s < SEGS; s++) {
        const a = r * (SEGS + 1) + s, b = a + SEGS + 1
        idx.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }
    g.setIndex(idx)
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.deleteAttribute('uv')
    g.computeVertexNormals()
    return g
  }, [R])
  const base = useMemo(() => Float32Array.from(geo.attributes.position.array), [geo])
  const lastDip = useRef(0)

  useFrame(() => {
    const m = player.motor
    const dip = m && trampolineFx.id === t.id ? matDip(trampolineFx.impact, m.time - trampolineFx.at) : 0
    if (Math.abs(dip - lastDip.current) < 1e-3) return
    lastDip.current = dip
    const p = geo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const x = base[i * 3], z = base[i * 3 + 2]
      const k = 1 - (x * x + z * z) / (R * R)
      p.setY(i, -dip * k * k)
    }
    p.needsUpdate = true
    geo.computeVertexNormals()
  })

  const legs = 6
  return (
    <group position={[t.x, 0, t.z]}>
      {/* Mat */}
      <mesh geometry={geo} material={mat.mat} position-y={top} receiveShadow />
      {/* Springs: short spokes from the mat edge to the frame. */}
      {Array.from({ length: 48 }, (_, i) => {
        const a = (i / 48) * Math.PI * 2
        const r = (R + frameR) / 2
        return (
          <mesh key={i} material={mat.spring} position={[Math.cos(a) * r, top - 0.01, Math.sin(a) * r]} rotation={[0, -a, Math.PI / 2]}>
            <cylinderGeometry args={[0.02, 0.02, frameR - R, 4]} />
          </mesh>
        )
      })}
      {/* Steel frame ring and the padded cover over the springs */}
      <mesh material={mat.steel} position-y={top - 0.02} rotation-x={Math.PI / 2} castShadow>
        <torusGeometry args={[frameR, 0.04, 6, 40]} />
      </mesh>
      <mesh material={mat.pad} position-y={top + 0.03} rotation-x={-Math.PI / 2} castShadow receiveShadow>
        <ringGeometry args={[R - 0.02, frameR + 0.08, 40]} />
      </mesh>
      <mesh material={mat.pad} position-y={top - 0.04} castShadow>
        <cylinderGeometry args={[frameR + 0.08, frameR + 0.08, 0.14, 40, 1, true]} />
      </mesh>
      {/* W legs: two uprights joined by a foot rail on the ground. */}
      {Array.from({ length: legs }, (_, i) => {
        const a = (i / legs) * Math.PI * 2
        const pts = [-0.22, 0.22].map((d) => [Math.cos(a + d / frameR) * frameR, Math.sin(a + d / frameR) * frameR] as const)
        const h = top - ground
        return (
          <group key={i}>
            {pts.map(([x, z], j) => (
              <mesh key={j} material={mat.steel} position={[x, ground + h / 2 - 0.05, z]} castShadow>
                <cylinderGeometry args={[0.035, 0.035, h + 0.1, 6]} />
              </mesh>
            ))}
            <mesh material={mat.steel} position={[Math.cos(a) * frameR, ground + 0.04, Math.sin(a) * frameR]} rotation={[0, -a, 0]}>
              <boxGeometry args={[0.08, 0.06, 0.5]} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

export function Trampolines({ hm }: { hm: Heightmap }) {
  return (
    <>
      {TRAMPOLINES.map((t) => (
        <TrampolineModel key={t.id} hm={hm} t={t} />
      ))}
    </>
  )
}
