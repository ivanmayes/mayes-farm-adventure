import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { frameInput } from '../../controls/frameInput'
import { registerGameState, TEST_MODE } from '../../debug/testHooks'
import { seeThrough } from '../../scene/seeThrough'
import { useModel } from '../../scene/useModel'
import { sfx } from '../../audio/sfx'
import { activeRun, cancelActivity, dismissResult, shout, startActivity, useActivityHud } from '../activities'
import { fx, juice, juiceSettings } from '../fx'
import { registerInteractable } from '../interact'
import { useTime } from '../../world/time'
import { world as worldStore } from '../../world/store'
import { DroneSim, aimDir, NO_CONTROLS, type DroneControls } from './sim'
import { pilot } from './pilot'
import { PAD, DRONE_COURSES } from './courses'
import { droneAssist, useDroneAssist, ASSIST_SIGN } from './assist'
import { droneEvents, droneRun, droneShooting, guideTarget, DART } from './droneGames'
import { gateCentre, travelDir } from '../course'
import { BoostOrbs, DepthAids, DroneModel, DroneParticles, GhostDrone, ringAim, type RingAim } from './DroneVisuals'
import { droneBoosts } from './boosts'
import { droneHud } from './hudState'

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
  const tmpAim = useMemo<RingAim>(() => ({ hit: new THREE.Vector3(), off: 0, ahead: 0, inside: false }), [])
  const st = useRef({ pitch: -CHASE_PITCH, camPos: new THREE.Vector3(), snap: true, bumps: 0, leafHits: 0, homing: false, ceiling: false, flash: 0, wasActive: false, fovAdd: 0, fovAdded: 0, shake: 0, camYaw: 0, boosting: false })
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
      boosting: sim.boosting,
      turbo: r2(sim.turboT),
      tilt: [r2(sim.pitch), r2(sim.roll)],
      boosts: droneBoosts.list.map((b) => [r2(b.x), r2(b.y), r2(b.z), b.away > 0 ? 0 : 1]),
      boostsTaken: droneBoosts.taken,
      ghost: !!droneRun.best,
      fov: r2((camera as THREE.PerspectiveCamera).fov),
      // The flight-path marker on the next ring: lined up (inside) or not, and how far off.
      aim: (() => { const a = ringAim(sim, tmpAim); return a ? { inside: a.inside, off: r2(a.off), ahead: r2(a.ahead) } : null })(),
    }
  }), [sim, hm, tmpTarget, camera, tmpAim])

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
      // On the results card, the same key goes again straight away.
      const a = frameInput.actions
      const again = (a.has('lastGate') && !frameInput.down) || (a.has('emote1') && frameInput.gamepad)
      if (again && droneRun.lastId && useActivityHud.getState().result && !activeRun()) {
        dismissResult()
        startActivity(droneRun.lastId)
      }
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
    if (sim.bumps > s.bumps) {
      sfx.thunk(0.8)
      s.flash = 0.35
      s.shake = 0.5
      juice.flash(0.45, '#ff3020')
      droneEvents.push({ kind: 'crash', x: sim.pos.x, y: sim.pos.y, z: sim.pos.z })
    }
    // Boost kicking in: the view punches out.
    if (sim.boosting && !s.boosting) juice.punchFov(sim.turboT > 0 || sim.freeBoostT > 0 ? 12 : 8)
    s.boosting = sim.boosting
    // Backspace (or pad D-pad up): start this course again, right now.
    const r = activeRun()
    if (r && r.spec.id.startsWith('drone-') && ((a.has('lastGate') && !inp.down) || (a.has('emote1') && inp.gamepad))) {
      const id = r.spec.id
      cancelActivity()
      startActivity(id)
      shout('Again!')
    }
    s.bumps = sim.bumps
    if (sim.leafHits > s.leafHits) { sfx.rustle(); fx.pop(sim.pos.x, sim.pos.y, sim.pos.z, '#6f9a3c', 0.9) }
    s.leafHits = sim.leafHits
    if (sim.homing && !s.homing) shout('Too far! Heading home')
    s.homing = sim.homing
    if (sim.atCeiling && !s.ceiling) shout("Can't go higher")
    s.ceiling = sim.atCeiling
    s.flash = Math.max(0, s.flash - dt)
  }, -6)

  // ---- The cockpit HUD's numbers, and the arrow to the next ring when it's off screen ----
  const updateHud = () => {
    const h = droneHud
    h.active = true
    h.speed = sim.speed
    h.height = sim.aboveGround
    h.battery = sim.battery
    h.turbo = sim.turboT
    h.boosting = sim.boosting
    h.gold = sim.freeBoostT > 0
    h.streak = droneRun.streak
    const t = guideTarget(hm, tmp.ring)
    if (!t) { h.arrow = null; return }
    const p = t.clone().project(camera)
    const behind = p.z > 1
    if (!behind && Math.abs(p.x) < 0.92 && Math.abs(p.y) < 0.88) { h.arrow = null; return }
    let x = behind ? -p.x : p.x, y = behind ? -p.y : p.y
    if (behind && Math.abs(x) < 1e-3 && Math.abs(y) < 1e-3) y = -1
    h.arrow = { angle: Math.atan2(y, x), dist: t.distanceTo(sim.pos) }
  }

  // ---- Camera and see-through (the player leaves the camera alone while piloting) ----
  const tmp = useMemo(() => ({ fwd: new THREE.Vector3(), want: new THREE.Vector3(), look: new THREE.Vector3(), near: new THREE.Vector3(), dir: new THREE.Vector3(), ring: new THREE.Vector3(), ray: new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }) }), [rapier])
  /** How far from the drone toward `to` the camera can go before it would be inside a rock, trunk or the ground. */
  const clearTo = (to: THREE.Vector3): number => {
    const d = tmp.dir.copy(to).sub(sim.pos)
    const len = d.length()
    if (len < 1e-3) return len
    d.divideScalar(len)
    tmp.ray.origin = { x: sim.pos.x, y: sim.pos.y, z: sim.pos.z }
    tmp.ray.dir = { x: d.x, y: d.y, z: d.z }
    const hit = world.castRay(tmp.ray, len + 0.4, true, undefined, undefined, sim.collider)
    return hit ? Math.max(0.6, hit.timeOfImpact - 0.4) : len
  }
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    const s = st.current
    // Speed feel: the view widens with speed, and a lot on boost.
    // Added on top of the camera's FOV as a change, like JuiceView's punch, so the two stack.
    const cam = camera as THREE.PerspectiveCamera
    const wantAdd = pilot.active && pilot.camera === 'chase' ? Math.min(sim.speed, 30) * 0.15 + (sim.boosting ? 12 : 0) : 0
    const add = s.fovAdd + (wantAdd - s.fovAdd) * (1 - Math.exp(-5 * dt))
    const next = Math.abs(add - wantAdd) < 0.02 ? wantAdd : add
    if (next !== s.fovAdded) {
      cam.fov += next - s.fovAdded
      s.fovAdded = next
      cam.updateProjectionMatrix()
    }
    s.fovAdd = next
    if (!pilot.active) { droneHud.active = false; return }
    s.shake = Math.max(0, s.shake - dt)
    const fwd = aimDir(sim.yaw, s.pitch, tmp.fwd)
    if (pilot.camera === 'fpv') {
      camera.position.copy(sim.pos).addScaledVector(fwd, 0.3)
      camera.lookAt(tmp.look.copy(camera.position).add(fwd))
      // The horizon tilts with the drone, a bit less than the body so it doesn't make you seasick.
      camera.rotateZ(sim.roll * 0.6)
      seeThrough.radius.value = 0
      s.snap = true
      updateHud()
      return
    }
    // Behind and a little above, swinging round a touch behind the turns (so you see the way you're turning),
    // pulled back a bit at speed, and never inside a rock, a trunk or the ground.
    if (s.snap) s.camYaw = sim.yaw
    s.camYaw += Math.atan2(Math.sin(sim.yaw - s.camYaw), Math.cos(sim.yaw - s.camYaw)) * (1 - Math.exp(-dt * 9))
    const back = aimDir(s.camYaw, s.pitch, tmp.near)
    const dist = CHASE.dist + Math.min(sim.speed, 30) * 0.05
    const want = tmp.want.copy(sim.pos).addScaledVector(back, -dist)
    want.y += CHASE.height
    const ground = Math.max(sampleHeight(hm, want.x, want.z), sampleHeight(hm, (want.x + sim.pos.x) / 2, (want.z + sim.pos.z) / 2)) + 0.5
    if (want.y < ground) want.y = ground
    if (s.snap) s.camPos.copy(want)
    else s.camPos.lerp(want, 1 - Math.exp(-dt * 8))
    s.snap = false
    const room = clearTo(s.camPos)
    if (room < s.camPos.distanceTo(sim.pos)) s.camPos.copy(sim.pos).addScaledVector(tmp.dir, room)
    camera.position.copy(s.camPos)
    const motion = juiceSettings.reducedMotion ? 0 : juiceSettings.strength
    if (s.shake > 0 && motion > 0) camera.position.add(tmp.look.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(s.shake * 0.3 * motion))
    // Look past the drone the way it faces, and a little the way it's moving.
    camera.lookAt(tmp.look.copy(sim.pos).addScaledVector(fwd, 3).addScaledVector(sim.vel, 0.12))
    updateHud()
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
      <AssistSignView hm={hm} />
      <DroneModel sim={sim} flash={st} />
      <GhostDrone />
      <BoostOrbs />
      <DepthAids hm={hm} sim={sim} />
      <DroneParticles hm={hm} sim={sim} />
      <GuideLine hm={hm} sim={sim} />
      <Crosshair sim={sim} />
    </>
  )
}

/** The orange launch mat with a white H. */
/** Blender field kit (scripts/blender/props/dronekit.py): pad, Easy/Pro sign, boost orb parts. */
export const DRONE_KIT_URL = '/models/props/dronekit.glb'

function Pad({ hm }: { hm: Heightmap }) {
  const y = useMemo(() => sampleHeight(hm, PAD.x, PAD.z), [hm])
  const kit = useModel(DRONE_KIT_URL)
  const pad = useMemo(() => {
    const src = kit?.getObjectByName('pad')
    if (!src) return null
    const o = src.clone(true)
    o.position.set(0, 0, 0)
    o.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.receiveShadow = true })
    return o
  }, [kit])
  if (pad) return <primitive object={pad} position={[PAD.x, y + 0.005, PAD.z]} />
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

/** The Easy/Pro sign by the pad (E / Y there switches): the plate for the level that's on glows. */
function AssistSignView({ hm }: { hm: Heightmap }) {
  const kit = useModel(DRONE_KIT_URL)
  const level = useDroneAssist((s) => s.level)
  const sign = useMemo(() => {
    const src = kit?.getObjectByName('assist_sign')
    if (!src) return null
    const o = src.clone(true)
    o.position.set(ASSIST_SIGN.x, sampleHeight(hm, ASSIST_SIGN.x, ASSIST_SIGN.z), ASSIST_SIGN.z)
    // Face the pad.
    o.rotation.set(0, Math.atan2(PAD.x - ASSIST_SIGN.x, PAD.z - ASSIST_SIGN.z), 0)
    const plates: Record<string, THREE.MeshStandardMaterial> = {}
    o.traverse((c) => {
      const m = c as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = true
      if (m.name === 'sign_easy' || m.name === 'sign_pro') {
        const mat = (m.material as THREE.MeshStandardMaterial).clone()
        m.material = mat
        plates[m.name] = mat
      }
    })
    return { o, plates }
  }, [kit, hm])
  useEffect(() => {
    if (!sign) return
    for (const [name, mat] of Object.entries(sign.plates)) {
      const on = name === `sign_${level}`
      mat.emissive.set(on ? '#ffffff' : '#000000')
      mat.emissiveIntensity = on ? 0.35 : 0
      mat.color.setScalar(on ? 1 : 0.55)
    }
  }, [sign, level])
  return sign ? <primitive object={sign.o} /> : null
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
