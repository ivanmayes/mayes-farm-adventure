import { useMemo } from 'react'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout, type Building } from '../world/layout'
import { makeBoardTexture, makeCorrugatedTexture, makeSidingTexture } from '../world/textures'
import { HayBarn, Workshop } from './BigBuildings'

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

/**
 * The house, hollow so you can walk in through the porch door. Inside is the great room from
 * Ivan's photos (farm-refs/house-interior): polished concrete floor, terracotta plaster over
 * dark wood wainscoting, a stone fireplace, a loft across one end, rugs, a round pedestal table
 * with rush-seat ladder-back chairs, a leather couch and the kitchen run under the loft.
 */
const HOUSE = { W: 9, L: 13, H: 6.4, T: 0.2, doorW: 1.5, doorH: 2.5 }

const inside = {
  floor: new THREE.MeshStandardMaterial({ color: '#9a958b', roughness: 0.3, metalness: 0.05, emissive: '#2a2824', emissiveIntensity: 0.6 }),
  plaster: new THREE.MeshStandardMaterial({ color: '#a8492f', roughness: 0.95, emissive: '#3a160c', emissiveIntensity: 0.6 }),
  wainscot: new THREE.MeshStandardMaterial({ color: '#4a3323', roughness: 0.8, emissive: '#1a110a', emissiveIntensity: 0.6, flatShading: true }),
  beam: new THREE.MeshStandardMaterial({ color: '#5a3f2a', roughness: 0.85, emissive: '#1c130b', emissiveIntensity: 0.6, flatShading: true }),
  stone: new THREE.MeshStandardMaterial({ color: '#8f8678', roughness: 0.95, emissive: '#2a2620', emissiveIntensity: 0.6, flatShading: true }),
  hearth: new THREE.MeshStandardMaterial({ color: '#1b1612', roughness: 1 }),
  fire: new THREE.MeshStandardMaterial({ color: '#ff8a2a', emissive: '#ff6a10', emissiveIntensity: 1.6 }),
  wood: new THREE.MeshStandardMaterial({ color: '#7a5434', roughness: 0.6, emissive: '#22170d', emissiveIntensity: 0.6, flatShading: true }),
  cabinet: new THREE.MeshStandardMaterial({ color: '#9c7a4e', roughness: 0.7, emissive: '#2a2114', emissiveIntensity: 0.6, flatShading: true }),
  counter: new THREE.MeshStandardMaterial({ color: '#3d3a36', roughness: 0.4, emissive: '#151412', emissiveIntensity: 0.6 }),
  leather: new THREE.MeshStandardMaterial({ color: '#5b3a26', roughness: 0.55, emissive: '#1d120b', emissiveIntensity: 0.6, flatShading: true }),
  rush: new THREE.MeshStandardMaterial({ color: '#b59a62', roughness: 0.9, emissive: '#2e2716', emissiveIntensity: 0.6 }),
  rug: new THREE.MeshStandardMaterial({ color: '#7d2a24', roughness: 1, emissive: '#22100c', emissiveIntensity: 0.6 }),
  rugBorder: new THREE.MeshStandardMaterial({ color: '#283a5a', roughness: 1, emissive: '#0c1220', emissiveIntensity: 0.6 }),
  glass: new THREE.MeshStandardMaterial({ color: '#cfe3ee', roughness: 0.1, emissive: '#9fc3d8', emissiveIntensity: 0.55 }),
  rail: new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 0.7 }),
}

/** A box with the siding outside and plaster inside: one wall panel, local x along the wall, +z facing in. */
function WallPanel({ m, w, h, x, y, rot, at }: { m: Mats; w: number; h: number; x: number; y: number; rot: number; at: [number, number, number] }) {
  const { T } = HOUSE
  return (
    <group position={at} rotation-y={rot}>
      <mesh position={[x, y, 0]} material={m.houseWall} castShadow receiveShadow>
        <boxGeometry args={[w, h, T]} />
      </mesh>
      <mesh position={[x, y, T / 2 + 0.005]} material={inside.plaster}>
        <planeGeometry args={[w, h]} />
      </mesh>
    </group>
  )
}

function LadderChair({ at, rot }: { at: [number, number]; rot: number }) {
  return (
    <group position={[at[0], 0.2, at[1]]} rotation-y={rot}>
      <mesh position-y={0.46} material={inside.rush}>
        <boxGeometry args={[0.44, 0.05, 0.42]} />
      </mesh>
      {[[-0.2, -0.19], [0.2, -0.19], [-0.2, 0.19], [0.2, 0.19]].map(([x, z], i) => (
        <mesh key={i} position={[x, z < 0 ? 0.52 : 0.23, z]} material={inside.wood}>
          <boxGeometry args={[0.04, z < 0 ? 1.04 : 0.46, 0.04]} />
        </mesh>
      ))}
      {[0.7, 0.85, 1.0].map((y) => (
        <mesh key={y} position={[0, y, -0.19]} material={inside.wood}>
          <boxGeometry args={[0.4, 0.06, 0.03]} />
        </mesh>
      ))}
    </group>
  )
}

function GreatRoom() {
  const { W, L, H } = HOUSE
  const iw = W - 0.4, il = L - 0.4
  const loftZ = -L / 2 + 0.2 + 3.6 // loft covers the north end (kitchen under it)
  return (
    <group>
      {/* Floor */}
      <mesh position={[0, 0.215, 0]} rotation-x={-Math.PI / 2} material={inside.floor} receiveShadow>
        <planeGeometry args={[iw, il]} />
      </mesh>
      {/* Wainscot band all round (split at the door). */}
      <mesh position={[-iw / 2 + 0.03, 0.75, 0]} material={inside.wainscot}>
        <boxGeometry args={[0.05, 1.1, il]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[iw / 2 - 0.03, 0.75, s * (il / 4 + HOUSE.doorW / 4)]} material={inside.wainscot}>
          <boxGeometry args={[0.05, 1.1, il / 2 - HOUSE.doorW / 2]} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, 0.75, s * (il / 2 - 0.03)]} material={inside.wainscot}>
          <boxGeometry args={[iw, 1.1, 0.05]} />
        </mesh>
      ))}
      {/* Plank ceiling under the roof, so the sky never shows from inside. */}
      <mesh position={[0, H + 0.2, 0]} rotation-x={Math.PI / 2}>
        <planeGeometry args={[iw, il]} />
        <meshStandardMaterial color="#7a5a3c" roughness={0.9} emissive="#2a1c10" emissiveIntensity={0.6} />
      </mesh>
      {/* Ceiling beams under the roof. */}
      {[-4.5, -1.5, 1.5, 4.5].map((z) => (
        <mesh key={z} position={[0, H + 0.05, z]} material={inside.beam} castShadow>
          <boxGeometry args={[iw, 0.3, 0.25]} />
        </mesh>
      ))}
      <mesh position={[0, H + 0.05, 0]} material={inside.beam}>
        <boxGeometry args={[0.3, 0.3, il]} />
      </mesh>
      {/* Stone fireplace and chimney breast on the south end wall. */}
      <group position={[0, 0.2, il / 2 - 0.45]}>
        <mesh position={[0, H / 2, 0]} material={inside.stone} castShadow>
          <boxGeometry args={[2.4, H, 0.8]} />
        </mesh>
        <mesh position={[0, 0.65, -0.38]} material={inside.hearth}>
          <boxGeometry args={[1.2, 1.0, 0.1]} />
        </mesh>
        <mesh position={[0, 0.35, -0.42]} material={inside.fire}>
          <boxGeometry args={[0.7, 0.25, 0.06]} />
        </mesh>
        <mesh position={[0, 0.1, -0.7]} material={inside.stone}>
          <boxGeometry args={[2.8, 0.2, 0.7]} />
        </mesh>
        <mesh position={[0, 1.45, -0.45]} material={inside.beam}>
          <boxGeometry args={[2.6, 0.2, 0.25]} />
        </mesh>
      </group>
      {/* Tall windows either side of the fireplace. */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 2.6, 3.0, il / 2 - 0.01]} rotation-y={Math.PI} material={inside.glass}>
          <planeGeometry args={[1.2, 4.2]} />
        </mesh>
      ))}
      {/* Loft across the north end, with a railing, over the kitchen. */}
      <mesh position={[0, 3.2, (-il / 2 + loftZ) / 2]} material={inside.wood} castShadow receiveShadow>
        <boxGeometry args={[iw, 0.25, loftZ + il / 2]} />
      </mesh>
      <mesh position={[0, 3.85, loftZ]} material={inside.rail}>
        <boxGeometry args={[iw, 0.06, 0.06]} />
      </mesh>
      {Array.from({ length: 13 }, (_, i) => (
        <mesh key={i} position={[-iw / 2 + 0.3 + i * ((iw - 0.6) / 12), 3.55, loftZ]} material={inside.rail}>
          <boxGeometry args={[0.05, 0.65, 0.05]} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (iw / 2 - 0.6), 1.65, loftZ]} material={inside.beam} castShadow>
          <boxGeometry args={[0.25, 2.9, 0.25]} />
        </mesh>
      ))}
      {/* Kitchen under the loft: base cabinets along the west wall and a counter run, a range. */}
      <mesh position={[-iw / 2 + 0.35, 0.65, -il / 2 + 1.9]} material={inside.cabinet} castShadow>
        <boxGeometry args={[0.65, 0.9, 3.4]} />
      </mesh>
      <mesh position={[-iw / 2 + 0.35, 1.12, -il / 2 + 1.9]} material={inside.counter}>
        <boxGeometry args={[0.7, 0.05, 3.45]} />
      </mesh>
      <mesh position={[-iw / 2 + 2.2, 0.65, -il / 2 + 0.35]} material={inside.cabinet} castShadow>
        <boxGeometry args={[3.0, 0.9, 0.65]} />
      </mesh>
      <mesh position={[-iw / 2 + 2.2, 1.12, -il / 2 + 0.35]} material={inside.counter}>
        <boxGeometry args={[3.05, 0.05, 0.7]} />
      </mesh>
      <mesh position={[-iw / 2 + 0.35, 1.9, -il / 2 + 1.9]} material={inside.cabinet}>
        <boxGeometry args={[0.4, 0.8, 3.0]} />
      </mesh>
      {/* Round pedestal table with a glass top and four ladder-back chairs. */}
      <group position={[-1.2, 0.2, -0.6]}>
        <mesh position-y={0.36} material={inside.wood}>
          <cylinderGeometry args={[0.14, 0.3, 0.7, 10]} />
        </mesh>
        <mesh position-y={0.74} material={inside.wood} castShadow>
          <cylinderGeometry args={[0.7, 0.7, 0.06, 20]} />
        </mesh>
        <mesh position-y={0.78} material={inside.glass}>
          <cylinderGeometry args={[0.7, 0.7, 0.015, 20]} />
        </mesh>
      </group>
      {[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + 0.4
        return <LadderChair key={i} at={[-1.2 + Math.cos(a) * 0.95, -0.6 + Math.sin(a) * 0.95]} rot={-a - Math.PI / 2} />
      })}
      {/* Rug and leather couch facing the fire, a second rug by the table. */}
      <mesh position={[0, 0.225, 3.6]} rotation-x={-Math.PI / 2} material={inside.rugBorder}>
        <planeGeometry args={[3.4, 2.5]} />
      </mesh>
      <mesh position={[0, 0.23, 3.6]} rotation-x={-Math.PI / 2} material={inside.rug}>
        <planeGeometry args={[3.0, 2.1]} />
      </mesh>
      <mesh position={[-1.2, 0.225, -0.6]} rotation-x={-Math.PI / 2} material={inside.rug}>
        <planeGeometry args={[2.6, 2.6]} />
      </mesh>
      <group position={[0, 0.2, 2.2]}>
        <mesh position={[0, 0.25, 0]} material={inside.leather} castShadow>
          <boxGeometry args={[2.3, 0.5, 0.95]} />
        </mesh>
        <mesh position={[0, 0.65, -0.38]} material={inside.leather} castShadow>
          <boxGeometry args={[2.3, 0.6, 0.25]} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * 1.1, 0.45, 0]} material={inside.leather}>
            <boxGeometry args={[0.22, 0.4, 0.95]} />
          </mesh>
        ))}
      </group>
      {/* Warm light from the fire and a lamp, kept short-range so it only lights the room. */}
      <pointLight position={[0, 1.4, il / 2 - 1.6]} color="#ffb070" intensity={6} distance={9} decay={2} />
    </group>
  )
}

function Farmhouse({ m }: { m: Mats }) {
  const { W, L, H, T, doorW, doorH } = HOUSE
  const roof = useMemo(() => gableRoof(W, 3.4, L), [])
  const porchRoof = useMemo(() => gableRoof(3, 0.6, L - 2, 0.2), [])
  const windows: [number, number, number, number][] = []
  for (const y of [1.7, 4.8]) for (const z of [-4.2, -1.4, 1.4, 4.2]) if (!(y < 3 && Math.abs(z) < 2)) windows.push([W / 2 + 0.03, y, z, Math.PI / 2])
  for (const y of [1.7, 4.8]) for (const z of [-4.2, 0, 4.2]) windows.push([-W / 2 - 0.03, y, z, -Math.PI / 2])
  const y0 = 0.2
  const side = (L - doorW) / 2
  return (
    <group>
      <mesh position={[0, -0.6, 0]} material={m.concrete} receiveShadow>
        <boxGeometry args={[W + 0.4, 1.6, L + 0.4]} />
      </mesh>
      {/* Walls: west, east (split round the porch door), north and south ends. */}
      <WallPanel m={m} w={L} h={H} x={0} y={y0 + H / 2} rot={Math.PI / 2} at={[-W / 2 + T / 2, 0, 0]} />
      <WallPanel m={m} w={side} h={H} x={-(doorW / 2 + side / 2)} y={y0 + H / 2} rot={-Math.PI / 2} at={[W / 2 - T / 2, 0, 0]} />
      <WallPanel m={m} w={side} h={H} x={doorW / 2 + side / 2} y={y0 + H / 2} rot={-Math.PI / 2} at={[W / 2 - T / 2, 0, 0]} />
      <WallPanel m={m} w={doorW} h={H - doorH} x={0} y={y0 + doorH + (H - doorH) / 2} rot={-Math.PI / 2} at={[W / 2 - T / 2, 0, 0]} />
      <WallPanel m={m} w={W} h={H} x={0} y={y0 + H / 2} rot={0} at={[0, 0, -L / 2 + T / 2]} />
      <WallPanel m={m} w={W} h={H} x={0} y={y0 + H / 2} rot={Math.PI} at={[0, 0, L / 2 - T / 2]} />
      {/* Door frame, and the door standing open against the inside wall. */}
      <group position={[W / 2 + 0.02, y0, 0]}>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[0, doorH / 2, s * (doorW / 2 + 0.06)]} material={m.trim}>
            <boxGeometry args={[0.08, doorH, 0.12]} />
          </mesh>
        ))}
        <mesh position={[0, doorH + 0.06, 0]} material={m.trim}>
          <boxGeometry args={[0.08, 0.12, doorW + 0.24]} />
        </mesh>
        <mesh position={[-T - 0.75, doorH / 2, doorW / 2 + 0.05]} rotation-y={Math.PI / 2} material={m.wood}>
          <boxGeometry args={[doorW - 0.05, doorH - 0.05, 0.06]} />
        </mesh>
      </group>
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
      {/* The same windows seen from inside: bright panes on the plaster. */}
      {windows.map(([x, y, z], i) => (
        <mesh key={'in' + i} position={[x - Math.sign(x) * (T + 0.04), y, z]} rotation-y={x > 0 ? -Math.PI / 2 : Math.PI / 2} material={inside.glass}>
          <planeGeometry args={[1.05, 1.55]} />
        </mesh>
      ))}
      <GreatRoom />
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
      </group>
      <mesh position={[-2.5, H + 2.6, -L / 2 + 2]} material={m.brick} castShadow>
        <boxGeometry args={[1, 3.4, 1]} />
      </mesh>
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

/** Lowest ground under the footprint, so buildings never float. */
export function groundUnder(hm: Heightmap, b: Building, radius: number) {
  let min = Infinity
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
    min = Math.min(min, sampleHeight(hm, b.position[0] + Math.cos(a) * radius, b.position[1] + Math.sin(a) * radius))
  }
  return Math.min(min, sampleHeight(hm, b.position[0], b.position[1]))
}

export const footprint: Record<Building['kind'], number> = { barn: 12, farmhouse: 7, silo: 3, shed: 14, grainBin: 5, coop: 2, poleShed: 6, hayBarn: 11.5, workshop: 11.5 }

/** Wall size of each model, [width (local x), length (local z)]. */
const MODEL_SIZE: Partial<Record<Building['kind'], [number, number]>> = { barn: [14, 26], farmhouse: [9, 13], shed: [16, 30], coop: [3, 4] }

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
      out.set(b.roof, { ...m, barnRoof: roof, shingles: roof })
    }
    return out
  }, [m])
  return (
    <group>
      {layout.buildings.map((b) => {
        const y = groundUnder(hm, b, footprint[b.kind])
        const bm = (b.roof && roofs.get(b.roof)) || m
        // The hay barn and workshop are modelled at their real size (BigBuildings.tsx) and open inside,
        // so their skirt sits just under the floor instead of poking up through it.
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
        const Comp = { barn: Barn, farmhouse: Farmhouse, silo: Silo, shed: MachineShed, grainBin: GrainBin, coop: Coop, poleShed: PoleShed }[b.kind]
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
