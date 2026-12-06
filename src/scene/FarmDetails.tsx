import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useLoader } from '@react-three/fiber'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { GRAVEL_PILE, gravelPileBase, HAY_GEAR, POLE, pipePanels, powerPoles } from '../world/farmDetails'
import { mulberry32 } from '../world/geometry'

/**
 * Farmstead details from Ivan's farm photos (see src/world/farmDetails.ts for where each comes
 * from): the power line along the drive, the white gravel pile, red hay gear and the silver
 * pipe-panel lots around the barns. Same flat-shaded, chunky style as the kit props.
 */

const M = {
  pole: new THREE.MeshStandardMaterial({ color: '#5d4a38', roughness: 0.95, flatShading: true }),
  insulator: new THREE.MeshStandardMaterial({ color: '#7c8a86', roughness: 0.3, metalness: 0.2 }),
  can: new THREE.MeshStandardMaterial({ color: '#8d9497', roughness: 0.45, metalness: 0.55, flatShading: true }),
  wire: new THREE.LineBasicMaterial({ color: '#1c1c1c' }),
  pipe: new THREE.MeshStandardMaterial({ color: '#b9bec0', roughness: 0.35, metalness: 0.6, flatShading: true }),
  red: new THREE.MeshStandardMaterial({ color: '#b3261e', roughness: 0.55, metalness: 0.15, flatShading: true }),
  dark: new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.8, flatShading: true }),
  tyre: new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.95, flatShading: true }),
  tine: new THREE.MeshStandardMaterial({ color: '#d6d2c4', roughness: 0.5, metalness: 0.4 }),
  teal: new THREE.MeshStandardMaterial({ color: '#2fa3a8', roughness: 0.5 }),
  yellow: new THREE.MeshStandardMaterial({ color: '#f2c12e', roughness: 0.5 }),
}

// ------------------------------------------------------------------ power line

/** Wire attachment points (world) on a pole: three on the crossarm. */
function armPoints(p: { x: number; z: number; y: number; angle: number }) {
  const top = p.y + POLE.height - 0.35
  // The arm runs across the line: perpendicular to the line's direction.
  const nx = -Math.sin(p.angle), nz = Math.cos(p.angle)
  return [-0.95, 0, 0.95].map((o) => new THREE.Vector3(p.x + nx * o, top + (o === 0 ? 0.35 : 0), p.z + nz * o))
}

function sagLine(a: THREE.Vector3, b: THREE.Vector3, sag: number, out: number[]) {
  const N = 12
  for (let i = 0; i < N; i++) {
    for (const t of [i / N, (i + 1) / N]) {
      out.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t)
    }
  }
}

function PowerLine({ hm }: { hm: Heightmap }) {
  const poles = useMemo(() => powerPoles(hm), [hm])
  const wires = useMemo(() => {
    const pts: number[] = []
    for (let i = 0; i < poles.length - 1; i++) {
      const a = armPoints(poles[i]), b = armPoints(poles[i + 1])
      for (let k = 0; k < 3; k++) sagLine(a[k], b[k], 0.7, pts)
    }
    // Service drop from the last pole's can to the house's west wall.
    const last = poles[poles.length - 1]
    sagLine(new THREE.Vector3(last.x, last.y + POLE.height - 2.2, last.z), new THREE.Vector3(last.x + 4.6, last.y + 5.2, last.z + 0.6), 0.4, pts)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return g
  }, [poles])
  return (
    <group>
      {poles.map((p, i) => (
        <group key={i} position={[p.x, p.y, p.z]} rotation-y={-p.angle}>
          <mesh material={M.pole} position-y={POLE.height / 2 - 0.4} castShadow>
            <cylinderGeometry args={[POLE.radius * 0.8, POLE.radius, POLE.height + 0.8, 7]} />
          </mesh>
          <mesh material={M.pole} position-y={POLE.height - 0.45} castShadow>
            <boxGeometry args={[0.1, 0.1, POLE.arm]} />
          </mesh>
          {[-0.95, 0.95].map((o) => (
            <mesh key={o} material={M.insulator} position={[0, POLE.height - 0.3, o]}>
              <cylinderGeometry args={[0.05, 0.06, 0.16, 6]} />
            </mesh>
          ))}
          <mesh material={M.insulator} position-y={POLE.height + 0.2}>
            <cylinderGeometry args={[0.05, 0.06, 0.2, 6]} />
          </mesh>
          {/* Transformer can on the house pole. */}
          {i === poles.length - 1 && (
            <mesh material={M.can} position={[0.32, POLE.height - 1.6, 0]} castShadow>
              <cylinderGeometry args={[0.26, 0.26, 0.8, 10]} />
            </mesh>
          )}
        </group>
      ))}
      <lineSegments geometry={wires} material={M.wire} frustumCulled={false} />
    </group>
  )
}

// ------------------------------------------------------------------ gravel pile

function GravelPile({ hm }: { hm: Heightmap }) {
  const tex = useLoader(THREE.TextureLoader, '/textures/gravel_color.jpg')
  const mat = useMemo(() => {
    const t = tex.clone()
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(4, 2)
    t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    return new THREE.MeshStandardMaterial({ map: t, color: '#f4f2ec', roughness: 0.95 })
  }, [tex])
  const { geo, y } = useMemo(() => {
    const { radius: r, height: h } = GRAVEL_PILE
    const g = new THREE.ConeGeometry(r, h, 28, 6, false)
    // Lumpy, with a slumped, rounded top: crushed rock settles that way.
    const rand = mulberry32(31)
    const pos = g.attributes.position
    const v = new THREE.Vector3()
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i)
      const up = (v.y + h / 2) / h
      const k = 1 + (rand() - 0.5) * 0.16 * (1 - up)
      v.x *= k
      v.z *= k
      if (up > 0.8) v.y = h / 2 - h * 0.2 + (v.y - (h / 2 - h * 0.2)) * 0.35
      pos.setXYZ(i, v.x, v.y, v.z)
    }
    g.computeVertexNormals()
    g.translate(0, h / 2, 0)
    return { geo: g, y: gravelPileBase(hm) }
  }, [hm])
  const [x, z] = GRAVEL_PILE.at
  return (
    <group position={[x, y, z]}>
      <mesh geometry={geo} material={mat} castShadow receiveShadow />
      {/* The kids' bucket and basket at the foot of the pile. */}
      <group position={[GRAVEL_PILE.radius + 0.3, 0.1, 0.6]}>
        <mesh material={M.teal} position-y={0.14} castShadow>
          <cylinderGeometry args={[0.2, 0.15, 0.28, 12, 1, true]} />
        </mesh>
        <mesh material={M.yellow} position={[0.55, 0.12, 0.25]} rotation-y={0.4} castShadow>
          <boxGeometry args={[0.45, 0.24, 0.32]} />
        </mesh>
      </group>
    </group>
  )
}

// ------------------------------------------------------------------ hay gear

/** A red V wheel rake: a frame on two transport tyres with spoked rake wheels down each arm. */
function WheelRake() {
  const wheels = []
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      wheels.push({ x: side * (0.5 + i * 0.42), z: 1.2 - i * 0.75 })
    }
  }
  return (
    <group>
      <mesh material={M.red} position={[0, 0.75, 1.9]} castShadow>
        <boxGeometry args={[0.12, 0.12, 1.6]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={M.red} position={[s * 1.15, 0.85, -0.3]} rotation-y={s * -0.5} castShadow>
          <boxGeometry args={[0.1, 0.1, 3.8]} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={s} material={M.tyre} position={[s * 0.5, 0.32, 0.6]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.32, 0.32, 0.18, 12]} />
        </mesh>
      ))}
      {wheels.map((w, i) => (
        <group key={i} position={[w.x, 0.7, w.z]} rotation={[0, Math.sign(w.x) * 0.5, 0.25 * Math.sign(w.x)]}>
          <mesh material={M.red} rotation-y={Math.PI / 2}>
            <torusGeometry args={[0.66, 0.035, 4, 18]} />
          </mesh>
          <mesh material={M.tine} rotation-y={Math.PI / 2}>
            <torusGeometry args={[0.72, 0.012, 3, 24]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/** A red disc mower on its three-point frame, folded down. */
function DiscMower() {
  return (
    <group>
      <mesh material={M.red} position={[0, 0.35, 0]} castShadow>
        <boxGeometry args={[2.6, 0.3, 0.9]} />
      </mesh>
      <mesh material={M.dark} position={[0, 0.12, 0]}>
        <boxGeometry args={[2.7, 0.08, 1.0]} />
      </mesh>
      <mesh material={M.red} position={[-1.35, 0.85, 0.7]} rotation-z={0.6} castShadow>
        <boxGeometry args={[0.12, 1.3, 0.12]} />
      </mesh>
      <mesh material={M.red} position={[-1.8, 1.0, 1.0]} castShadow>
        <boxGeometry args={[0.5, 0.7, 0.5]} />
      </mesh>
      {[-0.9, 0, 0.9].map((x) => (
        <mesh key={x} material={M.dark} position={[x, 0.2, 0.5]}>
          <cylinderGeometry args={[0.28, 0.28, 0.06, 10]} />
        </mesh>
      ))}
    </group>
  )
}

function HayGear({ hm }: { hm: Heightmap }) {
  return (
    <group>
      {HAY_GEAR.map((g, i) => (
        <group key={i} position={[g.at[0], sampleHeight(hm, g.at[0], g.at[1]) - 0.02, g.at[1]]} rotation-y={g.rotation}>
          {g.kind === 'rake' ? <WheelRake /> : <DiscMower />}
        </group>
      ))}
    </group>
  )
}

// ------------------------------------------------------------------ pipe-panel lots

const RAILS = [0.3, 0.6, 0.9, 1.2, 1.55]

function PipeLots({ hm }: { hm: Heightmap }) {
  const { panels, gates } = useMemo(() => pipePanels(), [])
  const posts = useRef<THREE.InstancedMesh>(null)
  const rails = useRef<THREE.InstancedMesh>(null)
  const items = useMemo(() => {
    const postM: THREE.Matrix4[] = []
    const railM: THREE.Matrix4[] = []
    const up = new THREE.Vector3(0, 1, 0)
    const q = new THREE.Quaternion()
    const railTo = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const d = b.clone().sub(a)
      const len = d.length()
      q.setFromUnitVectors(up, d.normalize())
      railM.push(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(r, len, r)))
    }
    const panelAt = (ax: number, az: number, bx: number, bz: number) => {
      const ya = sampleHeight(hm, ax, az), yb = sampleHeight(hm, bx, bz)
      postM.push(new THREE.Matrix4().compose(new THREE.Vector3(ax, ya + 0.82, az), new THREE.Quaternion(), new THREE.Vector3(0.05, 1.75, 0.05)))
      postM.push(new THREE.Matrix4().compose(new THREE.Vector3(bx, yb + 0.82, bz), new THREE.Quaternion(), new THREE.Vector3(0.05, 1.75, 0.05)))
      for (const h of RAILS) railTo(new THREE.Vector3(ax, ya + h, az), new THREE.Vector3(bx, yb + h, bz), 0.024)
    }
    for (const p of panels) panelAt(p.a[0], p.a[1], p.b[0], p.b[1])
    // Gates stand open, swung back along the fence.
    for (const g of gates) {
      const a = 0.35
      panelAt(g.hinge[0], g.hinge[1], g.hinge[0] + Math.cos(g.angle + a) * 3.6, g.hinge[1] + Math.sin(g.angle + a) * 3.6)
    }
    return { postM, railM }
  }, [hm, panels, gates])
  useLayoutEffect(() => {
    items.postM.forEach((m, i) => posts.current!.setMatrixAt(i, m))
    items.railM.forEach((m, i) => rails.current!.setMatrixAt(i, m))
    posts.current!.instanceMatrix.needsUpdate = true
    rails.current!.instanceMatrix.needsUpdate = true
    posts.current!.computeBoundingSphere()
    rails.current!.computeBoundingSphere()
  }, [items])
  return (
    <group>
      <instancedMesh ref={posts} args={[undefined, undefined, items.postM.length]} material={M.pipe} castShadow>
        <cylinderGeometry args={[1, 1, 1, 6]} />
      </instancedMesh>
      <instancedMesh ref={rails} args={[undefined, undefined, items.railM.length]} material={M.pipe}>
        <cylinderGeometry args={[1, 1, 1, 5]} />
      </instancedMesh>
    </group>
  )
}

export function FarmDetails({ hm }: { hm: Heightmap }) {
  return (
    <group>
      <PowerLine hm={hm} />
      <GravelPile hm={hm} />
      <HayGear hm={hm} />
      <PipeLots hm={hm} />
    </group>
  )
}
