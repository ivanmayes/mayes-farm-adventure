import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { SWING, bearingDir, launchPoint, pivotOf, seatAt } from '../../world/swings'
import { releaseGlow, swingRider } from './rider'
import { swingScene } from './shared'
import { MEDALS } from './swingJump'
import { BALE, baleSpot } from './shoeKick'

const ROPE_GAP = 0.2 // half the distance between the two ropes
const Y = new THREE.Vector3(0, 1, 0)

const mats = {
  bark: new THREE.MeshStandardMaterial({ color: '#5a4632', roughness: 0.95 }),
  rope: new THREE.MeshStandardMaterial({ color: '#c8b48a', roughness: 0.9 }),
  plank: new THREE.MeshStandardMaterial({ color: '#8a6038', roughness: 0.8 }),
  glow: new THREE.MeshStandardMaterial({ color: '#7bd36a', emissive: '#3fae3a', emissiveIntensity: 0.9, roughness: 0.6 }),
  line: new THREE.MeshBasicMaterial({ color: '#f6f1e4', transparent: true, opacity: 0.75, depthWrite: false }),
  pole: new THREE.MeshStandardMaterial({ color: '#efe7d2', roughness: 0.7 }),
  hay: new THREE.MeshStandardMaterial({ color: '#d9b25a', roughness: 0.95 }),
  hayTop: new THREE.MeshStandardMaterial({ color: '#c9a04a', roughness: 1 }),
  twine: new THREE.MeshStandardMaterial({ color: '#c8402f', roughness: 0.8 }),
  mown: new THREE.MeshStandardMaterial({ color: '#9bb86a', roughness: 1, transparent: true, opacity: 0.55, depthWrite: false }),
  boot: new THREE.MeshStandardMaterial({ color: '#6b4426', roughness: 0.85 }),
}

/** Points a unit-height cylinder from a to b. */
function stretch(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  const d = b.clone().sub(a)
  m.position.copy(a).addScaledVector(d, 0.5)
  m.quaternion.setFromUnitVectors(Y, d.clone().normalize())
  m.scale.set(radius, d.length(), radius)
}

/**
 * The tree swing in the scene: limb, two ropes and the plank (glowing green in
 * the Easy let-go window), plus each game's props: metre lines and medal flags
 * for Swing Jump, the hay bale for Shoe Kick. Reads swingRider / swingScene
 * each frame; the bale's collider belongs to shoeKick.ts.
 */
export function Swing({ hm }: { hm: Heightmap }) {
  const limb = useMemo(() => bearingDir(SWING.limbBearing), [])
  const launch = useMemo(() => bearingDir(SWING.launchBearing), [])
  const pivot = useMemo(() => pivotOf(hm), [hm])
  const parts = useMemo(() => {
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 8)
    const ropes = [new THREE.Mesh(cyl, mats.rope), new THREE.Mesh(cyl, mats.rope)]
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mats.plank)
    seat.castShadow = true
    // The limb: out of the trunk inside the crown, past the rope ties.
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.14, 1, 8), mats.bark)
    branch.castShadow = true
    const from = new THREE.Vector3(SWING.trunk.x, pivot.y - 0.5, SWING.trunk.z)
    const to = new THREE.Vector3(pivot.x + limb.x * 0.6, pivot.y + 0.12, pivot.z + limb.z * 0.6)
    const d = to.clone().sub(from)
    branch.position.copy(from).addScaledVector(d, 0.5)
    branch.quaternion.setFromUnitVectors(Y, d.clone().normalize())
    branch.scale.set(1, d.length(), 1)
    return { ropes, seat, branch }
  }, [pivot, limb])
  const props = useRef<THREE.Group>(null)
  const shown = useRef('')

  useFrame(() => {
    const { theta } = swingRider.state
    const s = seatAt(hm, theta)
    const seatC = new THREE.Vector3(s.x, s.y, s.z)
    for (const [i, side] of [-1, 1].entries()) {
      const top = new THREE.Vector3(pivot.x + limb.x * ROPE_GAP * side, pivot.y, pivot.z + limb.z * ROPE_GAP * side)
      const bottom = seatC.clone().add(new THREE.Vector3(limb.x * ROPE_GAP * side, 0, limb.z * ROPE_GAP * side))
      stretch(parts.ropes[i], top, bottom, 0.016)
    }
    // The plank hangs square to the ropes: long side along the limb, narrow side along the swing.
    const seat = parts.seat
    seat.position.copy(seatC).y -= 0.02
    seat.rotation.set(0, Math.atan2(launch.x, launch.z), 0)
    seat.rotateX(-theta)
    seat.scale.set(ROPE_GAP * 2 + 0.1, 0.04, 0.2)
    seat.material = releaseGlow() ? mats.glow : mats.plank

    const key = `${swingScene.lines}|${swingScene.bestFlag}|${swingScene.bale}|${swingScene.bootsOnTop}`
    if (props.current && key !== shown.current) {
      shown.current = key
      buildProps(props.current, hm, launch)
    }
  })

  return (
    <>
      <primitive object={parts.branch} />
      <primitive object={parts.ropes[0]} />
      <primitive object={parts.ropes[1]} />
      <primitive object={parts.seat} />
      <group ref={props} />
    </>
  )
}

/** Swing Jump's lines and flags, Shoe Kick's bale: rebuilt only when what's shown changes. */
function buildProps(g: THREE.Group, hm: Heightmap, launch: { x: number; z: number }) {
  for (const c of g.children) c.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose() })
  g.clear()
  const across = { x: -launch.z, z: launch.x }
  const yaw = Math.atan2(launch.x, launch.z)
  const ground = (x: number, z: number) => sampleHeight(hm, x, z)

  const flag = (dist: number, side: number, colour: string, height: number) => {
    const p = launchPoint(dist)
    const x = p.x + across.x * side, z = p.z + across.z * side, y = ground(x, z)
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, height, 6), mats.pole)
    pole.position.set(x, y + height / 2, z)
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.26), new THREE.MeshStandardMaterial({ color: colour, side: THREE.DoubleSide, roughness: 0.8 }))
    cloth.position.set(x + launch.x * 0.2, y + height - 0.15, z + launch.z * 0.2)
    cloth.rotation.y = yaw + Math.PI / 2
    g.add(pole, cloth)
  }

  if (swingScene.lines) {
    // A painted line every metre, 2 m wide, in short pieces that follow the ground.
    for (let m = 1; m <= 8; m++) {
      for (let k = -2; k < 2; k++) {
        const p = launchPoint(m)
        const x = p.x + across.x * (k + 0.5) * 0.5, z = p.z + across.z * (k + 0.5) * 0.5
        const piece = new THREE.Mesh(new THREE.PlaneGeometry(0.5, m % 2 ? 0.05 : 0.09), mats.line)
        piece.rotation.set(-Math.PI / 2, 0, yaw + Math.PI / 2)
        piece.position.set(x, ground(x, z) + 0.04, z)
        g.add(piece)
      }
    }
    for (const md of MEDALS) flag(md.at, 1.3, md.colour, 0.9)
    if (swingScene.bestFlag) flag(swingScene.bestFlag, -1.3, '#e0443a', 1.4)
  }

  if (swingScene.bale !== null) {
    const b = baleSpot()
    const mown = new THREE.Mesh(new THREE.CircleGeometry(BALE.radius + BALE.near, 32), mats.mown)
    mown.rotation.x = -Math.PI / 2
    mown.position.set(b.x, b.y + 0.03, b.z)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(BALE.radius, BALE.radius, BALE.height, 24), [mats.hay, mats.hayTop, mats.hayTop])
    body.position.set(b.x, b.y + BALE.height / 2, b.z)
    body.castShadow = body.receiveShadow = true
    g.add(mown, body)
    for (const h of [0.3, 0.9]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(BALE.radius + 0.005, 0.012, 4, 32), mats.twine)
      ring.rotation.x = Math.PI / 2
      ring.position.set(b.x, b.y + h, b.z)
      g.add(ring)
    }
    for (let i = 0; i < swingScene.bootsOnTop; i++) {
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.28), mats.boot)
      const a = i * 2.4
      boot.position.set(b.x + Math.cos(a) * 0.35, b.y + BALE.height + 0.07, b.z + Math.sin(a) * 0.35)
      boot.rotation.y = a
      g.add(boot)
    }
  }
}
