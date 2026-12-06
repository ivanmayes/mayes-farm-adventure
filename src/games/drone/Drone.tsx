import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { frameInput } from '../../controls/frameInput'
import { registerGameState, TEST_MODE } from '../../debug/testHooks'
import { seeThrough } from '../../scene/seeThrough'
import { sfx } from '../../audio/sfx'
import { activeRun, shout } from '../activities'
import { fx } from '../fx'
import { registerInteractable } from '../interact'
import { useTime } from '../../world/time'
import { world as worldStore } from '../../world/store'
import { DroneSim, aimDir, NO_CONTROLS, type DroneControls } from './sim'
import { pilot } from './pilot'
import { PAD, DRONE_COURSES } from './courses'
import { droneAssist } from './assist'
import { droneRun, droneShooting, guideTarget, DART } from './droneGames'
import { gateCentre, travelDir } from '../course'

/** Chase camera: metres behind and above the drone. */
const CHASE = { dist: 4.2, height: 1.2 }
/** Chase cam looks down this much (rad); the aim pitch adds it back so darts fly where the camera points. */
const CHASE_PITCH = 0.18
/** See-through hole radius around the line from the camera to the drone, metres. */
const CUTOUT = 1.6
/** The crosshair sits where a dart would be this far out. */
const CROSSHAIR_AT = 25

/**
 * Haw's drone in the scene: the pad, the drone model, flying it from the
 * controls while a drone game runs, its chase / nose camera, the see-through
 * hole in the trees, the guide line to the next ring and the dart crosshair.
 * Mount inside <Physics>.
 */
export function Drone({ hm }: { hm: Heightmap }) {
  const { world, rapier } = useRapier()
  const camera = useThree((s) => s.camera)
  const sim = useMemo(() => new DroneSim(rapier, world, hm, PAD), [rapier, world, hm])
  useEffect(() => {
    pilot.sim = sim
    return () => {
      if (pilot.sim === sim) pilot.sim = null
      world.removeCollider(sim.collider, false)
      world.removeCharacterController(sim.controller)
    }
  }, [sim, world])

  const tmpTarget = useMemo(() => new THREE.Vector3(), [])
  const st = useRef({ pitch: -CHASE_PITCH, camPos: new THREE.Vector3(), snap: true, bumps: 0, leafHits: 0, homing: false, ceiling: false, flash: 0, wasActive: false })
  useEffect(() => registerGameState('drone', () => {
    const r2 = (n: number) => Math.round(n * 100) / 100
    return {
      piloting: pilot.active,
      position: [r2(sim.pos.x), r2(sim.pos.y), r2(sim.pos.z)],
      aboveGround: r2(sim.aboveGround),
      speed: r2(sim.speed),
      assist: droneAssist(),
      camera: pilot.camera,
      bumps: sim.bumps,
      inLeaves: sim.inLeaves,
      cutout: seeThrough.radius.value,
      seeThroughPrograms: seeThrough.compiled,
      landing: droneRun.landing,
      nextRing: droneRun.course ? droneRun.course.next : null,
      // What the player sees on screen: which way the drone faces and where the next ring (or the pad) is.
      yaw: r2(sim.yaw),
      target: guideTarget(hm, tmpTarget)?.toArray().map(r2) ?? null,
      leafHits: sim.leafHits,
      homing: sim.homing,
    }
  }), [sim, hm, tmpTarget])

  // Tests: put the drone just before a ring of the running course (window.__drone.toRing(i)).
  useEffect(() => {
    if (!TEST_MODE) return
    const w = window as unknown as { __drone?: unknown }
    w.__drone = {
      toRing: (i: number) => {
        const cr = droneRun.course
        if (!cr) return false
        const g = cr.course.gates[i], c = gateCentre(hm, g), d = travelDir(g.heading)
        sim.place(c.x - d.x * 9, c.z - d.z * 9, g.heading, 0)
        sim.pos.y = c.y
        sim.prev.copy(sim.pos)
        cr.next = i
        st.current.snap = true
        return true
      },
      courses: DRONE_COURSES.map((c) => c.id),
      /** Something to press E on at (x, z); returns how often it was used. */
      bait: (x: number, z: number) => {
        bait.off()
        bait.uses = 0
        bait.off = registerInteractable({ id: 'test:bait', x, z, radius: 3, label: () => 'bait', use: () => { bait.uses++ } })
      },
      baitUses: () => bait.uses,
    }
    const bait = { uses: 0, off: () => {} }
    return () => { bait.off(); delete w.__drone }
  }, [sim, hm])

  // ---- Fly, before the games tick (-5) so ring crossings see this frame's move ----
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    const s = st.current
    if (!pilot.active) {
      if (s.wasActive) { seeThrough.radius.value = 0; s.wasActive = false }
      droneShooting.held = false
      return
    }
    // Tour or free camera would take the camera while the sticks still fly the drone: not while piloting.
    if (worldStore().mode !== 'walk') worldStore().setMode('walk')
    if (!s.wasActive) { s.wasActive = true; s.snap = true; s.pitch = -CHASE_PITCH; s.bumps = sim.bumps; s.leafHits = sim.leafHits }
    const inp = frameInput
    const a = inp.actions
    // F / pad Y: chase or nose camera. (A quick double tap of Space or A also sends it: that's just climbing.)
    if (a.has('toggleFly') && !a.has('doubleTap')) pilot.camera = pilot.camera === 'chase' ? 'fpv' : 'chase'
    s.pitch = THREE.MathUtils.clamp(s.pitch - inp.lookY, -0.9, 0.5)
    const running = activeRun()?.phase === 'running'
    const c: DroneControls = running
      ? { moveX: inp.moveX, moveY: inp.moveY, turn: -inp.lookX, vertical: (inp.up ? 1 : 0) - (inp.down ? 1 : 0), boost: inp.sprint }
      : NO_CONTROLS
    sim.winter = useTime.getState().season === 'winter'
    sim.step(dt, c, droneAssist())
    droneShooting.held = running && inp.fireHeld
    droneShooting.pitch = pilot.camera === 'fpv' ? s.pitch : s.pitch + CHASE_PITCH

    // Feedback: knocks, leaves, limits.
    if (sim.bumps > s.bumps) { sfx.thunk(0.8); s.flash = 0.35 }
    s.bumps = sim.bumps
    if (sim.leafHits > s.leafHits) { sfx.rustle(); fx.pop(sim.pos.x, sim.pos.y, sim.pos.z, '#6f9a3c', 0.9) }
    s.leafHits = sim.leafHits
    if (sim.homing && !s.homing) shout('Too far! Heading home')
    s.homing = sim.homing
    if (sim.atCeiling && !s.ceiling) shout("Can't go higher")
    s.ceiling = sim.atCeiling
    s.flash = Math.max(0, s.flash - dt)
  }, -6)

  // ---- Camera and see-through (the player leaves the camera alone while piloting) ----
  const tmp = useMemo(() => ({ fwd: new THREE.Vector3(), want: new THREE.Vector3(), look: new THREE.Vector3(), near: new THREE.Vector3() }), [])
  useFrame((_, rawDt) => {
    if (!pilot.active) return
    const dt = Math.min(rawDt, 1 / 20)
    const s = st.current
    const fwd = aimDir(sim.yaw, s.pitch, tmp.fwd)
    if (pilot.camera === 'fpv') {
      camera.position.copy(sim.pos).addScaledVector(fwd, 0.3)
      camera.lookAt(tmp.look.copy(camera.position).add(fwd))
      seeThrough.radius.value = 0
      s.snap = true
      return
    }
    // Behind and a little above, looking past the drone the way it faces.
    const want = tmp.want.copy(sim.pos).addScaledVector(fwd, -CHASE.dist)
    want.y += CHASE.height
    const ground = Math.max(sampleHeight(hm, want.x, want.z), sampleHeight(hm, (want.x + sim.pos.x) / 2, (want.z + sim.pos.z) / 2)) + 0.5
    if (want.y < ground) want.y = ground
    if (s.snap) s.camPos.copy(want)
    else s.camPos.lerp(want, 1 - Math.exp(-dt * 8))
    s.snap = false
    camera.position.copy(s.camPos)
    camera.lookAt(tmp.look.copy(sim.pos).addScaledVector(fwd, 3))
    // Clear the trees from the camera to just short of the drone.
    seeThrough.from.value.copy(camera.position)
    const toCam = tmp.near.copy(camera.position).sub(sim.pos)
    const len = toCam.length()
    seeThrough.to.value.copy(sim.pos).addScaledVector(toCam, Math.min(1, len * 0.3) / Math.max(len, 1e-3))
    seeThrough.radius.value = CUTOUT
  })

  return (
    <>
      <Pad hm={hm} />
      <DroneModel sim={sim} flash={st} />
      <GuideLine hm={hm} sim={sim} />
      <Crosshair sim={sim} />
    </>
  )
}

/** The orange launch mat with a white H. */
function Pad({ hm }: { hm: Heightmap }) {
  const y = useMemo(() => sampleHeight(hm, PAD.x, PAD.z), [hm])
  return (
    <group position={[PAD.x, y + 0.03, PAD.z]}>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[PAD.radius, 40]} />
        <meshStandardMaterial color="#e8792b" roughness={0.8} />
      </mesh>
      {[[-0.55, 0, 0.18, 1.5], [0.55, 0, 0.18, 1.5], [0, 0, 1.1, 0.18]].map(([x, z, w, d], i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[x, 0.01, z]}>
          <planeGeometry args={[w, d]} />
          <meshBasicMaterial color="#f6f1e4" />
        </mesh>
      ))}
    </group>
  )
}

const DRONE_SCALE = 1.4

/** A small grey quad: body, four arms, spinning prop discs, red lights at the front, green at the back. */
function DroneModel({ sim, flash }: { sim: DroneSim; flash: RefObject<{ flash: number }> }) {
  const group = useRef<THREE.Group>(null)
  const props = useRef<THREE.Mesh[]>([])
  const body = useMemo(() => new THREE.MeshStandardMaterial({ color: '#6c7176', roughness: 0.5, metalness: 0.2 }), [])
  const arms = useMemo(() => [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const, [])
  useFrame((_, dt) => {
    const g = group.current
    if (!g) return
    g.position.copy(sim.pos)
    g.rotation.set(0, 0, 0)
    g.rotateY(sim.yaw)
    g.rotateX(sim.pitch)
    g.rotateZ(sim.roll)
    const spin = pilot.active ? 60 : 0
    for (const p of props.current) if (p) p.rotation.y += spin * dt
    body.emissive.setRGB((flash.current?.flash ?? 0) * 2, 0, 0)
    g.visible = !(pilot.active && pilot.camera === 'fpv')
  })
  return (
    <group ref={group} scale={DRONE_SCALE}>
      <mesh material={body} castShadow>
        <boxGeometry args={[0.16, 0.07, 0.24]} />
      </mesh>
      <mesh position={[0, -0.01, -0.13]}>
        <boxGeometry args={[0.06, 0.05, 0.04]} />
        <meshStandardMaterial color="#1d2024" roughness={0.3} />
      </mesh>
      {arms.map(([x, z], i) => (
        <group key={i} position={[x * 0.13, 0.01, z * 0.13]}>
          <mesh material={body} rotation-y={Math.atan2(x, z)} position={[-x * 0.05, 0, -z * 0.05]}>
            <boxGeometry args={[0.025, 0.02, 0.16]} />
          </mesh>
          <mesh ref={(m) => { if (m) props.current[i] = m }} position={[0, 0.03, 0]}>
            <cylinderGeometry args={[0.075, 0.075, 0.004, 20]} />
            <meshBasicMaterial color="#d9dde0" transparent opacity={0.35} depthWrite={false} />
          </mesh>
          <mesh position={[0, -0.02, 0]}>
            <sphereGeometry args={[0.012, 8, 6]} />
            <meshBasicMaterial color={z < 0 ? '#ff3b30' : '#34e05a'} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/** A dashed line from the drone to the next ring (or the pad when it's time to land), drawn over everything. */
function GuideLine({ hm, sim }: { hm: Heightmap; sim: DroneSim }) {
  const line = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
    const l = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: '#f0c86a', dashSize: 0.6, gapSize: 0.4, transparent: true, opacity: 0.85, depthTest: false }))
    l.frustumCulled = false
    l.renderOrder = 21
    return l
  }, [])
  const v = useMemo(() => ({ target: new THREE.Vector3(), d: new THREE.Vector3(), from: new THREE.Vector3() }), [])
  useFrame(() => {
    const target = v.target
    const t = pilot.active ? guideTarget(hm, target) : null
    line.visible = !!t && pilot.camera === 'chase'
    if (!t) return
    const pos = line.geometry.attributes.position as THREE.BufferAttribute
    // Start a little ahead of the drone so the line doesn't sit on top of it.
    const d = v.d.copy(t).sub(sim.pos)
    const from = v.from.copy(sim.pos).addScaledVector(d, Math.min(0.9, 0.8 / Math.max(d.length(), 0.01)))
    pos.setXYZ(0, from.x, from.y, from.z)
    pos.setXYZ(1, t.x, t.y, t.z)
    pos.needsUpdate = true
    line.computeLineDistances()
  })
  return <primitive object={line} />
}

/** Balloon Pop: a ring where the darts are going. */
function Crosshair({ sim }: { sim: DroneSim }) {
  const mesh = useMemo(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 32), new THREE.MeshBasicMaterial({ color: '#f6f1e4', depthTest: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide }))
    m.renderOrder = 22
    m.frustumCulled = false
    return m
  }, [])
  const aim = useMemo(() => new THREE.Vector3(), [])
  const camera = useThree((s) => s.camera)
  useFrame(() => {
    mesh.visible = pilot.active && (activeRun()?.spec.id ?? '').startsWith('drone-balloons')
    if (!mesh.visible) return
    const fwd = aimDir(sim.yaw, droneShooting.pitch, aim)
    const time = CROSSHAIR_AT / DART.speed
    mesh.position.copy(sim.pos).addScaledVector(fwd, CROSSHAIR_AT)
    mesh.position.y -= 0.5 * DART.gravity * time * time
    mesh.lookAt(camera.position)
  })
  return <primitive object={mesh} />
}
