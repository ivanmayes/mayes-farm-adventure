import { Suspense, useMemo } from 'react'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout, type Building } from '../world/layout'
import { makeBoardTexture, makeCorrugatedTexture } from '../world/textures'
import { BuildingModel, HayBarn, SHEDS_URL, Workshop } from './BigBuildings'
import { LodgeHouse } from './LodgeHouse'

/**
 * Placeholder buildings made from primitives. Each kind is its own small
 * component so it can later be swapped for a GLB modelled from photos of the
 * real buildings.
 */

const mats = () => {
  const board = makeBoardTexture()
  board.repeat.set(3, 1)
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

/**
 * The dark board pole shed by the drive (Ivan's photos, farm-refs/driveway-gravel; aerial):
 * stained board walls on three sides, open to the south, a low single-slope metal roof.
 */
function PoleShed({ m }: { m: Mats }) {
  const W = 10, D = 6, H = 3.6
  const dark = useMemo(() => {
    const t = makeBoardTexture('#5e4836')
    t.repeat.set(4, 1)
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 })
  }, [])
  return (
    <group>
      <mesh position={[0, H / 2 - 0.2, -D / 2 + 0.08]} material={dark} castShadow receiveShadow>
        <boxGeometry args={[W, H - 0.4, 0.16]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (W / 2 - 0.08), H / 2, 0]} material={dark} castShadow receiveShadow>
          <boxGeometry args={[0.16, H, D]} />
        </mesh>
      ))}
      {/* Posts along the open front. */}
      {[-W / 2 + 0.1, -W / 6, W / 6, W / 2 - 0.1].map((x) => (
        <mesh key={x} position={[x, (H + 0.3) / 2, D / 2 - 0.1]} material={m.wood} castShadow>
          <boxGeometry args={[0.2, H + 0.3, 0.2]} />
        </mesh>
      ))}
      <mesh position={[0, H + 0.25, D / 2 - 0.1]} material={dark}>
        <boxGeometry args={[W, 0.3, 0.2]} />
      </mesh>
      {/* Roof sloping down to the back. */}
      <mesh position={[0, H + 0.25, 0.1]} rotation-x={-0.1} material={m.barnRoof} castShadow receiveShadow>
        <boxGeometry args={[W + 0.6, 0.08, D + 0.9]} />
      </mesh>
      {/* Dirt floor, darker inside. */}
      <mesh position={[0, 0.12, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[W - 0.3, D - 0.3]} />
        <meshStandardMaterial color="#5a4a3a" roughness={1} />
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

/**
 * How far out groundUnder looks. The real-size buildings (lodge, hay barn, workshop, sheds) sit on level
 * pads (world/pads.ts), so sampling inside the pad finds the pad and not the lower slope beyond it,
 * which would sink their floors under the ground.
 */
const GROUND_RADIUS: Partial<Record<Building['kind'], number>> = { farmhouse: 8, hayBarn: 6, workshop: 6, shed: 5, poleShed: 3 }
export const groundRadius = (b: Building) => GROUND_RADIUS[b.kind] ?? footprint[b.kind]

/** Lowest ground under the footprint, so buildings never float. */
export function groundUnder(hm: Heightmap, b: Building, radius: number) {
  let min = Infinity
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
    min = Math.min(min, sampleHeight(hm, b.position[0] + Math.cos(a) * radius, b.position[1] + Math.sin(a) * radius))
  }
  return Math.min(min, sampleHeight(hm, b.position[0], b.position[1]))
}

/** Half-size of each kind's pad and foundation skirt, / 1.3 (the lodge: its real size, wing and porch included). */
export const footprint: Record<Building['kind'], number> = { barn: 12, farmhouse: 18.5, silo: 3, shed: 14, grainBin: 5, coop: 2, poleShed: 6, hayBarn: 11.5, workshop: 11.5 }

/** Wall size of each model, [width (local x), length (local z)]. */
const MODEL_SIZE: Partial<Record<Building['kind'], [number, number]>> = { barn: [14, 26], shed: [16, 30], coop: [3, 4] }

/** Real size [width, length] of the kinds modelled in Blender at their real size, where the pad differs from footprint. */
const REAL_SIZE: Partial<Record<Building['kind'], [number, number]>> = { shed: [10.5, 29.9], poleShed: [10.5, 8] }

/** Full size of a building's level pad and foundation skirt, [local x, local z]. */
export function padSize(b: Building): [number, number] {
  const real = REAL_SIZE[b.kind]
  if (real) return b.size ?? real
  const [sx, , sz] = buildingScale(b)
  return [footprint[b.kind] * 1.3 * sx, footprint[b.kind] * 1.3 * sz]
}

/** Per-axis scale of a building: uniform `scale`, or stretched to its real `size` (height from the mean). */
export function buildingScale(b: Building): [number, number, number] {
  const model = MODEL_SIZE[b.kind]
  if (!b.size || !model) { const s = b.scale ?? 1; return [s, s, s] }
  const sx = b.size[0] / model[0], sz = b.size[1] / model[1]
  return [sx, b.scale ?? Math.sqrt(sx * sz), sz]
}

export function Buildings({ hm }: { hm: Heightmap }) {
  const m = useMemo(mats, [])
  // Roof colours from the aerial: one material per colour, shared by every roof part of that building.
  const roofs = useMemo(() => {
    const out = new Map<string, Mats>()
    for (const b of layout.buildings) {
      if (!b.roof || out.has(b.roof)) continue
      const roof = m.barnRoof.clone()
      roof.color.set(b.roof)
      out.set(b.roof, { ...m, barnRoof: roof })
    }
    return out
  }, [m])
  return (
    <group>
      {layout.buildings.map((b) => {
        const y = groundUnder(hm, b, groundRadius(b))
        const bm = (b.roof && roofs.get(b.roof)) || m
        // The hay barn, workshop and lodge house are modelled at their real size and open inside,
        // so their skirt sits just under the floor instead of poking up through it.
        if (b.kind === 'farmhouse') {
          return (
            <group key={b.id} position={[b.position[0], y, b.position[1]]} rotation={[0, b.rotation, 0]}>
              <Suspense fallback={null}>
                <LodgeHouse />
              </Suspense>
            </group>
          )
        }
        if (b.kind === 'hayBarn' || b.kind === 'workshop') {
          const Big = b.kind === 'hayBarn' ? HayBarn : Workshop
          return (
            <group key={b.id} position={[b.position[0], y, b.position[1]]} rotation={[0, b.rotation, 0]}>
              <mesh position={[0, -1.12, 0]} material={m.concrete}>
                <boxGeometry args={[footprint[b.kind] * 1.3, 2.2, footprint[b.kind] * 1.3]} />
              </mesh>
              <Big roof={bm.barnRoof} />
            </group>
          )
        }
        if (b.kind === 'shed' || b.kind === 'poleShed') {
          // Blender models at real size (scripts/blender/buildings/sheds.py), the old box as the fallback.
          const Old = b.kind === 'shed' ? MachineShed : PoleShed
          return (
            <group key={b.id} position={[b.position[0], y, b.position[1]]} rotation={[0, b.rotation, 0]}>
              <mesh position={[0, -1.12, 0]} material={m.concrete}>
                <boxGeometry args={[padSize(b)[0], 2.2, padSize(b)[1]]} />
              </mesh>
              <Suspense fallback={<group scale={buildingScale(b)}><Old m={bm} /></group>}>
                <BuildingModel url={SHEDS_URL} name={b.kind === 'shed' ? 'machine_shed' : 'pole_shed'} roof={bm.barnRoof} />
              </Suspense>
            </group>
          )
        }
        const Comp = { barn: Barn, silo: Silo, shed: MachineShed, grainBin: GrainBin, coop: Coop, poleShed: PoleShed }[b.kind]
        return (
          <group key={b.id} position={[b.position[0], y, b.position[1]]} rotation={[0, b.rotation, 0]} scale={buildingScale(b)}>
            {/* Foundation skirt hides gaps on sloped ground */}
            <mesh position={[0, -1, 0]} material={m.concrete}>
              <boxGeometry args={[footprint[b.kind] * 1.3, 2.2, footprint[b.kind] * 1.3]} />
            </mesh>
            <Comp m={bm} />
          </group>
        )
      })}
    </group>
  )
}
