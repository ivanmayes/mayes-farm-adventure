/**
 * How Haw's drone looks and how it helps you judge depth (Ivan, 2026-12-06:
 * "still tough to deal with the depth perception").
 *
 * The depth aids follow what flying and platform games do (Mario's drop shadow,
 * Ace Combat's flight-path marker, Halo's reticle that changes colour in range,
 * flight-sim race gates that always show where the next gate is):
 *  - a soft shadow on the ground right under the drone, and a thin stalk down to it,
 *    so you can compare its height with the ring's;
 *  - the same stalk and a ground circle under the next ring;
 *  - a flight-path marker on the next ring: where you'll cross its plane if you keep
 *    going this way. Green inside the hole, orange outside; the ring glows green and
 *    ticks when you're lined up.
 *
 * Also the drone model (shell, arms, motors, two-blade props that blur when they
 * spin, gimbal camera, skids, blinking lights, blue boost glow), the ghost of your
 * best run, the boost orbs, and the particles (prop wash dust, boost trail, ring
 * and orb bursts).
 */
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { useModel } from '../../scene/useModel'
import { modelPart } from '../../scene/modelPart'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { sfx } from '../../audio/sfx'
import { fx, juice } from '../fx'
import { waterLevelAt } from '../../world/water'
import { activeRun } from '../activities'
import { travelDir } from '../course'
import { DRONE, type DroneSim } from './sim'
import { pilot } from './pilot'
import { RING_RADIUS } from './courses'
import { droneAssist } from './assist'
import { droneEvents, droneRun } from './droneGames'
import { droneBoosts } from './boosts'
import { ghostAt } from './records'
import { motorHum, windRush } from './droneSound'

export const DRONE_SCALE = 1.4

// ---------------------------------------------------------------------------
// The flight-path marker: where the drone will cross the next ring's plane.

export interface RingAim {
  /** Where the line of flight meets the ring's plane. */
  hit: THREE.Vector3
  /** Distance from the ring's centre in its plane, metres. */
  off: number
  /** How far ahead along the line of flight, metres. */
  ahead: number
  inside: boolean
}

const aimTmp = { dir: new THREE.Vector3(), n: new THREE.Vector3(), d: new THREE.Vector3() }

/**
 * Where the drone's line of flight (its velocity, or its nose when nearly still)
 * meets the next ring's plane, up to `max` metres ahead. Null when there's no
 * ring, or it's behind you or too far.
 */
export function ringAim(sim: DroneSim, out: RingAim, max = 60): RingAim | null {
  const cr = droneRun.course
  if (!cr || cr.done || droneRun.landing) return null
  const g = cr.course.gates[cr.next], c = cr.centre(cr.next)
  const dir = aimTmp.dir
  if (sim.speed > 2) dir.copy(sim.vel).normalize()
  else dir.set(-Math.sin(sim.yaw), 0, -Math.cos(sim.yaw))
  const n = aimTmp.n.copy(travelDir(g.heading))
  // Either side of the ring counts, so use whichever way the plane faces you.
  const denom = dir.dot(n)
  if (Math.abs(denom) < 0.15) return null
  const t = aimTmp.d.subVectors(c, sim.pos).dot(n) / denom
  if (t <= 0 || t > max) return null
  out.hit.copy(sim.pos).addScaledVector(dir, t)
  out.off = out.hit.distanceTo(c)
  out.ahead = t
  out.inside = out.off <= g.width / 2
  return out
}

/** A soft round dot, for shadows and particles. */
function softDot(): THREE.Texture {
  const size = 64
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const g = cv.getContext('2d')!
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.5, 'rgba(255,255,255,0.6)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
let dotTex: THREE.Texture | null = null
const dot = () => (dotTex ??= softDot())

/** A vertical line from a point down to the ground, drawn through grass. */
function makeStalk(colour: string, opacity: number) {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
  const line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: colour, dashSize: 0.35, gapSize: 0.25, transparent: true, opacity, depthTest: false }))
  line.frustumCulled = false
  line.renderOrder = 19
  return line
}
function setStalk(line: THREE.Line, x: number, y0: number, y1: number, z: number) {
  const p = line.geometry.attributes.position as THREE.BufferAttribute
  p.setXYZ(0, x, y0, z)
  p.setXYZ(1, x, y1, z)
  p.needsUpdate = true
  line.computeLineDistances()
}

export function DepthAids({ hm, sim }: { hm: Heightmap; sim: DroneSim }) {
  const parts = useMemo(() => {
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: dot(), color: '#000000', transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.renderOrder = 2
    const stalk = makeStalk('#f6f1e4', 0.55)
    const ringStalk = makeStalk('#f0c86a', 0.6)
    const ringSpot = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1, 40),
      new THREE.MeshBasicMaterial({ color: '#f0c86a', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }),
    )
    ringSpot.rotation.x = -Math.PI / 2
    // The flight-path marker: a small diamond with a dot, drawn over everything.
    const markerMat = new THREE.MeshBasicMaterial({ color: '#7ee36b', transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, side: THREE.DoubleSide })
    const marker = new THREE.Group()
    const diamond = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 4), markerMat)
    const pip = new THREE.Mesh(new THREE.CircleGeometry(0.08, 12), markerMat)
    marker.add(diamond, pip)
    marker.renderOrder = 23
    diamond.renderOrder = pip.renderOrder = 23
    // Lined up: the next ring glows green.
    const glow = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.075, 8, 48),
      new THREE.MeshBasicMaterial({ color: '#7ee36b', transparent: true, opacity: 0.85, depthWrite: false }),
    )
    glow.renderOrder = 21
    return { shadow, stalk, ringStalk, ringSpot, marker, markerMat, glow }
  }, [])
  const camera = useThree((s) => s.camera)
  const aim = useMemo<RingAim>(() => ({ hit: new THREE.Vector3(), off: 0, ahead: 0, inside: false }), [])
  const was = useRef(false)

  useFrame(() => {
    const { shadow, stalk, ringStalk, ringSpot, marker, markerMat, glow } = parts
    const flying = pilot.active
    const chase = flying && pilot.camera === 'chase'
    // Drone shadow and stalk.
    const gy = sampleHeight(hm, sim.pos.x, sim.pos.z)
    const agl = sim.pos.y - gy
    shadow.visible = flying || agl > 0.5
    if (shadow.visible) {
      const s = 0.7 + Math.min(agl, 30) * 0.04
      shadow.scale.setScalar(s)
      shadow.position.set(sim.pos.x, gy + 0.06, sim.pos.z)
      ;(shadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.lerp(0.55, 0.2, Math.min(agl, 30) / 30)
    }
    stalk.visible = chase && agl > 1.2
    if (stalk.visible) setStalk(stalk, sim.pos.x, sim.pos.y - DRONE.radius, gy + 0.05, sim.pos.z)

    // Next ring: a circle on the ground under it and a stalk up to it.
    const cr = droneRun.course
    const next = flying && cr && !cr.done && !droneRun.landing ? cr.centre(cr.next) : null
    ringSpot.visible = ringStalk.visible = !!next
    const r = RING_RADIUS[droneAssist()]
    if (next) {
      const ry = sampleHeight(hm, next.x, next.z)
      ringSpot.position.set(next.x, ry + 0.08, next.z)
      ringSpot.scale.setScalar(r)
      setStalk(ringStalk, next.x, next.y - r, ry + 0.05, next.z)
    }

    // Flight-path marker and the lined-up glow.
    const a = next ? ringAim(sim, aim) : null
    marker.visible = !!a && chase
    const lined = !!a && a.inside && a.ahead < 45
    glow.visible = lined && !!next
    if (a) {
      marker.position.copy(a.hit)
      marker.quaternion.copy(camera.quaternion)
      marker.scale.setScalar(THREE.MathUtils.clamp(a.ahead / 15, 0.7, 2.2))
      markerMat.color.set(a.inside ? '#7ee36b' : '#ff9a3c')
    }
    if (glow.visible && next && cr) {
      const g = cr.course.gates[cr.next]
      const d = travelDir(g.heading)
      glow.position.copy(next)
      glow.rotation.set(0, Math.atan2(d.x, d.z), 0)
      glow.scale.setScalar(r)
    }
    if (lined && !was.current) sfx.tick()
    was.current = lined
  })

  return (
    <>
      <primitive object={parts.shadow} />
      <primitive object={parts.stalk} />
      <primitive object={parts.ringStalk} />
      <primitive object={parts.ringSpot} />
      <primitive object={parts.marker} />
      <primitive object={parts.glow} />
    </>
  )
}

// ---------------------------------------------------------------------------
// The drone model.

const ARMS = [[1, -1], [-1, -1], [1, 1], [-1, 1]] as const // front right, front left, back right, back left (-z is the nose)

/** The Blender model (scripts/blender/props/drone.py): body, prop_0..3, nav_0..3, stripe, strobe, lens. */
export const DRONE_URL = '/models/props/drone.glb'
useGLTF.preload(DRONE_URL)

export function buildDrone(ghost: boolean, model?: THREE.Object3D) {
  if (model) return buildFromModel(ghost, model)
  const g = new THREE.Group()
  const ghostMat = new THREE.MeshBasicMaterial({ color: '#bfe6ff', transparent: true, opacity: 0.28, depthWrite: false })
  const m = (colour: string, rough = 0.5, metal = 0.1) => (ghost ? ghostMat : new THREE.MeshStandardMaterial({ color: colour, roughness: rough, metalness: metal }))
  const shell = m('#e8792b', 0.45)
  const under = m('#2b2f34', 0.6)
  const carbon = m('#1d2024', 0.4, 0.3)
  const metal = m('#a9b0b6', 0.3, 0.8)
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, cast = true) => {
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.set(x, y, z)
    mesh.castShadow = cast && !ghost
    g.add(mesh)
    return mesh
  }
  // Body: rounded orange top shell over a dark belly, battery on top.
  add(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), shell).scale.set(0.085, 0.045, 0.14)
  add(new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), under).scale.set(0.085, 0.03, 0.14)
  add(new THREE.BoxGeometry(0.07, 0.03, 0.12), m('#3a3f45', 0.5), 0, 0.045, 0.03)
  const stripe = add(new THREE.BoxGeometry(0.072, 0.004, 0.02), ghost ? ghostMat : new THREE.MeshBasicMaterial({ color: '#34e05a' }), 0, 0.061, 0.06, false)
  // Gimbal camera under the nose.
  add(new THREE.SphereGeometry(0.03, 12, 10), carbon, 0, -0.025, -0.13)
  const lens = add(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 12), ghost ? ghostMat : new THREE.MeshStandardMaterial({ color: '#0d1a2a', roughness: 0.1, metalness: 0.6, emissive: '#1b3a66', emissiveIntensity: 0.6 }), 0, -0.025, -0.155, false)
  lens.rotation.x = Math.PI / 2
  // Skids.
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.008, 0.008, 0.18), carbon, s * 0.06, -0.075, 0)
    for (const z of [-0.05, 0.05]) {
      const leg = add(new THREE.BoxGeometry(0.008, 0.05, 0.008), carbon, s * 0.055, -0.05, z)
      leg.rotation.z = s * 0.25
    }
  }
  // Arms, motors, props, lights.
  const props: THREE.Group[] = []
  const blurs: THREE.Mesh[] = []
  const lights: THREE.Mesh[] = []
  const jets: THREE.Mesh[] = []
  const blurMat = ghost ? ghostMat : new THREE.MeshBasicMaterial({ color: '#dfe4e8', transparent: true, opacity: 0, depthWrite: false })
  const bladeMat = m('#26292d', 0.5)
  const jetMat = new THREE.MeshBasicMaterial({ color: '#6fd0ff', map: dot(), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })
  for (const [sx, sz] of ARMS) {
    const mx = sx * 0.16, mz = sz * 0.15
    const arm = add(new THREE.CylinderGeometry(0.009, 0.012, Math.hypot(mx, mz) - 0.04, 8), carbon, mx / 2, 0.005, mz / 2)
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(mx, 0, mz).normalize())
    add(new THREE.CylinderGeometry(0.02, 0.022, 0.03, 14), metal, mx, 0.02, mz)
    add(new THREE.CylinderGeometry(0.006, 0.006, 0.014, 8), metal, mx, 0.042, mz)
    const prop = new THREE.Group()
    prop.position.set(mx, 0.047, mz)
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.003, 0.018), bladeMat)
    blade.rotation.x = sz * 0.12
    prop.add(blade)
    g.add(prop)
    props.push(prop)
    const blur = new THREE.Mesh(new THREE.CircleGeometry(0.088, 28), blurMat)
    blur.rotation.x = -Math.PI / 2
    blur.position.set(mx, 0.048, mz)
    g.add(blur)
    blurs.push(blur)
    // Nav lights under the motors: red at the nose, green at the back.
    const light = add(new THREE.SphereGeometry(0.011, 8, 6), ghost ? ghostMat : new THREE.MeshBasicMaterial({ color: sz < 0 ? '#ff3b30' : '#34e05a' }), mx, -0.008, mz, false)
    lights.push(light)
    if (!ghost) {
      const jet = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.12), jetMat)
      jet.rotation.x = Math.PI / 2
      jet.position.set(mx, -0.03, mz)
      jet.visible = false
      g.add(jet)
      jets.push(jet)
    }
  }
  // Antenna.
  const ant = add(new THREE.CylinderGeometry(0.003, 0.003, 0.06, 6), carbon, 0.03, 0.08, 0.1, false)
  ant.rotation.x = -0.4
  const strobe = add(new THREE.SphereGeometry(0.008, 8, 6), ghost ? ghostMat : new THREE.MeshBasicMaterial({ color: '#ffffff' }), 0.03, 0.11, 0.115, false)
  return { group: g, props, blurs, lights, jets, shell, strobe, stripe, blurMat }
}

function buildFromModel(ghost: boolean, model: THREE.Object3D) {
  const g = new THREE.Group()
  const root = model.getObjectByName('drone') ?? model
  const m = root.clone(true)
  m.position.set(0, 0, 0)
  g.add(m)
  const ghostMat = new THREE.MeshBasicMaterial({ color: '#bfe6ff', transparent: true, opacity: 0.28, depthWrite: false })
  const basic = (color: string) => (ghost ? ghostMat : new THREE.MeshBasicMaterial({ color }))
  const meshesOf = (name: string) => {
    const out: THREE.Mesh[] = []
    m.getObjectByName(name)?.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh) })
    return out
  }
  let shell: THREE.Material = ghostMat
  m.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = !ghost
    if (ghost) mesh.material = ghostMat
    else {
      // own copies: the shell flashes red on a bump, per drone
      mesh.material = (mesh.material as THREE.Material).clone()
      if ((mesh.material as THREE.Material).name === 'shell') shell = mesh.material as THREE.Material
    }
  })
  const stripeMeshes = meshesOf('stripe')
  for (const s of stripeMeshes) s.material = basic('#34e05a')
  const strobeMeshes = meshesOf('strobe')
  for (const s of strobeMeshes) s.material = basic('#ffffff')
  const lights: THREE.Mesh[] = []
  const props: THREE.Object3D[] = []
  const blurs: THREE.Mesh[] = []
  const jets: THREE.Mesh[] = []
  const blurMat = ghost ? ghostMat : new THREE.MeshBasicMaterial({ color: '#dfe4e8', transparent: true, opacity: 0, depthWrite: false })
  const jetMat = new THREE.MeshBasicMaterial({ color: '#6fd0ff', map: dot(), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })
  ARMS.forEach(([, sz], i) => {
    for (const l of meshesOf(`nav_${i}`)) {
      l.material = basic(sz < 0 ? '#ff3b30' : '#34e05a')
      l.castShadow = false
      lights.push(l)
    }
    const prop = m.getObjectByName(`prop_${i}`)
    if (!prop) return
    props.push(prop)
    const blur = new THREE.Mesh(new THREE.CircleGeometry(0.088, 28), blurMat)
    blur.rotation.x = -Math.PI / 2
    blur.position.copy(prop.position).y += 0.001
    m.add(blur)
    blurs.push(blur)
    if (!ghost) {
      const jet = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.12), jetMat)
      jet.rotation.x = Math.PI / 2
      jet.position.set(prop.position.x, -0.03, prop.position.z)
      jet.visible = false
      m.add(jet)
      jets.push(jet)
    }
  })
  return { group: g, props, blurs, lights, jets, shell, strobe: strobeMeshes[0] ?? new THREE.Object3D(), stripe: stripeMeshes[0], blurMat }
}

/** The drone: Haw's orange quad. Leans with the sticks and the speed, banks into turns, props spin up with the throttle. */
export function DroneModel({ sim, flash }: { sim: DroneSim; flash: RefObject<{ flash: number }> }) {
  const { scene } = useGLTF(DRONE_URL)
  const parts = useMemo(() => buildDrone(false, scene), [scene])
  const spin = useRef(0)
  useFrame(({ clock }, dt) => {
    const g = parts.group
    g.position.copy(sim.pos)
    g.rotation.set(0, 0, 0)
    g.rotateY(sim.yaw)
    g.rotateX(sim.pitch)
    g.rotateZ(sim.roll)
    g.scale.setScalar(DRONE_SCALE)
    // Props: idle when sitting with the game on, faster with speed and climbing, flat out on boost.
    // During the countdown they spin up, a step per second, ready for Go.
    const run = activeRun()
    const countdown = pilot.active && run?.phase === 'countdown' ? run.countdown : 0
    const want = !pilot.active ? 0
      : countdown > 0 ? 20 + (3 - Math.min(3, countdown)) * 14
        : sim.grounded && sim.speed < 0.3 ? 25 : 55 + Math.min(sim.speed, 30) * 1.5 + Math.max(0, sim.vel.y) * 4 + (sim.boosting ? 30 : 0)
    spin.current += (want - spin.current) * (1 - Math.exp(-4 * dt))
    const blur = THREE.MathUtils.clamp((spin.current - 20) / 50, 0, 1)
    for (const p of parts.props) p.rotation.y += spin.current * dt
    motorHum(pilot.active ? spin.current : 0, sim.boosting)
    windRush(pilot.active ? sim.speed : 0)
    parts.blurMat.opacity = 0.35 * blur
    for (const p of parts.props) p.visible = blur < 0.95
    // Blinking lights: nav lights steady, the white strobe flashes.
    const t = clock.elapsedTime
    parts.strobe.visible = pilot.active && t % 1.2 < 0.08
    const jetCol = sim.freeBoostT > 0 ? '#f0c86a' : '#6fd0ff'
    for (const j of parts.jets) {
      ;(j.material as THREE.MeshBasicMaterial).color.set(jetCol)
      j.visible = sim.boosting
      j.scale.setScalar(0.8 + Math.random() * 0.5)
    }
    const shell = parts.shell as THREE.MeshStandardMaterial
    shell.emissive?.setRGB((flash.current?.flash ?? 0) * 2, 0, 0)
    g.visible = !(pilot.active && pilot.camera === 'fpv')
  })
  return <primitive object={parts.group} />
}

/** Your best run, flown again by a see-through drone (time trials only). */
export function GhostDrone() {
  const { scene } = useGLTF(DRONE_URL)
  const parts = useMemo(() => buildDrone(true, scene), [scene])
  const at = useMemo(() => [0, 0, 0, 0], [])
  useFrame((_, dt) => {
    const run = activeRun()
    const best = droneRun.best
    const p = run && run.phase === 'running' && best && pilot.active ? ghostAt(best.path, run.elapsed, at) : null
    parts.group.visible = !!p
    if (!p) return
    const g = parts.group
    g.position.set(p[0], p[1], p[2])
    g.rotation.set(0, p[3], 0)
    g.scale.setScalar(DRONE_SCALE)
    for (const pr of parts.props) pr.rotation.y += 70 * dt
  })
  return <primitive object={parts.group} />
}

// ---------------------------------------------------------------------------
// Boost orbs.

export function BoostOrbs() {
  const pool = useMemo(() => {
    const coreMat = new THREE.MeshBasicMaterial({ color: '#6fd0ff' })
    const haloMat = new THREE.MeshBasicMaterial({ color: '#3aa8ff', map: dot(), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })
    const chevMat = new THREE.MeshBasicMaterial({ color: '#e8f8ff', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
    const chev = new THREE.Shape()
    chev.moveTo(-0.35, -0.2); chev.lineTo(0, 0.15); chev.lineTo(0.35, -0.2); chev.lineTo(0.35, 0); chev.lineTo(0, 0.35); chev.lineTo(-0.35, 0); chev.closePath()
    const chevGeo = new THREE.ShapeGeometry(chev)
    return Array.from({ length: 16 }, () => {
      const g = new THREE.Group()
      g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1), coreMat))
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), haloMat)
      g.add(halo)
      const c1 = new THREE.Mesh(chevGeo, chevMat)
      c1.position.y = 0.75
      g.add(c1)
      g.visible = false
      return { g, halo, c1 }
    })
  }, [])
  // Blender gem core and bevelled chevron (dronekit.py) once loaded; the glow materials stay.
  const kit = useModel('/models/props/dronekit.glb')
  useEffect(() => {
    const core = kit && modelPart(kit, 'boost_core')
    const chev = kit && modelPart(kit, 'boost_chevron')
    if (!core || !chev) return
    for (const o of pool) {
      ;(o.g.children[0] as THREE.Mesh).geometry = core.geometry
      ;(o.c1 as THREE.Mesh).geometry = chev.geometry
    }
  }, [kit, pool])
  const camera = useThree((s) => s.camera)
  useFrame(({ clock }) => {
    const list = pilot.active ? droneBoosts.list : []
    const t = clock.elapsedTime
    pool.forEach((o, i) => {
      const b = list[i]
      o.g.visible = !!b && b.away === 0
      if (!o.g.visible || !b) return
      o.g.position.set(b.x, b.y + Math.sin(t * 2 + i) * 0.15, b.z)
      o.halo.quaternion.copy(camera.quaternion)
      o.c1.quaternion.copy(camera.quaternion)
      o.c1.position.y = 0.75 + ((t * 0.8 + i * 0.3) % 1) * 0.4
      o.g.scale.setScalar(1 + Math.sin(t * 5 + i) * 0.06)
    })
  })
  return <>{pool.map((o, i) => <primitive key={i} object={o.g} />)}</>
}

// ---------------------------------------------------------------------------
// Particles: prop wash dust, boost trail, ring and orb bursts.

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; grow: number; r: number; g: number; b: number; drag: number; gravity: number }
const MAXP = 260

export function DroneParticles({ hm, sim }: { hm: Heightmap; sim: DroneSim }) {
  const camera = useThree((s) => s.camera)
  const meshes = useMemo(() => {
    const make = (blending: THREE.Blending, opacity: number) => {
      const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: dot(), transparent: true, opacity, depthWrite: false, blending }), MAXP)
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 3), 3)
      m.frustumCulled = false
      m.count = 0
      return m
    }
    return { dust: make(THREE.NormalBlending, 0.45), glow: make(THREE.AdditiveBlending, 1) }
  }, [])
  const ps = useMemo(() => ({ dust: [] as P[], glow: [] as P[] }), [])
  // Shock rings: flat rings that face the camera and grow and fade from a ring pass or an orb.
  const shocks = useMemo(() => Array.from({ length: 8 }, () => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }))
    m.visible = false
    m.frustumCulled = false
    return { m, age: 1, life: 0.5, size: 1 }
  }), [])
  const shock = (x: number, y: number, z: number, colour: string, size: number) => {
    const s0 = shocks.reduce((a, b) => (b.age / b.life > a.age / a.life ? b : a))
    s0.m.position.set(x, y, z)
    ;(s0.m.material as THREE.MeshBasicMaterial).color.set(colour)
    s0.age = 0
    s0.size = size
    s0.m.visible = true
  }
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), s: new THREE.Vector3(), p: new THREE.Vector3(), c: new THREE.Color(), acc: { dust: 0, trail: 0, ripple: 0, streak: 0 } }), [])

  const emit = (list: P[], p: Partial<P> & { x: number; y: number; z: number }, colour: string) => {
    if (list.length >= MAXP) list.shift()
    tmp.c.set(colour)
    list.push({ vx: 0, vy: 0, vz: 0, age: 0, life: 0.8, size: 0.3, grow: 0, drag: 1, gravity: 0, ...p, r: tmp.c.r, g: tmp.c.g, b: tmp.c.b })
  }
  const burst = (x: number, y: number, z: number, colour: string, n: number, speed: number) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.5) * Math.PI
      const v = speed * (0.6 + Math.random() * 0.6)
      emit(ps.glow, { x, y, z, vx: Math.cos(a) * Math.cos(e) * v, vy: Math.sin(e) * v, vz: Math.sin(a) * Math.cos(e) * v, life: 0.7 + Math.random() * 0.4, size: 0.35, grow: -0.3, drag: 2.5 }, colour)
    }
  }

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    // Events from the game: rings, orbs, misses.
    while (droneEvents.length) {
      const e = droneEvents.shift()!
      if (e.kind === 'ring') {
        // Bigger on a Perfect, bigger still as the streak grows.
        const k = e.perfect ? 1 + Math.min(e.streak ?? 0, 8) * 0.12 : 0.6
        burst(e.x, e.y, e.z, e.perfect ? '#fff1b0' : '#f0c86a', Math.round(46 * k), 7 * k)
        shock(e.x, e.y, e.z, e.perfect ? '#fff1b0' : '#f0c86a', 3 + 4 * k)
        juice.flash(e.perfect ? 0.35 : 0.18, e.perfect ? '#fff4c8' : '#f0c86a')
        if (e.perfect) juice.punchFov(4 + Math.min(e.streak ?? 0, 8) * 0.5)
      } else if (e.kind === 'boost') {
        burst(e.x, e.y, e.z, '#6fd0ff', 40, 6)
        shock(e.x, e.y, e.z, '#6fd0ff', 5)
        juice.flash(0.3, '#9fe2ff')
      } else if (e.kind === 'turbo') {
        burst(e.x, e.y, e.z, '#f0c86a', 90, 10)
        shock(e.x, e.y, e.z, '#ffe38a', 10)
        juice.flash(0.5, '#ffe38a')
        juice.punchFov(12)
      } else if (e.kind === 'shave') {
        burst(e.x, e.y, e.z, '#ffffff', 16, 4)
        juice.punchFov(3)
      } else if (e.kind === 'crash') {
        // Bits knocked off: dark chips that fall, and a puff.
        for (let i = 0; i < 14; i++) {
          const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 3
          emit(ps.dust, { x: e.x, y: e.y, z: e.z, vx: Math.cos(a) * v, vy: 1 + Math.random() * 3, vz: Math.sin(a) * v, life: 0.9, size: 0.12, grow: -0.5, drag: 0.6, gravity: 9 }, i % 3 ? '#2b2f34' : '#e8792b')
        }
        emit(ps.dust, { x: e.x, y: e.y, z: e.z, life: 0.8, size: 0.6, grow: 1.5, drag: 2 }, '#b59a76')
      } else burst(e.x, e.y, e.z, '#ff7a4a', 12, 3)
    }
    if (pilot.active) {
      // Prop wash: dust blown out over the ground when low.
      const gy = sampleHeight(hm, sim.pos.x, sim.pos.z)
      const agl = sim.pos.y - gy
      // Over water the wash makes rings on the surface instead of dust.
      const wl = waterLevelAt(sim.pos.x, sim.pos.z)
      if (wl > -Infinity && sim.pos.y - wl < 4) {
        tmp.acc.ripple += dt * 5 * (1 - (sim.pos.y - wl) / 4)
        if (tmp.acc.ripple >= 1) { tmp.acc.ripple = 0; fx.ripple(sim.pos.x, wl + 0.02, sim.pos.z, 0.5 + Math.random() * 0.4) }
      } else if (agl < 3.5 && !sim.grounded) {
        tmp.acc.dust += dt * 40 * (1 - agl / 3.5)
        while (tmp.acc.dust >= 1) {
          tmp.acc.dust--
          const a = Math.random() * Math.PI * 2, r = 0.3 + Math.random() * 0.4, v = 2 + Math.random() * 2
          emit(ps.dust, { x: sim.pos.x + Math.cos(a) * r, y: gy + 0.15, z: sim.pos.z + Math.sin(a) * r, vx: Math.cos(a) * v, vy: 0.3 + Math.random() * 0.4, vz: Math.sin(a) * v, life: 0.9, size: 0.35, grow: 1.2, drag: 2 }, '#b59a76')
        }
      }
      // Boosting: specks of air rushing past the camera.
      if (sim.boosting && sim.speed > 8) {
        tmp.acc.streak += dt * 60
        const sp = sim.speed, vx = sim.vel.x / sp, vy = sim.vel.y / sp, vz = sim.vel.z / sp
        while (tmp.acc.streak >= 1) {
          tmp.acc.streak--
          const a = Math.random() * Math.PI * 2, r = 1.2 + Math.random() * 2.2, ahead = 6 + Math.random() * 6
          // A point ahead of the drone, off to the side of its line of flight.
          const ox = Math.cos(a) * r, oy = Math.sin(a) * r * 0.7
          const px = sim.pos.x + vx * ahead + (-vz) * ox, pz = sim.pos.z + vz * ahead + vx * ox
          emit(ps.glow, { x: px, y: sim.pos.y + vy * ahead + oy, z: pz, vx: -vx * sp * 0.8, vy: -vy * sp * 0.8, vz: -vz * sp * 0.8, life: 0.35, size: 0.07, grow: 0, drag: 0 }, sim.freeBoostT > 0 ? '#ffe38a' : '#cfefff')
        }
      }
      // Boost: blue sparks out the back.
      if (sim.boosting) {
        tmp.acc.trail += dt * 70
        const fwx = -Math.sin(sim.yaw), fz = -Math.cos(sim.yaw)
        while (tmp.acc.trail >= 1) {
          tmp.acc.trail--
          const j = () => (Math.random() - 0.5) * 0.25
          emit(ps.glow, { x: sim.pos.x - fwx * 0.35 + j(), y: sim.pos.y - 0.05 + j(), z: sim.pos.z - fz * 0.35 + j(), vx: sim.vel.x * 0.3 - fwx * 2, vy: -0.3, vz: sim.vel.z * 0.3 - fz * 2, life: 0.45, size: 0.22, grow: -0.3, drag: 1 }, Math.random() < 0.3 ? '#ffffff' : sim.freeBoostT > 0 ? '#f0c86a' : '#6fd0ff')
        }
      }
    }
    for (const sh of shocks) {
      if (!sh.m.visible) continue
      sh.age += dt
      const f = sh.age / sh.life
      if (f >= 1) { sh.m.visible = false; continue }
      sh.m.scale.setScalar(0.5 + sh.size * (1 - (1 - f) * (1 - f)))
      sh.m.quaternion.copy(camera.quaternion)
      ;(sh.m.material as THREE.MeshBasicMaterial).opacity = 1 - f
    }
    for (const key of ['dust', 'glow'] as const) {
      const list = ps[key], mesh = meshes[key]
      let n = 0
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i]
        p.age += dt
        if (p.age >= p.life) { list.splice(i, 1); continue }
        const k = Math.exp(-p.drag * dt)
        p.vx *= k; p.vy *= k; p.vz *= k
        p.vy -= p.gravity * dt
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt
      }
      for (const p of list) {
        const f = p.age / p.life
        const size = Math.max(0.01, p.size * (1 + p.grow * f) * (key === 'dust' ? 1 - f * 0.6 : 1 - f))
        tmp.m.compose(tmp.p.set(p.x, p.y, p.z), camera.quaternion, tmp.s.setScalar(size))
        mesh.setMatrixAt(n, tmp.m)
        // Fade: glows darken (additive), dust shrinks.
        const fade = key === 'glow' ? 1 - f : 1
        mesh.setColorAt(n, tmp.c.setRGB(p.r * fade, p.g * fade, p.b * fade))
        n++
      }
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  })
  return (
    <>
      <primitive object={meshes.dust} />
      <primitive object={meshes.glow} />
      {shocks.map((sh, i) => <primitive key={i} object={sh.m} />)}
    </>
  )
}
