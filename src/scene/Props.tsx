import { useMemo } from 'react'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import type { Vec2 } from '../world/layout'

/**
 * Small farm props, modelled in code in the same chunky, flat-shaded style as
 * the kit: galvanized stock tanks with a mineral block in each pasture, a feed
 * bin by the barn, a row of white-wrapped bales, and the mailbox at the end of
 * the driveway. Positions are placeholders until we walk the farm with photos.
 *
 * Collider sizes (for physics): stock tank r1.4 h0.65, feed bin r1.6 h5.2,
 * bale r0.75 l1.25 (lying, axis along x), mailbox post r0.05.
 */

export const PROPS: { kind: 'tank' | 'feedBin' | 'baleRow' | 'mailbox'; at: Vec2; rotation?: number; count?: number }[] = [
  { kind: 'tank', at: [142, -112] },
  { kind: 'tank', at: [-150, 554] },
  { kind: 'tank', at: [70, -465] },
  { kind: 'feedBin', at: [118, -548] },
  { kind: 'baleRow', at: [172, -604], rotation: 0.1, count: 7 },
  { kind: 'mailbox', at: [-343.3, -581.5], rotation: -1.4 },
]

const mat = {
  galv: new THREE.MeshStandardMaterial({ color: '#a9b1b4', metalness: 0.55, roughness: 0.45, flatShading: true }),
  galvDark: new THREE.MeshStandardMaterial({ color: '#7d8588', metalness: 0.5, roughness: 0.5, flatShading: true }),
  water: new THREE.MeshStandardMaterial({ color: '#35545a', metalness: 0.1, roughness: 0.15 }),
  salt: new THREE.MeshStandardMaterial({ color: '#a4533f', roughness: 0.9, flatShading: true }),
  wrap: new THREE.MeshStandardMaterial({ color: '#eef0ea', roughness: 0.35, flatShading: true }),
  wrapEnd: new THREE.MeshStandardMaterial({ color: '#dfe2da', roughness: 0.4, flatShading: true }),
  black: new THREE.MeshStandardMaterial({ color: '#25282a', roughness: 0.5, flatShading: true }),
  post: new THREE.MeshStandardMaterial({ color: '#6b5440', roughness: 0.9, flatShading: true }),
  flag: new THREE.MeshStandardMaterial({ color: '#b8322a', roughness: 0.6 }),
}

function StockTank() {
  return (
    <group>
      <mesh material={mat.galv} position-y={0.33} castShadow receiveShadow>
        <cylinderGeometry args={[1.4, 1.4, 0.66, 20, 1, true]} />
      </mesh>
      <mesh material={mat.galvDark} position-y={0.66} rotation-x={Math.PI / 2}>
        <torusGeometry args={[1.4, 0.05, 4, 24]} />
      </mesh>
      <mesh material={mat.water} position-y={0.52} rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[1.38, 24]} />
      </mesh>
      {/* Mineral block on its own, a few steps away. */}
      <mesh material={mat.salt} position={[3.2, 0.15, 1.1]} rotation-y={0.4} castShadow>
        <boxGeometry args={[0.3, 0.3, 0.3]} />
      </mesh>
    </group>
  )
}

function FeedBin() {
  return (
    <group>
      {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z], i) => (
        <mesh key={i} material={mat.galvDark} position={[x * 1.1, 0.9, z * 1.1]} castShadow>
          <boxGeometry args={[0.12, 1.8, 0.12]} />
        </mesh>
      ))}
      <mesh material={mat.galv} position-y={1.5} rotation-x={Math.PI} castShadow>
        <coneGeometry args={[1.6, 1.2, 16]} />
      </mesh>
      <mesh material={mat.galv} position-y={3.1} castShadow receiveShadow>
        <cylinderGeometry args={[1.6, 1.6, 2, 16]} />
      </mesh>
      <mesh material={mat.galvDark} position-y={4.45} castShadow>
        <coneGeometry args={[1.68, 0.7, 16]} />
      </mesh>
      {/* Ladder up the side. */}
      <mesh material={mat.galvDark} position={[1.68, 2.6, 0]}>
        <boxGeometry args={[0.05, 3.6, 0.4]} />
      </mesh>
    </group>
  )
}

function Bale() {
  return (
    <group rotation-z={Math.PI / 2}>
      <mesh material={mat.wrap} castShadow receiveShadow>
        <cylinderGeometry args={[0.75, 0.75, 1.25, 14, 1, true]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={mat.wrapEnd} position-y={s * 0.625} rotation-x={(s * Math.PI) / 2}>
          <circleGeometry args={[0.75, 14]} />
        </mesh>
      ))}
    </group>
  )
}

function Mailbox() {
  return (
    <group>
      <mesh material={mat.post} position-y={0.55}>
        <boxGeometry args={[0.1, 1.1, 0.1]} />
      </mesh>
      <mesh material={mat.black} position-y={1.2} rotation-z={Math.PI / 2} castShadow>
        <cylinderGeometry args={[0.13, 0.13, 0.5, 10, 1, false, 0, Math.PI]} />
      </mesh>
      <mesh material={mat.black} position-y={1.135}>
        <boxGeometry args={[0.5, 0.13, 0.26]} />
      </mesh>
      <mesh material={mat.flag} position={[0.1, 1.32, 0.14]}>
        <boxGeometry args={[0.03, 0.18, 0.02]} />
      </mesh>
    </group>
  )
}

/** Where each prop sits (bale rows expanded into single bales). Physics uses it for colliders. */
export function propPlacements(hm: Heightmap) {
  return PROPS.flatMap((p) => {
    const rot = p.rotation ?? 0
    if (p.kind === 'baleRow') {
      // A row of bales lying end to end along the rotation direction.
      return Array.from({ length: p.count ?? 5 }, (_, i) => {
        const x = p.at[0] + Math.cos(rot) * i * 1.35, z = p.at[1] - Math.sin(rot) * i * 1.35
        return { kind: p.kind, x, z, y: sampleHeight(hm, x, z) + 0.72, rot }
      })
    }
    return [{ kind: p.kind, x: p.at[0], z: p.at[1], y: sampleHeight(hm, p.at[0], p.at[1]) - 0.03, rot }]
  })
}

export function Props({ hm }: { hm: Heightmap }) {
  const items = useMemo(() => propPlacements(hm), [hm])
  return (
    <group>
      {items.map((it, i) => (
        <group key={i} position={[it.x, it.y, it.z]} rotation-y={it.rot}>
          {it.kind === 'tank' && <StockTank />}
          {it.kind === 'feedBin' && <FeedBin />}
          {it.kind === 'baleRow' && <Bale />}
          {it.kind === 'mailbox' && <Mailbox />}
        </group>
      ))}
    </group>
  )
}
