import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useBeforePhysicsStep, useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { useWorld, world } from '../world/store'
import { frameInput } from '../controls/frameInput'
import { registerGameState } from '../debug/testHooks'
import { player } from '../player/motor'
import { PARKED, SPECS } from './specs'
import { NO_CONTROLS, VehicleSim, type DriveControls } from './sim'
import { buildVehicleModel, useVehicleModels, type VehicleModel } from './models'
import { camFx, driveHelp, garage } from './garage'
import { activeRun } from '../games/activities'
import { playerRequests } from '../games/playerApi'

/**
 * The farm's vehicles: physics (src/vehicles/sim.ts), their models, the chase
 * camera and dashboard while you drive. Getting in and out is in Player.tsx.
 */
export function Vehicles({ hm }: { hm: Heightmap }) {
  const { world: physics, rapier } = useRapier()
  const camera = useThree((s) => s.camera)

  const sims = useMemo(
    () => PARKED.map((p) => {
      // #veh=kind,x,z,yawDeg parks one somewhere else (handy for tests and sharing a spot).
      const m = typeof location === 'undefined' ? null : location.hash.match(new RegExp(`veh=${p.kind},([-\\d.]+),([-\\d.]+),?([-\\d.]*)`))
      const [x, z, h] = m ? [Number(m[1]), Number(m[2]), THREE.MathUtils.degToRad(Number(m[3]) || 0)] : [p.x, p.z, p.heading]
      const v = new VehicleSim(rapier, physics, hm, SPECS[p.kind], x, z, h)
      if (!m) v.rememberHere()
      return v
    }),
    [rapier, physics, hm],
  )
  const vehicleScene = useVehicleModels()
  const models = useMemo(() => sims.map((s) => buildVehicleModel(s.spec.kind, s.spec, vehicleScene)), [sims, vehicleScene])

  useEffect(() => {
    garage.sims = sims
    const r2 = (n: number) => Math.round(n * 100) / 100
    const unregister = registerGameState('vehicles', () => ({
      driving: garage.driving?.spec.kind ?? null,
      list: sims.map((v) => ({
        kind: v.spec.kind,
        position: [r2(v.pos.x), r2(v.pos.y), r2(v.pos.z)],
        speed: r2(v.speed),
        heading: Math.round(THREE.MathUtils.radToDeg(v.heading)),
        upright: r2(v.up.y),
        wheelsOnGround: v.wheelsInContact,
        surface: v.surface,
        slope: Math.round(v.slope),
        waterDepth: r2(v.waterDepth),
        fourWD: v.fourWD,
        lowRange: v.lowRange,
        flooded: v.flooded,
        stuck: v.stuck,
      })),
    }))
    return () => {
      unregister()
      garage.sims = []
      garage.driving = null
      for (const v of sims) v.dispose()
    }
  }, [sims])

  // Driving input, latched per frame so every physics sub-step sees the same thing.
  const controls = useRef<DriveControls>({ ...NO_CONTROLS })

  useBeforePhysicsStep((w) => {
    const dt = w.timestep
    for (const v of sims) {
      v.ignore = player.motor?.collider ?? null
      const driven = garage.driving === v
      // Parked and asleep: nothing to do (bumping it wakes it up).
      if (!driven && v.body.isSleeping()) { v.speed = 0; continue }
      v.step(dt, driven ? controls.current : NO_CONTROLS)
      if (!driven) v.settle(dt)
    }
  })

  const cam = useRef({ yawOffset: 0, pitch: -0.18, dist: 1, idle: 0, pos: new THREE.Vector3(), target: new THREE.Vector3(), snap: true, hud: 0, recoverHeld: 0, fovAdd: 0 })
  const spot = useMemo(() => {
    const l = new THREE.SpotLight('#fff3d6', 0, 70, 0.55, 0.5, 1.2)
    l.castShadow = false
    return l
  }, [])
  const lightsOn = useRef(false)
  const lastDriven = useRef<VehicleSim | null>(null)

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    const inp = frameInput
    const v = garage.driving
    const c = cam.current

    // ---- Controls and one-shot actions for the vehicle you're in ----
    if (v && world().mode === 'walk') {
      controls.current = { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, handbrake: inp.handbrake }
      if (driveHelp.fn) controls.current = driveHelp.fn(v, controls.current)
      const a = inp.actions
      if (a.has('driveMode')) v.toggle4wd()
      if (a.has('toggleWalk')) v.toggleRange()
      if (a.has('lights')) lightsOn.current = !lightsOn.current
      // In a mini game R / Start quits it (Games.tsx); a race has its own "last gate" for getting unstuck.
      if (a.has('reset') && !activeRun()) { v.recover(); c.snap = true }
    } else {
      controls.current = { ...NO_CONTROLS }
    }
    if (v !== lastDriven.current) {
      lastDriven.current = v
      c.snap = true
      c.yawOffset = 0
    }

    // ---- Place the models ----
    for (let i = 0; i < sims.length; i++) placeModel(sims[i], models[i])

    // ---- Headlights on the vehicle you're in ----
    const lit = !!v && lightsOn.current
    if (v) {
      const m = models[sims.indexOf(v)]
      if (spot.parent !== m.lights) {
        m.lights.add(spot)
        m.lights.add(spot.target)
        spot.target.position.set(0, -1.5, 12)
      }
    }
    spot.intensity = lit ? 60 : 0
    for (let i = 0; i < sims.length; i++) {
      const on = lit && sims[i] === v
      models[i].lamps.emissiveIntensity = on ? 2.5 : 0.15
      models[i].brakeLamps.emissiveIntensity = sims[i] === v && controls.current.brake > 0.1 ? 2 : on ? 0.7 : 0.1
    }

    // ---- Chase camera ----
    if (v && world().mode === 'walk') {
      const spec = v.spec
      // Mouse / right stick swings the camera around; it drifts back behind you after a moment.
      if (inp.lookX || inp.lookY) c.idle = 0
      else c.idle += dt
      c.yawOffset -= inp.lookX
      c.pitch = THREE.MathUtils.clamp(c.pitch - inp.lookY, -1.1, 0.5)
      c.dist = THREE.MathUtils.clamp(c.dist * Math.pow(1.15, inp.zoom), 0.4, 3)
      if (c.idle > 1.5 && Math.abs(v.speed) > 2) {
        c.yawOffset *= Math.exp(-dt * 1.5)
        c.pitch += (-0.18 - c.pitch) * (1 - Math.exp(-dt * 1.5))
      }
      // Reversing: look back the way you're going.
      const behind = v.heading + c.yawOffset + (v.speed < -1.5 && c.idle > 1.5 ? Math.PI : 0)
      const target = v.toWorld([0, spec.camera.height * 0.55, 0], new THREE.Vector3())
      if (c.snap) c.target.copy(target)
      else c.target.lerp(target, 1 - Math.exp(-dt * 18))
      const cp = Math.cos(c.pitch)
      const off = new THREE.Vector3(Math.sin(behind) * cp, -Math.sin(c.pitch) + 0.12, Math.cos(behind) * cp).normalize()
      let dist = spec.camera.dist * c.dist
      const ray = new rapier.Ray(c.target, off)
      const hit = physics.castRay(ray, dist + 0.3, true, undefined, undefined, undefined, v.body)
      if (hit) dist = Math.max(1.5, hit.timeOfImpact - 0.3)
      const want = c.target.clone().addScaledVector(off, dist)
      want.y = Math.max(want.y, sampleHeight(hm, want.x, want.z) + 0.6)
      if (c.snap) c.pos.copy(want)
      else c.pos.lerp(want, 1 - Math.exp(-dt * 9))
      camera.position.copy(c.pos)
      // A game's camera kick (a bale speared): jitter, then die away fast.
      if (playerRequests.shake > 0.002) {
        const k = playerRequests.shake
        camera.position.x += (Math.random() * 2 - 1) * k
        camera.position.y += (Math.random() * 2 - 1) * k
        camera.position.z += (Math.random() * 2 - 1) * k
        playerRequests.shake = k * Math.exp(-dt * 16)
      } else playerRequests.shake = 0
      camera.lookAt(c.target)
      // A landing knock: the view dips and shudders for a moment.
      if (camFx.jolt > 0.005) {
        camFx.jolt *= Math.exp(-dt * 7)
        camera.position.y -= camFx.jolt * 0.6
        camera.position.x += Math.sin(performance.now() / 23) * camFx.jolt * 0.15
      } else camFx.jolt = 0
      c.snap = false
    } else camFx.jolt = 0
    // Wider view with speed (added on top of whatever the view is, so it never fights other cameras).
    const pc = camera as THREE.PerspectiveCamera
    const fovWant = v && world().mode === 'walk' ? camFx.fov : 0
    let fovNext = c.fovAdd + (fovWant - c.fovAdd) * (1 - Math.exp(-dt * 3))
    if (Math.abs(fovWant - fovNext) < 0.01) fovNext = fovWant
    if (pc.isPerspectiveCamera && fovNext !== c.fovAdd) {
      pc.fov += fovNext - c.fovAdd
      pc.updateProjectionMatrix()
      c.fovAdd = fovNext
    }

    // ---- Dashboard, a few times a second ----
    c.hud += dt
    if (v && c.hud > 0.15) {
      c.hud = 0
      const d = world().dash
      const next = {
        speed: Math.round(Math.abs(v.speed) * 2.237),
        fourWD: v.fourWD,
        lowRange: v.lowRange,
        hasRange: !!v.spec.lowRange,
        switchable: v.spec.switchable4wd,
        lights: lightsOn.current,
        stuck: v.stuck,
        surface: v.surface,
      }
      if ((Object.keys(next) as (keyof typeof next)[]).some((k) => next[k] !== d[k])) useWorld.setState({ dash: next })
    }
  })

  return (
    <>
      {models.map((m, i) => <primitive key={`${sims[i].spec.kind}-${m.root.uuid}`} object={m.root} />)}
    </>
  )
}

const tmpQ = new THREE.Quaternion()
const Y = new THREE.Vector3(0, 1, 0)

function placeModel(v: VehicleSim, m: VehicleModel) {
  const t = v.body.translation(), r = v.body.rotation()
  m.root.position.set(t.x, t.y, t.z)
  m.root.quaternion.set(r.x, r.y, r.z, r.w)
  const c = v.controller
  for (let i = 0; i < m.wheels.length; i++) {
    const w = v.spec.wheels[i]
    const len = c.wheelSuspensionLength(i) ?? v.spec.suspension.rest
    const g = m.wheels[i]
    g.position.set(w.x, w.y - len, w.z)
    g.quaternion.copy(tmpQ.setFromAxisAngle(Y, c.wheelSteering(i) ?? 0))
    g.children[0].rotation.x = c.wheelRotation(i) ?? 0
  }
}
