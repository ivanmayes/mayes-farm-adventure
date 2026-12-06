import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { sampleHeight, type Heightmap } from '../terrain/heightmap'
import { TRAMPOLINES, matDip, matTop, timeToLand, trampolineFx, type Trampoline as Tramp } from '../world/trampolines'
import { player } from '../player/motor'
import { ASSIST } from '../games/trampoline/tricks'
import { assistLevel, ASSIST_SIGN } from '../games/trampoline/assist'
import { skyStars, STAR_HEIGHTS } from '../games/trampoline/skyStars'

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
  /** The ring under a bouncer: pale while you wait, green when a jump press would pump you higher. */
  ring: new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.3, depthWrite: false }),
}
const RING_WAIT = new THREE.Color('#e8e2cf')
const RING_NOW = new THREE.Color('#3ad06b')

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
  const ring = useRef<THREE.Mesh>(null)

  useFrame(() => {
    const m = player.motor
    // Pump ring: under the bouncer, smaller the higher they are, green inside the pump window.
    const r = ring.current
    if (r) {
      const on = !!m && m.bouncing && trampolineFx.id === t.id && ASSIST[assistLevel()].pumpRing
      r.visible = on
      if (on && m) {
        const h = Math.max(0, m.pos.y - top)
        const toLand = m.vel.y < 0 ? timeToLand(m.vel.y, h) : Infinity
        r.position.set(m.pos.x - t.x, top + 0.02, m.pos.z - t.z)
        r.scale.setScalar(THREE.MathUtils.clamp(1 - h / 7, 0.35, 1))
        mat.ring.color.copy(toLand < m.pumpWindow ? RING_NOW : RING_WAIT)
        mat.ring.opacity = toLand < m.pumpWindow ? 0.75 : 0.3
      }
    }
    const dip = m && trampolineFx.id === t.id ? matDip(trampolineFx.impact, m.time - trampolineFx.at) : 0
    if (Math.abs(dip - lastDip.current) < 1e-3) return
    lastDip.current = dip
    // The mat dips around where the feet landed, and stays pinned at the springs.
    const lx = trampolineFx.x, lz = trampolineFx.z
    const p = geo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const x = base[i * 3], z = base[i * 3 + 2]
      const rim = 1 - (x * x + z * z) / (R * R)
      const near = Math.max(0, 1 - Math.hypot(x - lx, z - lz) / (R * 1.3))
      p.setY(i, -dip * rim * near * (1.6 - 0.6 * rim))
    }
    p.needsUpdate = true
    geo.computeVertexNormals()
  })

  const legs = 6
  return (
    <group position={[t.x, 0, t.z]}>
      {/* Pump ring (positioned each frame) */}
      <mesh ref={ring} material={mat.ring} rotation-x={-Math.PI / 2} visible={false} renderOrder={1}>
        <ringGeometry args={[0.32, 0.5, 32]} />
      </mesh>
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

/** The "who's bouncing" sign by the mat (src/games/trampoline/assist.ts): press E there to change level. */
function AssistSign({ hm }: { hm: Heightmap }) {
  const t = TRAMPOLINES[0]
  const x = t.x + ASSIST_SIGN.dx, z = t.z + ASSIST_SIGN.dz
  const y = sampleHeight(hm, x, z)
  const face = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 256; c.height = 128
    const g = c.getContext('2d')!
    g.fillStyle = '#f3ead2'; g.fillRect(0, 0, 256, 128)
    g.fillStyle = '#3b2a1a'; g.textAlign = 'center'
    g.font = 'bold 34px sans-serif'; g.fillText("WHO'S", 128, 50); g.fillText('BOUNCING?', 128, 92)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 })
  }, [])
  // Face the trampoline.
  const yaw = Math.atan2(t.x - x, t.z - z)
  return (
    <group position={[x, y, z]} rotation-y={yaw}>
      <mesh material={signWood} position-y={0.55} castShadow>
        <boxGeometry args={[0.08, 1.1, 0.08]} />
      </mesh>
      <mesh material={signWood} position={[0, 1.1, 0.02]} castShadow>
        <boxGeometry args={[0.72, 0.4, 0.04]} />
      </mesh>
      <mesh material={face} position={[0, 1.1, 0.045]}>
        <planeGeometry args={[0.66, 0.34]} />
      </mesh>
      <mesh material={face} position={[0, 1.1, -0.005]} rotation-y={Math.PI}>
        <planeGeometry args={[0.66, 0.34]} />
      </mesh>
    </group>
  )
}
const signWood = new THREE.MeshStandardMaterial({ color: '#7a5634', roughness: 0.9, flatShading: true })

const starMat = new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffb000', emissiveIntensity: 0.9, flatShading: true })
/** Stars still waiting their turn: pale and small, so the lit one stands out. */
const starWaitMat = new THREE.MeshStandardMaterial({ color: '#d8d2c0', transparent: true, opacity: 0.45, flatShading: true })

/** The Sky stars game's stars, spinning over the mat while the game runs; caught ones vanish. */
function SkyStars() {
  const meshes = useRef<(THREE.Mesh | null)[]>([])
  useFrame((_, dt) => {
    const list = skyStars.list
    meshes.current.forEach((m, i) => {
      if (!m) return
      const s = list[i]
      m.visible = !!s && !s.got
      if (!s) return
      const lit = i === skyStars.next
      m.material = lit ? starMat : starWaitMat
      m.scale.setScalar(lit ? 0.32 : 0.18)
      m.position.set(s.x, s.y, s.z)
      m.rotation.y += dt * 2
    })
  })
  return (
    <>
      {STAR_HEIGHTS.map((_, i) => (
        <mesh key={i} ref={(m) => { meshes.current[i] = m }} material={starMat} visible={false} scale={0.28}>
          <octahedronGeometry args={[1, 0]} />
        </mesh>
      ))}
    </>
  )
}

export function Trampolines({ hm }: { hm: Heightmap }) {
  return (
    <>
      <SkyStars />
      <AssistSign hm={hm} />
      {TRAMPOLINES.map((t) => (
        <TrampolineModel key={t.id} hm={hm} t={t} />
      ))}
    </>
  )
}
