import { Suspense, useMemo } from 'react'
import { BuildingModel } from './BigBuildings'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { COOP, NEST_ROW, coopBaseY, coopToWorld } from '../world/chickens/coop'

/**
 * The hen house at Ivan's coop pin (world/chickens/coop.ts): a barn-red board-and-batten box on
 * four posts with a tin gable roof, a pop door and cleated ramp out front, a wired window, a row
 * of nest boxes on the east wall, and a feeder and waterer on the ground. Modelled in Blender
 * (scripts/blender/buildings/coop.py reads its sizes from coop.ts); this code version is the fallback
 * while the model loads.
 */
export const COOP_URL = `${import.meta.env.BASE_URL}models/buildings/coop.glb`

export function ChickenCoop({ hm }: { hm: Heightmap }) {
  const tin = useMemo(() => new THREE.MeshStandardMaterial({ color: '#a3a8aa' }), [])
  return (
    <Suspense fallback={<ChickenCoopCode hm={hm} />}>
      <group position={[COOP.position[0], coopBaseY(hm), COOP.position[1]]} rotation-y={COOP.rotation}>
        <BuildingModel url={COOP_URL} name="coop" roof={tin} />
      </group>
    </Suspense>
  )
}
const RED = '#9b3426'
const TRIM = '#efe9dc'

function gableTriangle(width: number, rise: number, thick: number) {
  const s = new THREE.Shape()
  s.moveTo(-width / 2, 0)
  s.lineTo(width / 2, 0)
  s.lineTo(0, rise)
  s.closePath()
  return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false }).translate(0, 0, -thick / 2)
}

function ChickenCoopCode({ hm }: { hm: Heightmap }) {
  const mats = useMemo(() => ({
    red: new THREE.MeshStandardMaterial({ color: RED, roughness: 0.9, flatShading: true }),
    trim: new THREE.MeshStandardMaterial({ color: TRIM, roughness: 0.8, flatShading: true }),
    tin: new THREE.MeshStandardMaterial({ color: '#a3a8aa', roughness: 0.45, metalness: 0.55, flatShading: true }),
    wood: new THREE.MeshStandardMaterial({ color: '#8a6d4c', roughness: 1, flatShading: true }),
    post: new THREE.MeshStandardMaterial({ color: '#6b5640', roughness: 1, flatShading: true }),
    dark: new THREE.MeshStandardMaterial({ color: '#191512', roughness: 1 }),
    wire: new THREE.MeshStandardMaterial({ color: '#3b3e40', roughness: 0.6, metalness: 0.4, transparent: true, opacity: 0.75 }),
    straw: new THREE.MeshStandardMaterial({ color: '#d8bd6a', roughness: 1, flatShading: true }),
    galv: new THREE.MeshStandardMaterial({ color: '#b9bfc1', roughness: 0.4, metalness: 0.6, flatShading: true }),
    plastic: new THREE.MeshStandardMaterial({ color: '#c33a2a', roughness: 0.5, flatShading: true }),
  }), [])

  const y0 = coopBaseY(hm)
  const [W, D] = COOP.size
  const F = COOP.floor, H = COOP.wall, R = COOP.ridge
  const rise = R - H
  // Roof: two tin sheets from the ridge out past the eaves.
  const eave = 0.22, over = 0.18
  const slopeLen = Math.hypot(D / 2 + eave, rise + eave * (rise / (D / 2)))
  const slope = Math.atan2(rise, D / 2)
  // Posts reach down to the real ground at each corner (the yard slopes a little).
  const posts = useMemo(() => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => {
    const lx = sx * (W / 2 - 0.1), lz = sz * (D / 2 - 0.1)
    const [wx, wz] = coopToWorld(lx, lz)
    const g = sampleHeight(hm, wx, wz) - y0
    return { lx, lz, bottom: g - 0.3 }
  })), [hm, y0, W, D])
  const gable = useMemo(() => gableTriangle(D, rise, 0.04), [D, rise])
  const battens = useMemo(() => {
    const out: { x: number; z: number; ry: number }[] = []
    for (let x = -W / 2 + 0.2; x < W / 2 - 0.1; x += 0.3) { out.push({ x, z: D / 2 + 0.012, ry: 0 }, { x, z: -D / 2 - 0.012, ry: 0 }) }
    for (let z = -D / 2 + 0.2; z < D / 2 - 0.1; z += 0.3) out.push({ x: -W / 2 - 0.012, z, ry: Math.PI / 2 })
    return out
  }, [W, D])
  const pop = COOP.popDoor
  const rampRun = COOP.rampFoot - D / 2
  const rampLen = Math.hypot(rampRun, F)
  const rampTilt = Math.atan2(F, rampRun)
  const [feedX, feedZ] = [-0.55, D / 2 + 0.9]
  const [waterX, waterZ] = [-1.35, D / 2 + 0.6]

  return (
    <group position={[COOP.position[0], y0, COOP.position[1]]} rotation-y={COOP.rotation}>
      {/* Posts and floor */}
      {posts.map((p, i) => (
        <mesh key={i} material={mats.post} position={[p.lx, (F + p.bottom) / 2, p.lz]} castShadow>
          <boxGeometry args={[0.1, F - p.bottom, 0.1]} />
        </mesh>
      ))}
      <mesh material={mats.wood} position={[0, F - 0.05, 0]} castShadow receiveShadow>
        <boxGeometry args={[W + 0.06, 0.1, D + 0.06]} />
      </mesh>
      {/* Walls with white corner trim and battens */}
      <mesh material={mats.red} position={[0, F + H / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[W, H, D]} />
      </mesh>
      {battens.map((b, i) => (
        <mesh key={i} material={mats.red} position={[b.x, F + H / 2, b.z]} rotation-y={b.ry}>
          <boxGeometry args={[0.04, H, 0.025]} />
        </mesh>
      ))}
      {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
        <mesh key={`${sx}${sz}`} material={mats.trim} position={[sx * (W / 2 + 0.005), F + H / 2, sz * (D / 2 + 0.005)]}>
          <boxGeometry args={[0.07, H + 0.02, 0.07]} />
        </mesh>
      )))}
      <mesh material={mats.trim} position={[0, F + 0.04, D / 2 + 0.02]}>
        <boxGeometry args={[W + 0.04, 0.07, 0.03]} />
      </mesh>
      {/* Gable ends (ridge runs along x) */}
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={gable} material={mats.red} position={[s * W / 2, F + H, 0]} rotation-y={Math.PI / 2} castShadow />
      ))}
      {/* Tin roof */}
      {[-1, 1].map((s) => (
        <mesh key={s} material={mats.tin} castShadow receiveShadow
          position={[0, F + R - Math.sin(slope) * slopeLen / 2 + 0.03, s * Math.cos(slope) * slopeLen / 2]}
          rotation-x={s * slope}>
          <boxGeometry args={[W + over * 2, 0.025, slopeLen]} />
        </mesh>
      ))}
      <mesh material={mats.tin} position={[0, F + R + 0.035, 0]} castShadow>
        <boxGeometry args={[W + over * 2, 0.05, 0.14]} />
      </mesh>
      {/* Pop door: the opening, a slide-up door above it, and the cleated ramp */}
      <mesh material={mats.dark} position={[pop.x, F + pop.height / 2, D / 2 + 0.006]}>
        <boxGeometry args={[pop.width, pop.height, 0.02]} />
      </mesh>
      <mesh material={mats.wood} position={[pop.x, F + pop.height + 0.24, D / 2 + 0.03]} castShadow>
        <boxGeometry args={[pop.width + 0.04, 0.42, 0.03]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={mats.trim} position={[pop.x + s * (pop.width / 2 + 0.04), F + pop.height / 2 + 0.2, D / 2 + 0.04]}>
          <boxGeometry args={[0.03, pop.height + 0.45, 0.02]} />
        </mesh>
      ))}
      <group position={[pop.x, F / 2, D / 2 + rampRun / 2]} rotation-x={rampTilt}>
        <mesh material={mats.wood} castShadow receiveShadow>
          <boxGeometry args={[0.32, 0.03, rampLen]} />
        </mesh>
        {Array.from({ length: Math.floor(rampLen / 0.14) }, (_, i) => (
          <mesh key={i} material={mats.wood} position={[0, 0.025, -rampLen / 2 + 0.08 + i * 0.14]}>
            <boxGeometry args={[0.3, 0.02, 0.025]} />
          </mesh>
        ))}
      </group>
      {/* Window: hardware cloth in a white frame */}
      <mesh material={mats.dark} position={[-0.5, F + 0.78, D / 2 + 0.008]}>
        <boxGeometry args={[0.56, 0.36, 0.01]} />
      </mesh>
      <mesh material={mats.wire} position={[-0.5, F + 0.78, D / 2 + 0.016]}>
        <boxGeometry args={[0.56, 0.36, 0.005]} />
      </mesh>
      {[[0, 0.21, 0.64, 0.05], [0, -0.21, 0.64, 0.05], [-0.3, 0, 0.05, 0.46], [0.3, 0, 0.05, 0.46]].map(([dx, dy, w, h], i) => (
        <mesh key={i} material={mats.trim} position={[-0.5 + dx, F + 0.78 + dy, D / 2 + 0.025]}>
          <boxGeometry args={[w, h, 0.025]} />
        </mesh>
      ))}
      {/* Nest boxes on the east wall: a red box with a sloped lid, three straw-lined holes */}
      <group position={[NEST_ROW.x, NEST_ROW.floor, 0]}>
        <mesh material={mats.red} position={[NEST_ROW.depth / 2, -0.03, 0]} castShadow receiveShadow>
          <boxGeometry args={[NEST_ROW.depth, 0.04, NEST_ROW.length]} />
        </mesh>
        <mesh material={mats.red} position={[NEST_ROW.depth, 0.1, 0]} castShadow>
          <boxGeometry args={[0.03, 0.2, NEST_ROW.length]} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} material={mats.red} position={[NEST_ROW.depth / 2, NEST_ROW.height / 2, s * NEST_ROW.length / 2]} castShadow>
            <boxGeometry args={[NEST_ROW.depth, NEST_ROW.height, 0.03]} />
          </mesh>
        ))}
        {[-0.21, 0.21].map((z) => (
          <mesh key={z} material={mats.red} position={[NEST_ROW.depth / 2, NEST_ROW.height / 2, z]}>
            <boxGeometry args={[NEST_ROW.depth, NEST_ROW.height, 0.02]} />
          </mesh>
        ))}
        {[-0.42, 0, 0.42].map((z) => (
          <mesh key={z} material={mats.straw} position={[NEST_ROW.depth / 2, 0.03, z]} scale={[1, 0.35, 1]}>
            <sphereGeometry args={[0.16, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2]} />
          </mesh>
        ))}
        {/* Lid, hinged at the wall, sloping down and out */}
        <mesh material={mats.tin} position={[NEST_ROW.depth / 2 + 0.02, NEST_ROW.height + 0.06, 0]} rotation-z={-0.42} castShadow>
          <boxGeometry args={[NEST_ROW.depth + 0.12, 0.025, NEST_ROW.length + 0.1]} />
        </mesh>
      </group>
      {/* Hanging-style feeder on a block and a red-based waterer */}
      <group position={[feedX, 0, feedZ]}>
        <mesh material={mats.wood} position={[0, 0.06, 0]} receiveShadow castShadow>
          <boxGeometry args={[0.3, 0.12, 0.3]} />
        </mesh>
        <mesh material={mats.galv} position={[0, 0.17, 0]} castShadow>
          <cylinderGeometry args={[0.2, 0.2, 0.05, 12]} />
        </mesh>
        <mesh material={mats.galv} position={[0, 0.36, 0]} castShadow>
          <cylinderGeometry args={[0.11, 0.13, 0.34, 10]} />
        </mesh>
        <mesh material={mats.galv} position={[0, 0.56, 0]} castShadow>
          <coneGeometry args={[0.13, 0.08, 10]} />
        </mesh>
      </group>
      <group position={[waterX, 0, waterZ]}>
        <mesh material={mats.plastic} position={[0, 0.03, 0]} castShadow>
          <cylinderGeometry args={[0.18, 0.18, 0.06, 12]} />
        </mesh>
        <mesh material={mats.galv} position={[0, 0.22, 0]} castShadow>
          <cylinderGeometry args={[0.12, 0.12, 0.32, 12]} />
        </mesh>
        <mesh material={mats.plastic} position={[0, 0.41, 0]} castShadow>
          <sphereGeometry args={[0.12, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
      </group>
    </group>
  )
}
