import { useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { MAX_PARTICLES, juiceState, tickJuice, type ParticleKind, type Popup } from './fx'

/**
 * Draws the shared juice kit (fx.ts `juice`): clods, sparkles (and trail streaks),
 * dust puffs, and water drops and bubbles as four instanced meshes, flat shockwave rings, "+10" pop-up sprites, and the FOV
 * punch (added on top of whatever FOV the camera has, so the drone's own FOV
 * easing still works). Mounted once by <Games/>.
 */
const CAP = MAX_PARTICLES
const RINGS = 12
const POPUPS = 8

export function JuiceView() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const parts = useMemo(() => {
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const im = new THREE.InstancedMesh(geo, mat, CAP)
      im.frustumCulled = false
      im.count = 0
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3)
      return im
    }
    const clods = mk(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }))
    clods.castShadow = true
    const sparks = mk(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ toneMapped: false }))
    // Dust: soft, see-through blobs that don't hide each other's edges.
    const dust = mk(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.55, depthWrite: false }))
    dust.renderOrder = 1
    const water = mk(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0, transparent: true, opacity: 0.7 }))
    const ringGeo = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2)
    const rings = Array.from({ length: RINGS }, () => {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }))
      m.visible = false
      m.renderOrder = 2
      return m
    })
    const popups = Array.from({ length: POPUPS }, () => {
      const canvas = document.createElement('canvas')
      canvas.width = 256
      canvas.height = 128
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }))
      sp.visible = false
      sp.renderOrder = 10
      return { sp, canvas, tex, id: 0 }
    })
    return { clods, sparks, dust, water, rings, popups, o: new THREE.Object3D(), c: new THREE.Color(), fovAdded: 0 }
  }, [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    tickJuice(dt)
    const { clods, sparks, dust, water, o, c } = parts
    const meshFor: Record<ParticleKind, THREE.InstancedMesh> = { clod: clods, spark: sparks, streak: sparks, dust, drop: water, bubble: water }
    const n = new Map<THREE.InstancedMesh, number>([[clods, 0], [sparks, 0], [dust, 0], [water, 0]])
    for (const p of juiceState.particles) {
      const im = meshFor[p.kind]
      const i = n.get(im)!
      n.set(im, i + 1)
      const k = p.age / p.life
      const s = p.kind === 'clod' ? p.size * Math.min(1, (p.life - p.age) * 3)
        : p.kind === 'dust' ? p.size * (0.6 + 1.6 * k) * (1 - k * k)
        : p.kind === 'drop' || p.kind === 'bubble' ? p.size * Math.min(1, (p.life - p.age) * 6)
        : p.kind === 'streak' ? p.size * (1 - k)
        : p.size * (1 - k) * (0.8 + 0.4 * Math.sin(p.age * 40))
      o.position.set(p.x, p.y, p.z)
      o.rotation.set(p.spin, p.spin * 0.7, 0)
      o.scale.setScalar(Math.max(0.001, s))
      // Falling drops stretch along their fall.
      if (p.kind === 'drop') { o.rotation.set(0, 0, 0); o.scale.y *= 1.8 }
      o.updateMatrix()
      im.setMatrixAt(i, o.matrix)
      im.setColorAt(i, c.set(p.colour))
    }
    for (const [im, count] of n) {
      im.count = count
      im.instanceMatrix.needsUpdate = true
      if (im.instanceColor) im.instanceColor.needsUpdate = true
    }

    parts.rings.forEach((m, i) => {
      const r = juiceState.rings[i]
      m.visible = !!r
      if (!r) return
      const k = r.age / r.life
      m.position.set(r.x, r.y + 0.08, r.z)
      m.scale.setScalar(r.radius * (0.25 + 0.75 * (1 - Math.pow(1 - k, 3))))
      const mat = m.material as THREE.MeshBasicMaterial
      mat.color.set(r.colour)
      mat.opacity = 0.85 * (1 - k)
    })

    parts.popups.forEach((slot, i) => {
      const p = juiceState.popups[i]
      slot.sp.visible = !!p
      if (!p) return
      if (slot.id !== p.id) { slot.id = p.id; draw(slot, p) }
      const t = p.age
      const pop = t < 0.12 ? 0.6 + (t / 0.12) * 0.6 : 1.2 - Math.min(0.2, (t - 0.12) * 0.8)
      slot.sp.scale.set(1.3 * pop, 0.65 * pop, 1)
      slot.sp.position.set(p.x, p.y + t * 0.9, p.z)
      slot.sp.material.opacity = t > 0.6 ? 1 - (t - 0.6) / 0.35 : 1
    })

    // FOV punch: snap out, ease back. Only our own share is taken off again.
    const want = juiceState.fov
    juiceState.fov = want * Math.exp(-dt * 7)
    if (juiceState.fov < 0.02) juiceState.fov = 0
    const add = juiceState.fov
    if (camera.isPerspectiveCamera && (add !== parts.fovAdded)) {
      camera.fov += add - parts.fovAdded
      parts.fovAdded = add
      camera.updateProjectionMatrix()
    }
  })

  return (
    <>
      <primitive object={parts.clods} />
      <primitive object={parts.sparks} />
      <primitive object={parts.dust} />
      <primitive object={parts.water} />
      {parts.rings.map((m, i) => <primitive key={`r${i}`} object={m} />)}
      {parts.popups.map((p, i) => <primitive key={`p${i}`} object={p.sp} />)}
    </>
  )
}

function draw(slot: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }, p: Popup) {
  const g = slot.canvas.getContext('2d')
  if (!g) return
  g.clearRect(0, 0, 256, 128)
  g.textAlign = 'center'
  g.lineJoin = 'round'
  // Shrink long words to fit the 256 px canvas (an animal's name: "White-tailed deer").
  let size = 64
  g.font = `900 ${size}px Nunito, system-ui, sans-serif`
  while (size > 26 && g.measureText(p.text).width > 232) {
    size -= 4
    g.font = `900 ${size}px Nunito, system-ui, sans-serif`
  }
  g.lineWidth = Math.round(12 * size / 64)
  g.strokeStyle = '#3a2412'
  const y = p.sub ? 66 : 84
  g.strokeText(p.text, 128, y)
  g.fillStyle = p.colour
  g.fillText(p.text, 128, y)
  if (p.sub) {
    g.font = '800 30px Nunito, system-ui, sans-serif'
    g.lineWidth = 8
    g.strokeText(p.sub, 128, 110)
    g.fillStyle = '#fff3c4'
    g.fillText(p.sub, 128, 110)
  }
  slot.tex.needsUpdate = true
}
