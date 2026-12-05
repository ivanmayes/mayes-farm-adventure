import { useMemo } from 'react'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout, type Building } from '../world/layout'
import { makeBoardTexture, makeCorrugatedTexture, makeSidingTexture } from '../world/textures'

/**
 * Placeholder buildings made from primitives. Each kind is its own small
 * component so it can later be swapped for a GLB modelled from photos of the
 * real buildings.
 */

const mats = () => {
  const board = makeBoardTexture()
  board.repeat.set(3, 1)
  const siding = makeSidingTexture()
  siding.repeat.set(2, 2)
  const metal = makeCorrugatedTexture()
  metal.repeat.set(6, 1)
  const binMetal = makeCorrugatedTexture('#c9ced3')
  binMetal.wrapS = binMetal.wrapT = THREE.RepeatWrapping
  binMetal.repeat.set(1, 8)
  binMetal.rotation = Math.PI / 2
  return {
    barnWall: new THREE.MeshStandardMaterial({ map: board, roughness: 0.85 }),
    barnRoof: new THREE.MeshStandardMaterial({ color: '#4a4f55', roughness: 0.6, metalness: 0.3 }),
    trim: new THREE.MeshStandardMaterial({ color: '#f3f0e8', roughness: 0.7 }),
    houseWall: new THREE.MeshStandardMaterial({ map: siding, roughness: 0.8 }),
    shingles: new THREE.MeshStandardMaterial({ color: '#3a3532', roughness: 0.95 }),
    window: new THREE.MeshStandardMaterial({ color: '#2b3a48', roughness: 0.15, metalness: 0.4 }),
    brick: new THREE.MeshStandardMaterial({ color: '#8a4a3a', roughness: 0.9 }),
    concrete: new THREE.MeshStandardMaterial({ color: '#c4c0b6', roughness: 0.9 }),
    silo: new THREE.MeshStandardMaterial({ color: '#d8d4ca', roughness: 0.8 }),
    siloCap: new THREE.MeshStandardMaterial({ color: '#8d9399', roughness: 0.4, metalness: 0.6 }),
    metalWall: new THREE.MeshStandardMaterial({ map: metal, roughness: 0.5, metalness: 0.5 }),
    binWall: new THREE.MeshStandardMaterial({ map: binMetal, roughness: 0.35, metalness: 0.7 }),
    dark: new THREE.MeshStandardMaterial({ color: '#1e1b18', roughness: 1 }),
    wood: new THREE.MeshStandardMaterial({ color: '#8a6a48', roughness: 0.9 }),
  }
}
type Mats = ReturnType<typeof mats>

/** A prism with a gable roof profile, extruded along z. */
function gableRoof(width: number, rise: number, length: number, overhang = 0.6) {
  const s = new THREE.Shape()
  const w = width / 2 + overhang
  s.moveTo(-w, 0)
  s.lineTo(0, rise)
  s.lineTo(w, 0)
  s.lineTo(w, -0.25)
  s.lineTo(0, rise - 0.25)
  s.lineTo(-w, -0.25)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: length + overhang * 2, bevelEnabled: false })
  g.translate(0, 0, -(length + overhang * 2) / 2)
  return g
}

/** Classic gambrel (barn) outline used for both end walls and the roof. */
function gambrelShape(width: number, wallH: number, roofH: number) {
  const w = width / 2
  const s = new THREE.Shape()
  s.moveTo(-w, 0)
  s.lineTo(w, 0)
  s.lineTo(w, wallH)
  s.lineTo(w * 0.62, wallH + roofH * 0.62)
  s.lineTo(0, wallH + roofH)
  s.lineTo(-w * 0.62, wallH + roofH * 0.62)
  s.lineTo(-w, wallH)
  s.closePath()
  return s
}

function Barn({ m }: { m: Mats }) {
  const W = 14, L = 26, WALL = 6, ROOF = 6.5
  const body = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(gambrelShape(W, WALL, ROOF), { depth: L, bevelEnabled: false })
    g.translate(0, 0, -L / 2)
    return g
  }, [])
  const roof = useMemo(() => {
    // Slightly larger gambrel shell, hollowed by only using the upper outline.
    const w = W / 2 + 0.5
    const s = new THREE.Shape()
    s.moveTo(-w, WALL - 0.2)
    s.lineTo(-w * 0.62, WALL + ROOF * 0.62 + 0.2)
    s.lineTo(0, WALL + ROOF + 0.35)
    s.lineTo(w * 0.62, WALL + ROOF * 0.62 + 0.2)
    s.lineTo(w, WALL - 0.2)
    s.lineTo(w - 0.3, WALL - 0.2)
    s.lineTo(w * 0.62 - 0.2, WALL + ROOF * 0.62)
    s.lineTo(0, WALL + ROOF + 0.05)
    s.lineTo(-w * 0.62 + 0.2, WALL + ROOF * 0.62)
    s.lineTo(-w + 0.3, WALL - 0.2)
    s.closePath()
    const g = new THREE.ExtrudeGeometry(s, { depth: L + 1.2, bevelEnabled: false })
    g.translate(0, 0, -(L + 1.2) / 2)
    return g
  }, [])
  return (
    <group>
      <mesh geometry={body} material={m.barnWall} castShadow receiveShadow />
      <mesh geometry={roof} material={m.barnRoof} castShadow />
      {/* Big sliding doors with white X-bracing on both gable ends */}
      {[1, -1].map((side) => (
        <group key={side} position={[0, 0, (side * L) / 2 + side * 0.06]} rotation={[0, side === 1 ? 0 : Math.PI, 0]}>
          <mesh position={[0, 2.4, 0]} material={m.barnWall}>
            <boxGeometry args={[5, 4.8, 0.12]} />
          </mesh>
          <mesh position={[0, 2.4, 0.08]} material={m.trim}>
            <boxGeometry args={[5.2, 0.25, 0.05]} />
          </mesh>
          <mesh position={[0, 4.85, 0.08]} material={m.trim}>
            <boxGeometry args={[5.2, 0.25, 0.05]} />
          </mesh>
          <mesh position={[0, 2.4, 0.09]} rotation={[0, 0, Math.atan2(4.8, 5)]} material={m.trim}>
            <boxGeometry args={[6.9, 0.22, 0.04]} />
          </mesh>
          <mesh position={[0, 2.4, 0.09]} rotation={[0, 0, -Math.atan2(4.8, 5)]} material={m.trim}>
            <boxGeometry args={[6.9, 0.22, 0.04]} />
          </mesh>
          {/* Hay loft door */}
          <mesh position={[0, WALL + 2, 0.05]} material={m.trim}>
            <boxGeometry args={[2.4, 2.4, 0.08]} />
          </mesh>
          <mesh position={[0, WALL + 2, 0.1]} material={m.dark}>
            <boxGeometry args={[2, 2, 0.04]} />
          </mesh>
        </group>
      ))}
      {/* Cupola */}
      <group position={[0, WALL + ROOF + 0.3, 0]}>
        <mesh position={[0, 0.8, 0]} material={m.trim} castShadow>
          <boxGeometry args={[1.6, 1.6, 1.6]} />
        </mesh>
        <mesh position={[0, 1.6, 0]} geometry={useMemo(() => gableRoof(1.6, 0.9, 1.6, 0.2), [])} material={m.barnRoof} />
      </group>
    </group>
  )
}

function Farmhouse({ m }: { m: Mats }) {
  const W = 9, L = 13, H = 6.4
  const roof = useMemo(() => gableRoof(W, 3.4, L), [])
  const porchRoof = useMemo(() => gableRoof(3, 0.6, L - 2, 0.2), [])
  const windows: [number, number, number, number][] = []
  for (const y of [1.7, 4.8]) for (const z of [-4.2, -1.4, 1.4, 4.2]) windows.push([W / 2 + 0.03, y, z, Math.PI / 2])
  for (const y of [1.7, 4.8]) for (const z of [-4.2, 0, 4.2]) windows.push([-W / 2 - 0.03, y, z, -Math.PI / 2])
  return (
    <group>
      <mesh position={[0, -0.6, 0]} material={m.concrete} receiveShadow>
        <boxGeometry args={[W + 0.4, 1.6, L + 0.4]} />
      </mesh>
      <mesh position={[0, H / 2 + 0.2, 0]} material={m.houseWall} castShadow receiveShadow>
        <boxGeometry args={[W, H, L]} />
      </mesh>
      <mesh position={[0, H + 0.2, 0]} geometry={roof} material={m.shingles} castShadow />
      {/* Gable end fill */}
      {[1, -1].map((s) => (
        <mesh key={s} position={[0, H + 0.2, (s * L) / 2]} rotation={[0, s === 1 ? 0 : Math.PI, 0]} material={m.houseWall}>
          <shapeGeometry args={[new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(0, 3.3)])]} />
        </mesh>
      ))}
      {windows.map(([x, y, z, r], i) => (
        <group key={i} position={[x, y, z]} rotation={[0, r, 0]}>
          <mesh material={m.trim}>
            <boxGeometry args={[1.3, 1.8, 0.06]} />
          </mesh>
          <mesh position={[0, 0, 0.04]} material={m.window}>
            <boxGeometry args={[1.05, 1.55, 0.03]} />
          </mesh>
        </group>
      ))}
      {/* Front porch on +x side */}
      <group position={[W / 2 + 1.6, 0, 0]}>
        <mesh position={[0, 0.25, 0]} material={m.wood} receiveShadow>
          <boxGeometry args={[3.2, 0.3, L - 2]} />
        </mesh>
        {[-4.8, -1.6, 1.6, 4.8].map((z) => (
          <mesh key={z} position={[1.4, 1.65, z]} material={m.trim} castShadow>
            <boxGeometry args={[0.2, 2.8, 0.2]} />
          </mesh>
        ))}
        <mesh position={[0, 3.1, 0]} rotation={[0, 0, 0]} geometry={porchRoof} material={m.shingles} castShadow />
        <mesh position={[-1.55, 1.4, 0]} material={m.trim}>
          <boxGeometry args={[0.05, 2.4, 1.2]} />
        </mesh>
      </group>
      <mesh position={[-2.5, H + 2.6, -L / 2 + 2]} material={m.brick} castShadow>
        <boxGeometry args={[1, 3.4, 1]} />
      </mesh>
    </group>
  )
}

function Silo({ m }: { m: Mats }) {
  return (
    <group>
      <mesh position={[0, 9, 0]} material={m.silo} castShadow receiveShadow>
        <cylinderGeometry args={[3, 3, 18, 24]} />
      </mesh>
      <mesh position={[0, 18, 0]} material={m.siloCap} castShadow>
        <sphereGeometry args={[3.05, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} position={[0, 1.5 + i * 2.2, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.siloCap}>
          <torusGeometry args={[3.02, 0.06, 4, 24]} />
        </mesh>
      ))}
    </group>
  )
}

function GrainBin({ m }: { m: Mats }) {
  return (
    <group>
      <mesh position={[0, 0.15, 0]} material={m.concrete} receiveShadow>
        <cylinderGeometry args={[5.6, 5.6, 0.5, 28]} />
      </mesh>
      <mesh position={[0, 4.4, 0]} material={m.binWall} castShadow receiveShadow>
        <cylinderGeometry args={[5.2, 5.2, 8, 28, 1, true]} />
      </mesh>
      <mesh position={[0, 10, 0]} material={m.siloCap} castShadow>
        <coneGeometry args={[5.4, 3.2, 28]} />
      </mesh>
    </group>
  )
}

function MachineShed({ m }: { m: Mats }) {
  const W = 16, L = 30, H = 5.5
  const roof = useMemo(() => gableRoof(W, 2.2, L, 0.5), [])
  return (
    <group>
      <mesh position={[0, H / 2, 0]} material={m.metalWall} castShadow receiveShadow>
        <boxGeometry args={[W, H, L]} />
      </mesh>
      <mesh position={[0, H, 0]} geometry={roof} material={m.barnRoof} castShadow />
      <mesh position={[W / 2 + 0.02, 2.4, -4]} rotation={[0, Math.PI / 2, 0]} material={m.dark}>
        <planeGeometry args={[12, 4.6]} />
      </mesh>
    </group>
  )
}

function Coop({ m }: { m: Mats }) {
  const roof = useMemo(() => gableRoof(3, 1.2, 4, 0.25), [])
  return (
    <group>
      <mesh position={[0, 1.1, 0]} material={m.barnWall} castShadow>
        <boxGeometry args={[3, 2.2, 4]} />
      </mesh>
      <mesh position={[0, 2.2, 0]} geometry={roof} material={m.barnRoof} castShadow />
    </group>
  )
}

/** Lowest ground under the footprint, so buildings never float. */
export function groundUnder(hm: Heightmap, b: Building, radius: number) {
  let min = Infinity
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
    min = Math.min(min, sampleHeight(hm, b.position[0] + Math.cos(a) * radius, b.position[1] + Math.sin(a) * radius))
  }
  return Math.min(min, sampleHeight(hm, b.position[0], b.position[1]))
}

export const footprint: Record<Building['kind'], number> = { barn: 12, farmhouse: 7, silo: 3, shed: 14, grainBin: 5, coop: 2 }

export function Buildings({ hm }: { hm: Heightmap }) {
  const m = useMemo(mats, [])
  return (
    <group>
      {layout.buildings.map((b) => {
        const y = groundUnder(hm, b, footprint[b.kind])
        const Comp = { barn: Barn, farmhouse: Farmhouse, silo: Silo, shed: MachineShed, grainBin: GrainBin, coop: Coop }[b.kind]
        return (
          <group key={b.id} position={[b.position[0], y, b.position[1]]} rotation={[0, b.rotation, 0]} scale={b.scale ?? 1}>
            {/* Foundation skirt hides gaps on sloped ground */}
            <mesh position={[0, -1, 0]} material={m.concrete}>
              <boxGeometry args={[footprint[b.kind] * 1.3, 2.2, footprint[b.kind] * 1.3]} />
            </mesh>
            <Comp m={m} />
          </group>
        )
      })}
    </group>
  )
}
