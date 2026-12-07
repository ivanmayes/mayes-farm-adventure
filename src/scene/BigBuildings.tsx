import { Suspense, useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { makeCorrugatedTexture } from '../world/textures'
import { HAY_BARN, WORKSHOP, hayStack } from '../world/bigBuildings'
import { withGlow } from './LodgeHouse'

/**
 * The open hay barn and the workshop at their real size (world/bigBuildings.ts). Drawn by
 * Buildings.tsx in the building's own frame (x across, z along the ridge, +z the open end).
 * Code-built; the Blender thread can replace them with models of the same dimensions.
 */

/** A gable roof shell (two sheets meeting at the ridge), extruded along z. */
function roofShell(width: number, rise: number, length: number, overhang: number, thick = 0.12) {
  const w = width / 2 + overhang
  const drop = (overhang * rise) / (width / 2)
  const s = new THREE.Shape()
  s.moveTo(-w, -drop)
  s.lineTo(0, rise)
  s.lineTo(w, -drop)
  s.lineTo(w, -drop - thick)
  s.lineTo(0, rise - thick)
  s.lineTo(-w, -drop - thick)
  s.closePath()
  const L = length + overhang * 2
  return new THREE.ExtrudeGeometry(s, { depth: L, bevelEnabled: false }).translate(0, 0, -L / 2)
}

/** A gable end: the wall rectangle plus its triangle, as a thin slab (optionally with a door hole). */
function gableEnd(width: number, eave: number, ridge: number, door?: { width: number; height: number }) {
  const s = new THREE.Shape()
  s.moveTo(-width / 2, 0)
  s.lineTo(width / 2, 0)
  s.lineTo(width / 2, eave)
  s.lineTo(0, ridge)
  s.lineTo(-width / 2, eave)
  s.closePath()
  if (door) {
    const h = new THREE.Path()
    h.moveTo(-door.width / 2, 0.01)
    h.lineTo(-door.width / 2, door.height)
    h.lineTo(door.width / 2, door.height)
    h.lineTo(door.width / 2, 0.01)
    h.closePath()
    s.holes.push(h)
  }
  return new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false }).translate(0, 0, -0.06)
}

function metal(color: string, repeat: [number, number]) {
  const t = makeCorrugatedTexture(color)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(...repeat)
  t.rotation = Math.PI / 2
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, metalness: 0.12, side: THREE.DoubleSide })
}

/** Big open hay barn: steel-sided pole barn, open southeast gable end, round bales stacked at the back. */
function HayBarnCode({ roof }: { roof: THREE.Material }) {
  const { width: W, length: L, eave: H, ridge: R, overhang } = HAY_BARN
  const mats = useMemo(() => ({
    wall: metal('#8f7a6c', [10, 1]),
    end: metal('#8f7a6c', [8, 1]),
    post: new THREE.MeshStandardMaterial({ color: '#6f5a44', roughness: 0.9 }),
    truss: new THREE.MeshStandardMaterial({ color: '#7b6650', roughness: 0.9 }),
    floor: new THREE.MeshStandardMaterial({ color: '#6b5a44', roughness: 1 }),
  }), [])
  const geo = useMemo(() => ({
    roof: roofShell(W, R - H, L, overhang),
    back: gableEnd(W, H, R),
    // The open end's gable triangle above the eaves.
    front: (() => {
      const s = new THREE.Shape()
      s.moveTo(-W / 2, H)
      s.lineTo(W / 2, H)
      s.lineTo(0, R)
      s.closePath()
      return new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false }).translate(0, 0, -0.06)
    })(),
  }), [W, L, H, R, overhang])
  // Poles down both sides and along the open end's header.
  const bays = 4
  const postZ = Array.from({ length: bays + 1 }, (_, i) => -L / 2 + (i * L) / bays)
  return (
    <group>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * W / 2, H / 2, 0]} rotation-y={Math.PI / 2} material={mats.wall} castShadow receiveShadow>
          <planeGeometry args={[L, H]} />
        </mesh>
      ))}
      <mesh geometry={geo.back} position={[0, 0, -L / 2]} material={mats.end} castShadow receiveShadow />
      <mesh geometry={geo.front} position={[0, 0, L / 2]} material={mats.end} castShadow />
      <mesh geometry={geo.roof} position={[0, H, 0]} material={roof} castShadow receiveShadow />
      {[-1, 1].flatMap((s) => postZ.map((z) => (
        <mesh key={`${s}${z}`} position={[s * (W / 2 - 0.18), H / 2, z === L / 2 ? z - 0.18 : z]} material={mats.post} castShadow>
          <boxGeometry args={[0.28, H, 0.28]} />
        </mesh>
      )))}
      {/* Header beam over the open end and the roof trusses' bottom chords */}
      <mesh position={[0, H - 0.2, L / 2 - 0.18]} material={mats.truss} castShadow>
        <boxGeometry args={[W, 0.4, 0.22]} />
      </mesh>
      {postZ.map((z) => (
        <group key={z} position={[0, H - 0.05, z === L / 2 ? z - 0.3 : z === -L / 2 ? z + 0.3 : z]}>
          <mesh material={mats.truss}><boxGeometry args={[W - 0.3, 0.16, 0.14]} /></mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} material={mats.truss} position={[s * W / 4, (R - H) / 2 - 0.05, 0]} rotation-z={-s * Math.atan2(R - H, W / 2)}>
              <boxGeometry args={[Math.hypot(W / 2, R - H), 0.16, 0.14]} />
            </mesh>
          ))}
          <mesh material={mats.truss} position={[0, (R - H) / 2 - 0.1, 0]}><boxGeometry args={[0.12, R - H - 0.2, 0.12]} /></mesh>
        </group>
      ))}
      <mesh position={[0, 0.04, 0]} rotation-x={-Math.PI / 2} material={mats.floor} receiveShadow>
        <planeGeometry args={[W - 0.2, L - 0.2]} />
      </mesh>
    </group>
  )
}

/** The round bales stacked across the back of the hay barn (bigBuildings.ts hayStack: games climb them). */
function HayStack() {
  const { bale } = HAY_BARN
  const mats = useMemo(() => ({
    hay: new THREE.MeshStandardMaterial({ color: '#c6a65a', roughness: 1, flatShading: true }),
    hayEnd: new THREE.MeshStandardMaterial({ color: '#b58f45', roughness: 1, flatShading: true }),
  }), [])
  const geo = useMemo(() => ({ bale: new THREE.CylinderGeometry(bale.d / 2, bale.d / 2, bale.l, 14, 1).rotateZ(Math.PI / 2) }), [bale])
  const bales = useMemo(() => {
    const spots = hayStack()
    const m = new THREE.InstancedMesh(geo.bale, [mats.hay, mats.hayEnd, mats.hayEnd], spots.length)
    const o = new THREE.Object3D()
    spots.forEach(([x, y, z], i) => {
      // A little jiggle so the stack doesn't look machine-placed.
      o.position.set(x + Math.sin(i * 12.9) * 0.05, y, z + Math.sin(i * 7.3) * 0.06)
      o.rotation.set(Math.sin(i * 3.1) * 0.6, Math.sin(i * 5.7) * 0.03, 0)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    })
    m.castShadow = true
    m.receiveShadow = true
    return m
  }, [geo.bale, mats])
  useEffect(() => () => bales.dispose(), [bales])
  return <primitive object={bales} />
}

/** Big open hay barn: the Blender model (code shapes until it loads) and its bale stack. */
export function HayBarn({ roof }: { roof: THREE.Material }) {
  return (
    <group>
      <Suspense fallback={<HayBarnCode roof={roof} />}>
        <BuildingModel url={BARNS_URL} name="hay_barn" roof={roof} />
      </Suspense>
      <HayStack />
    </group>
  )
}

/** The workshop: an empty metal warehouse, concrete floor, roll-up door open in the west end. */
function WorkshopCode({ roof }: { roof: THREE.Material }) {
  const { width: W, length: L, eave: H, ridge: R, overhang, door } = WORKSHOP
  const mats = useMemo(() => ({
    wall: metal('#b7b2a6', [10, 1]),
    end: metal('#b7b2a6', [8, 1]),
    trim: new THREE.MeshStandardMaterial({ color: '#5d5148', roughness: 0.6, metalness: 0.3 }),
    floor: new THREE.MeshStandardMaterial({ color: '#a29d93', roughness: 0.95 }),
    rollup: new THREE.MeshStandardMaterial({ color: '#d9d5cb', roughness: 0.5, metalness: 0.4 }),
    light: new THREE.MeshStandardMaterial({ color: '#f4f1e6', emissive: '#fff6dc', emissiveIntensity: 0.6 }),
  }), [])
  const geo = useMemo(() => ({
    roof: roofShell(W, R - H, L, overhang, 0.1),
    back: gableEnd(W, H, R),
    front: gableEnd(W, H, R, door),
  }), [W, L, H, R, overhang, door])
  return (
    <group>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * W / 2, H / 2, 0]} rotation-y={Math.PI / 2} material={mats.wall} castShadow receiveShadow>
          <planeGeometry args={[L, H]} />
        </mesh>
      ))}
      <mesh geometry={geo.back} position={[0, 0, -L / 2]} material={mats.end} castShadow receiveShadow />
      <mesh geometry={geo.front} position={[0, 0, L / 2]} material={mats.end} castShadow receiveShadow />
      <mesh geometry={geo.roof} position={[0, H, 0]} material={roof} castShadow receiveShadow />
      {/* Door trim and the rolled-up door drum */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (door.width / 2 + 0.06), door.height / 2, L / 2 + 0.08]} material={mats.trim}>
          <boxGeometry args={[0.12, door.height, 0.06]} />
        </mesh>
      ))}
      <mesh position={[0, door.height + 0.06, L / 2 + 0.08]} material={mats.trim}>
        <boxGeometry args={[door.width + 0.24, 0.12, 0.06]} />
      </mesh>
      <mesh position={[0, door.height - 0.25, L / 2 - 0.35]} rotation-z={Math.PI / 2} material={mats.rollup} castShadow>
        <cylinderGeometry args={[0.28, 0.28, door.width, 12]} />
      </mesh>
      {/* Concrete floor and a few shop lights under the trusses */}
      <mesh position={[0, 0.05, 0]} rotation-x={-Math.PI / 2} material={mats.floor} receiveShadow>
        <planeGeometry args={[W - 0.15, L - 0.15]} />
      </mesh>
      {[-L / 4, L / 4].flatMap((z) => [-W / 4, W / 4].map((x) => (
        <mesh key={`${x}${z}`} position={[x, H - 0.1, z]} material={mats.light}>
          <boxGeometry args={[1.2, 0.06, 0.2]} />
        </mesh>
      )))}
    </group>
  )
}

export function Workshop({ roof }: { roof: THREE.Material }) {
  return (
    <Suspense fallback={<WorkshopCode roof={roof} />}>
      <BuildingModel url={BARNS_URL} name="workshop" roof={roof} />
    </Suspense>
  )
}

/**
 * The hay barn and workshop modelled in Blender (scripts/blender/buildings/barns.py, sizes read
 * from world/bigBuildings.ts). Roof sheets take the building's aerial roof colour; the shop lights
 * glow and the rest gets a little fill so the insides aren't black.
 */
export const BARNS_URL = `${import.meta.env.BASE_URL}models/buildings/barns.glb`
useGLTF.preload(BARNS_URL)

export const SHEDS_URL = `${import.meta.env.BASE_URL}models/buildings/sheds.glb`
useGLTF.preload(SHEDS_URL)

/** One building root from a Blender buildings GLB: roof_metal takes the building's roof colour, in_* glow a little. */
export function BuildingModel({ url, name, roof }: { url: string; name: string; roof: THREE.Material }) {
  const { scene } = useGLTF(url)
  const model = useMemo(() => {
    const root = scene.getObjectByName(name)!.clone(true)
    root.position.set(0, 0, 0)
    const made = new Map<THREE.Material, THREE.Material>()
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const src = mesh.material as THREE.MeshStandardMaterial
      if (!made.has(src)) {
        let m: THREE.MeshStandardMaterial
        if (src.name === 'roof_metal') {
          m = src.clone()
          m.color.copy((roof as THREE.MeshStandardMaterial).color)
        } else if (src.name === 'glass') {
          m = src.clone()
          m.transparent = true
          m.depthWrite = false
        } else {
          m = withGlow(src, src.name === 'in_lamp' ? 1.6 : 0.12)
        }
        made.set(src, m)
      }
      mesh.material = made.get(src)!
      mesh.castShadow = src.name !== 'glass'
      mesh.receiveShadow = true
    })
    return root
  }, [scene, name, roof])
  return <primitive object={model} />
}
