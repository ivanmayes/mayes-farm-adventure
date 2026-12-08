import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { SWING, bearingDir, launchPoint, pivotOf, seatAt } from '../../world/swings'
import { releaseGlow, swingRider } from './rider'
import { swingScene } from './shared'
import { MEDALS } from './swingJump'
import { BALE, baleSpot } from './shoeKick'
import { modelPart } from '../../scene/modelPart'

/** Rope, seat, limb and rope ties modelled in Blender (scripts/blender/props/swing.py). */
export const SWING_URL = '/models/props/swing.glb'
useGLTF.preload(SWING_URL)
const FARM_PROPS_URL = '/models/props/farmprops.glb'
const FISH_URL = '/models/props/fish.glb'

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
  stake: new THREE.MeshStandardMaterial({ color: '#e9e1cc', roughness: 0.7 }),
  bestArc: new THREE.MeshBasicMaterial({ color: '#ffd45a', transparent: true, opacity: 0.45, depthWrite: false }),
}

/** A distance label that always faces the camera: "5.9 m" on a rounded tag in the medal colour. */
function labelSprite(text: string, colour: string) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 112
  const ctx = c.getContext('2d')!
  ctx.fillStyle = 'rgba(20, 24, 20, 0.72)'
  ctx.beginPath()
  ctx.roundRect(8, 8, 240, 96, 28)
  ctx.fill()
  ctx.lineWidth = 8
  ctx.strokeStyle = colour
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 60px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 128, 60)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
  sprite.scale.set(0.8, 0.35, 1)
  sprite.renderOrder = 2
  return sprite
}

/** Seconds the last flight's path stays up after you land. */
const TRAIL_HOLD = 2.5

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
    // Starts a little out from the trunk spot: the tree model's trunk sits slightly off it, and
    // from the very centre the limb's butt poked out of the far side of the bark.
    const from = new THREE.Vector3(SWING.trunk.x + limb.x * 0.35, pivot.y - 0.45, SWING.trunk.z + limb.z * 0.35)
    const to = new THREE.Vector3(pivot.x + limb.x * 0.6, pivot.y + 0.12, pivot.z + limb.z * 0.6)
    const d = to.clone().sub(from)
    branch.position.copy(from).addScaledVector(d, 0.5)
    branch.quaternion.setFromUnitVectors(Y, d.clone().normalize())
    branch.scale.set(1, d.length(), 1)
    // Swapped for the Blender parts once they load (SwingModel).
    const ties = new THREE.Group()
    return { ropes, seat, branch, ties, seatMat: null as THREE.Material | null, glowMat: null as THREE.Material | null,
      bale: null as THREE.Object3D | null, boot: null as THREE.Object3D | null, version: 0,
      flag: null as SwingParts['flag'] }
  }, [pivot, limb])
  const props = useRef<THREE.Group>(null)
  const shown = useRef('')
  // This flight's path, drawn as you fly and held a moment after you land.
  const trail = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(240 * 3), 3))
    geo.setDrawRange(0, 0)
    const mat = new THREE.LineDashedMaterial({ color: '#fffbe8', dashSize: 0.3, gapSize: 0.2, transparent: true, opacity: 0.8, depthWrite: false })
    const line = new THREE.Line(geo, mat)
    line.frustumCulled = false
    line.position.y = 0.9 // the path of your middle, not your feet
    return { line, mat, shownLen: -1, landedAt: -1 }
  }, [])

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
    const seat: THREE.Mesh = parts.seat
    seat.position.copy(seatC).y -= 0.02
    seat.rotation.set(0, Math.atan2(launch.x, launch.z), 0)
    seat.rotateX(-theta)
    if (parts.seatMat) {
      seat.scale.setScalar(1) // the model is real size
      seat.material = releaseGlow() ? parts.glowMat! : parts.seatMat
    } else {
      seat.scale.set(ROPE_GAP * 2 + 0.1, 0.04, 0.2)
      seat.material = releaseGlow() ? mats.glow : mats.plank
    }

    const t = swingRider.trail
    const n = Math.min(240, Math.floor(t.length / 3))
    if (swingRider.inFlight) trail.landedAt = -1
    else if (trail.landedAt < 0 && n > 0) trail.landedAt = swingRider.time
    const fade = swingRider.inFlight ? 1 : trail.landedAt < 0 ? 0 : Math.max(0, 1 - (swingRider.time - trail.landedAt) / TRAIL_HOLD)
    trail.line.visible = swingScene.lines && n > 1 && fade > 0
    trail.mat.opacity = 0.8 * fade
    if (trail.line.visible && n !== trail.shownLen) {
      trail.shownLen = n
      const pos = trail.line.geometry.getAttribute('position') as THREE.BufferAttribute
      ;(pos.array as Float32Array).set(t.slice(0, n * 3))
      pos.needsUpdate = true
      trail.line.geometry.setDrawRange(0, n)
      trail.line.geometry.computeBoundingSphere()
      trail.line.computeLineDistances()
    }

    const key = `${parts.version}|${swingScene.pegs.length}|${swingScene.bestTrail?.length ?? 0}|${swingScene.lines}|${swingScene.bestFlag}|${swingScene.bale}|${swingScene.bootsOnTop}`
    if (props.current && key !== shown.current) {
      shown.current = key
      buildProps(props.current, hm, launch, parts)
    }
  })

  return (
    <>
      <primitive object={parts.branch} />
      <primitive object={parts.ropes[0]} />
      <primitive object={parts.ropes[1]} />
      <primitive object={parts.seat} />
      <primitive object={parts.ties} />
      <Suspense fallback={null}>
        <SwingModel parts={parts} pivot={pivot} limb={limb} />
      </Suspense>
      <group ref={props} />
      <primitive object={trail.line} />
    </>
  )
}

type SwingParts = {
  ropes: THREE.Mesh[]; seat: THREE.Mesh; branch: THREE.Mesh; ties: THREE.Group; seatMat: THREE.Material | null; glowMat: THREE.Material | null
  /** Shoe Kick's bale stood on end and a boot, from the Blender props, base at y = 0. */
  bale: THREE.Object3D | null; boot: THREE.Object3D | null; version: number
  /** The Blender medal flag: pole (y 0..1, stretched), gold ball top, pennant along +x (tinted). */
  flag?: { pole: Part; top: Part; cloth: Part } | null
}
type Part = { geometry: THREE.BufferGeometry; material: THREE.Material }

/** A copy of a model part sitting on y = 0, centred over the origin, scaled by s; meshes marked shared. */
function standing(src: THREE.Object3D | undefined, s: number, rotate?: (o: THREE.Object3D) => void) {
  if (!src) return null
  const o = src.clone(true)
  o.position.set(0, 0, 0)
  o.scale.setScalar(s)
  rotate?.(o)
  o.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(o)
  const g = new THREE.Group()
  o.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2)
  o.traverse((m) => { m.userData.shared = true; if ((m as THREE.Mesh).isMesh) m.castShadow = m.receiveShadow = true })
  g.add(o)
  return g
}

/** Puts the Blender rope, seat and limb on the swing's meshes and ties the ropes round the limb. */
function SwingModel({ parts, pivot, limb }: { parts: SwingParts; pivot: { x: number; y: number; z: number }; limb: { x: number; z: number } }) {
  const gltf = useGLTF(SWING_URL)
  const farm = useGLTF(FARM_PROPS_URL).scene
  const fish = useGLTF(FISH_URL).scene
  useEffect(() => {
    // The farm bale is 0.75 m round and 1.2 m long like Shoe Kick's, lying along x: stand it up.
    parts.bale = standing(farm.getObjectByName('bale'), 1, (o) => { o.rotation.z = Math.PI / 2 })
    parts.boot = standing(fish.getObjectByName('boot'), 0.28) // heel to toe 1 unit
    parts.version++
    return () => { parts.bale = parts.boot = null; parts.version++ }
  }, [farm, fish, parts])
  useEffect(() => {
    const rope = modelPart(gltf.scene, 'rope')
    const seat = modelPart(gltf.scene, 'seat')
    const branch = modelPart(gltf.scene, 'limb')
    const tie = modelPart(gltf.scene, 'tie')
    const fp = modelPart(gltf.scene, 'flag_pole'), ft = modelPart(gltf.scene, 'flag_top'), fc = modelPart(gltf.scene, 'flag_cloth')
    if (fp && ft && fc) { parts.flag = { pole: fp, top: ft, cloth: fc }; parts.version++ }
    const old = { rope: parts.ropes[0].geometry, seat: parts.seat.geometry, branch: parts.branch.geometry }
    if (rope) for (const r of parts.ropes) { r.geometry = rope.geometry; r.material = rope.material; r.castShadow = true }
    if (seat) {
      parts.seat.geometry = seat.geometry
      parts.seatMat = seat.material
      const glow = (seat.material as THREE.MeshStandardMaterial).clone()
      glow.color.set('#b8f0a8')
      glow.emissive.set('#3fae3a')
      glow.emissiveIntensity = 0.8
      parts.glowMat = glow
    }
    if (branch) { parts.branch.geometry = branch.geometry; parts.branch.material = branch.material }
    if (tie) {
      // Wound round the limb over each rope's top (the coil sits 0.2 m above the model's
      // origin), the drop running down into the rope.
      const axis = Y.clone().applyQuaternion(parts.branch.quaternion)
      for (const side of [-1, 1]) {
        const m = new THREE.Mesh(tie.geometry, tie.material)
        const top = new THREE.Vector3(pivot.x + limb.x * ROPE_GAP * side, pivot.y, pivot.z + limb.z * ROPE_GAP * side)
        const onLimb = parts.branch.position.clone().addScaledVector(axis, top.clone().sub(parts.branch.position).dot(axis))
        m.position.copy(onLimb).y -= 0.2
        m.rotation.y = -Math.atan2(limb.z, limb.x)
        m.castShadow = true
        parts.ties.add(m)
      }
    }
    return () => {
      for (const r of parts.ropes) { r.geometry = old.rope; r.material = mats.rope }
      parts.seat.geometry = old.seat
      parts.branch.geometry = old.branch
      parts.branch.material = mats.bark
      parts.seatMat = parts.glowMat = null
      parts.ties.clear()
      if (parts.flag) { parts.flag = null; parts.version++ }
    }
  }, [gltf, parts, pivot, limb])
  return null
}

/** Swing Jump's lines and flags, Shoe Kick's bale: rebuilt only when what's shown changes. */
function buildProps(g: THREE.Group, hm: Heightmap, launch: { x: number; z: number }, parts: SwingParts) {
  for (const c of g.children) c.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !o.userData.shared) (o as THREE.Mesh).geometry.dispose()
    if ((o as THREE.Sprite).isSprite) { const m = (o as THREE.Sprite).material; m.map?.dispose(); m.dispose() }
  })
  g.clear()
  const across = { x: -launch.z, z: launch.x }
  const yaw = Math.atan2(launch.x, launch.z)
  const ground = (x: number, z: number) => sampleHeight(hm, x, z)

  const flag = (dist: number, side: number, colour: string, height: number) => {
    const p = launchPoint(dist)
    const x = p.x + across.x * side, z = p.z + across.z * side, y = ground(x, z)
    if (parts.flag) {
      const f = parts.flag
      const pole = new THREE.Mesh(f.pole.geometry, f.pole.material)
      pole.position.set(x, y, z)
      pole.scale.y = height
      const top = new THREE.Mesh(f.top.geometry, f.top.material)
      top.position.set(x, y + height, z)
      const tint = (f.cloth.material as THREE.MeshStandardMaterial).clone()
      tint.color.set(colour)
      const cloth = new THREE.Mesh(f.cloth.geometry, tint)
      cloth.position.set(x, y + height - 0.04, z)
      cloth.rotation.y = Math.atan2(-launch.z, launch.x) // the pennant streams along the launch line
      for (const m of [pole, top, cloth]) { m.userData.shared = true; m.castShadow = true }
      g.add(pole, top, cloth)
      return
    }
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

    // Where each jump came down: a stake with a medal-coloured top, a ring on the grass and the distance.
    for (const pg of swingScene.pegs) {
      const y = ground(pg.x, pg.z)
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.45, 6), mats.stake)
      stake.position.set(pg.x, y + 0.2, pg.z)
      stake.castShadow = true
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshStandardMaterial({ color: pg.colour, roughness: 0.5 }))
      knob.position.set(pg.x, y + 0.45, pg.z)
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.3, 24), new THREE.MeshBasicMaterial({ color: pg.colour, transparent: true, opacity: 0.8, depthWrite: false }))
      ring.rotation.x = -Math.PI / 2
      ring.position.set(pg.x, y + 0.035, pg.z)
      const tag = labelSprite(`${pg.dist.toFixed(1)} m`, pg.colour)
      tag.position.set(pg.x, y + 0.8, pg.z)
      g.add(stake, knob, ring, tag)
    }

    // The best jump's flight, a faint golden arc to beat.
    const bt = swingScene.bestTrail
    if (bt && bt.length >= 12) {
      const pts: THREE.Vector3[] = []
      for (let i = 0; i < bt.length; i += 3) pts.push(new THREE.Vector3(bt[i], bt[i + 1] + 0.9, bt[i + 2]))
      const arc = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.min(80, pts.length * 2), 0.03, 6), mats.bestArc)
      arc.renderOrder = 1
      g.add(arc)
    }
  }

  if (swingScene.bale !== null) {
    const b = baleSpot()
    const mown = new THREE.Mesh(new THREE.CircleGeometry(BALE.radius + BALE.near, 32), mats.mown)
    mown.rotation.x = -Math.PI / 2
    mown.position.set(b.x, b.y + 0.03, b.z)
    g.add(mown)
    if (parts.bale) {
      const bale = parts.bale.clone(true)
      bale.position.set(b.x, b.y, b.z)
      g.add(bale)
    } else {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(BALE.radius, BALE.radius, BALE.height, 24), [mats.hay, mats.hayTop, mats.hayTop])
      body.position.set(b.x, b.y + BALE.height / 2, b.z)
      body.castShadow = body.receiveShadow = true
      g.add(body)
      for (const h of [0.3, 0.9]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(BALE.radius + 0.005, 0.012, 4, 32), mats.twine)
        ring.rotation.x = Math.PI / 2
        ring.position.set(b.x, b.y + h, b.z)
        g.add(ring)
      }
    }
    for (let i = 0; i < swingScene.bootsOnTop; i++) {
      const a = i * 2.4
      const boot = parts.boot ? parts.boot.clone(true) : new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.28), mats.boot)
      boot.position.set(b.x + Math.cos(a) * 0.35, b.y + BALE.height + (parts.boot ? 0 : 0.07), b.z + Math.sin(a) * 0.35)
      boot.rotation.y = a
      g.add(boot)
    }
  }
}
