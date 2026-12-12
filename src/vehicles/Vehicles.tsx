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
import { gameNow } from '../debug/clock'
import { Drivetrain, VOICES } from './drivetrain'
import { vehicleAudio } from './vehicleAudio'
import { DriveFeel, feelCount } from './feel'
import { playerRequests } from '../games/playerApi'

/**
 * The farm's vehicles: physics (src/vehicles/sim.ts), their models, the chase
 * camera and dashboard while you drive, and how driving feels: the engine's
 * gears and sound (drivetrain.ts, vehicleAudio.ts), camera kick and shake,
 * pad rumble. Dust, mud and tracks are VehicleEffects.tsx. Getting in and out is in Player.tsx.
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
  const drivetrains = useMemo(() => new Map(sims.map((v) => [v, new Drivetrain(VOICES[v.spec.kind])])), [sims])
  const vehicleScene = useVehicleModels()
  const models = useMemo(() => sims.map((s) => buildVehicleModel(s.spec.kind, s.spec, vehicleScene)), [sims, vehicleScene])

  useEffect(() => {
    garage.sims = sims
    const r2 = (n: number) => Math.round(n * 100) / 100
    const unregister = registerGameState('vehicles', () => ({
      driving: garage.driving?.spec.kind ?? null,
      gear: garage.drivetrain?.gearLabel ?? null,
      rpm: garage.drivetrain ? Math.round(garage.drivetrain.rpm) : 0,
      feel: { ...feelCount },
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
      garage.riding = null
      garage.drivetrain = null
      vehicleAudio.frame(null)
      for (const v of sims) v.dispose()
    }
  }, [sims])

  // Driving input, latched per frame so every physics sub-step sees the same thing.
  const controls = useRef<DriveControls>({ ...NO_CONTROLS })

  useBeforePhysicsStep((w) => {
    const dt = w.timestep
    for (const v of sims) {
      v.ignore = player.motor?.collider ?? null
      // Someone else in the shared farm is driving it: their device moves it (src/net/NetSync.tsx).
      if (v.remote) continue
      const driven = garage.driving === v
      // Parked and asleep: nothing to do (bumping it wakes it up).
      if (!driven && v.body.isSleeping()) { v.speed = 0; continue }
      v.step(dt, driven ? controls.current : NO_CONTROLS)
      if (!driven) v.settle(dt)
    }
  })

  const cam = useRef({
    yawOffset: 0, pitch: -0.18, dist: 1, idle: 0, pos: new THREE.Vector3(), target: new THREE.Vector3(), snap: true, hud: 0, recoverHeld: 0,
    // Feel: speed widens the view, bumps and landings shake it, the view leans into turns.
    fovAdded: 0, lean: 0, look: new THREE.Vector3(), prevSpeed: 0,
  })
  const spot = useMemo(() => {
    const l = new THREE.SpotLight('#fff3d6', 0, 70, 0.55, 0.5, 1.2)
    l.castShadow = false
    return l
  }, [])
  const feel = useMemo(() => new DriveFeel(), [])
  const lightsOn = useRef(false)
  const lastDriven = useRef<VehicleSim | null>(null)

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    const inp = frameInput
    const v = garage.driving
    // The camera, the engine note and the speed feel also follow the one you ride in as a passenger.
    const cv = v ?? garage.riding
    const c = cam.current

    // ---- Controls and one-shot actions for the vehicle you're in ----
    if (v && world().mode === 'walk') {
      controls.current = { throttle: inp.throttle, brake: inp.brake, steer: inp.steer, handbrake: inp.handbrake }
      if (driveHelp.fn) controls.current = driveHelp.fn(v, controls.current)
      const a = inp.actions
      // X: the mower's deck or the skid steer's bucket where there's a tool, else 4WD.
      if (a.has('driveMode')) { if (v.spec.tool) v.toggleTool(); else v.toggle4wd() }
      if (a.has('toggleWalk')) v.toggleRange()
      if (a.has('lights')) lightsOn.current = !lightsOn.current
      // In a mini game R / Start quits it (Games.tsx); a race has its own "last gate" for getting unstuck.
      if (a.has('reset') && !activeRun()) { v.recover(); c.snap = true }
    } else {
      controls.current = { ...NO_CONTROLS }
    }
    if (cv !== lastDriven.current) {
      lastDriven.current = cv
      c.snap = true
      c.yawOffset = 0
      c.prevSpeed = cv?.speed ?? 0
      if (cv) {
        // Turn the key: the starter cranks, then the engine catches. (A passenger climbing into a
        // running truck hears it already going.)
        const d = drivetrains.get(cv)!
        d.rpm = v ? 0 : d.rpm
        vehicleAudio.start(d.voice)
        if (v) feel.reset(v)
      }
    }
    const dtn = cv ? drivetrains.get(cv)! : null
    garage.drivetrain = v ? dtn : null
    if (cv && dtn) {
      const ctl = controls.current
      const top = cv.lowRange && cv.spec.lowRange ? cv.spec.lowRange.topSpeed : cv.spec.engine.topSpeed
      // A passenger has no pedals to read: guess them from how the truck speeds up.
      const accel = (Math.abs(cv.speed) - Math.abs(c.prevSpeed)) / Math.max(dt, 1e-3)
      c.prevSpeed = cv.speed
      const pedal = v ? (v.speed < -0.4 ? ctl.brake : ctl.throttle)
        : THREE.MathUtils.clamp(accel / 2.5, 0, 1) * 0.8 + (Math.abs(cv.speed) > 0.5 ? 0.15 : 0)
      dtn.update(dt, cv.speed, pedal, cv.wheelSlip, top, !cv.flooded)
      const lv = velOf(cv)
      const sideSlip = lv.x * cv.forward.z - lv.z * cv.forward.x
      vehicleAudio.frame({
        voice: dtn.voice, rpm: dtn.rpm, load: dtn.load, running: !cv.flooded, speed: cv.speed, sideSlip,
        wheelSlip: cv.wheelSlip, wheelsOnGround: cv.wheelsInContact, surface: cv.surface, waterDepth: cv.waterDepth,
        horn: !!v && world().mode === 'walk' && inp.horn, splutter: cv.deepFor > 0 && !cv.flooded,
      })
      if (v) feel.update(v, dtn, pedal, dt)
    } else {
      vehicleAudio.frame(null)
    }

    // ---- Place the models ----
    for (const s of sims) if (s.spec.tool) s.toolPos = THREE.MathUtils.clamp(s.toolPos + (s.toolOn ? dt : -dt) / 0.7, 0, 1)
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
    if (cv && world().mode === 'walk') {
      const spec = cv.spec
      // Mouse / right stick swings the camera around; it drifts back behind you after a moment.
      if (inp.lookX || inp.lookY) c.idle = 0
      else c.idle += dt
      c.yawOffset -= inp.lookX
      c.pitch = THREE.MathUtils.clamp(c.pitch - inp.lookY, -1.1, 0.5)
      c.dist = THREE.MathUtils.clamp(c.dist * Math.pow(1.15, inp.zoom), 0.4, 3)
      if (c.idle > 1.5 && Math.abs(cv.speed) > 2) {
        c.yawOffset *= Math.exp(-dt * 1.5)
        c.pitch += (-0.18 - c.pitch) * (1 - Math.exp(-dt * 1.5))
      }
      // Always from behind, reversing too (Ivan, 2026-12-12: the flip to a rear view was disorienting).
      const behind = cv.heading + c.yawOffset
      const target = cv.toWorld([0, spec.camera.height * 0.55, 0], new THREE.Vector3())
      // Look a little ahead of where you're going, more at speed.
      const lv = velOf(cv)
      const ahead = THREE.MathUtils.clamp(Math.abs(cv.speed) / 20, 0, 1) * 1.6
      const hv = Math.hypot(lv.x, lv.z) || 1
      c.look.set(lv.x / hv * ahead, 0, lv.z / hv * ahead)
      target.add(c.look)
      if (c.snap) c.target.copy(target)
      else c.target.lerp(target, 1 - Math.exp(-dt * 18))
      const cp = Math.cos(c.pitch)
      const off = new THREE.Vector3(Math.sin(behind) * cp, -Math.sin(c.pitch) + 0.12, Math.cos(behind) * cp).normalize()
      let dist = spec.camera.dist * c.dist
      const ray = new rapier.Ray(c.target, off)
      const hit = physics.castRay(ray, dist + 0.3, true, undefined, undefined, undefined, cv.body)
      if (hit) dist = Math.max(1.5, hit.timeOfImpact - 0.3)
      const want = c.target.clone().addScaledVector(off, dist)
      want.y = Math.max(want.y, sampleHeight(hm, want.x, want.z) + 0.6)
      if (c.snap) c.pos.copy(want)
      else c.pos.lerp(want, 1 - Math.exp(-dt * 9))
      // Shake: kicked by landings, kept alive by rough ground and wheelspin at speed; fades fast.
      const sp = Math.abs(cv.speed)
      const roughness = (cv.surface === 'gravel' ? 0.05 : cv.surface === 'dirt' || cv.surface === 'mud' ? 0.04 : 0.02) * Math.min(1, sp / 15)
      feel.shake = Math.max(roughness + Math.min(0.08, Math.max(0, cv.wheelSlip - 2) * 0.01), feel.shake * Math.exp(-dt * 5))
      const tt = gameNow() / 1000
      // A game's shake request (juice.shake, in metres) adds on top, and dies away the same way as on foot.
      const asked = playerRequests.shake
      playerRequests.shake = asked > 0.002 ? asked * Math.exp(-dt * 16) : 0
      const amp = 0.09 * feel.shake * feel.shake + 0.04 * feel.shake + asked
      const sx = (Math.sin(tt * 37.1) + Math.sin(tt * 23.7 + 1.3)) * 0.5 * amp
      const sy = (Math.sin(tt * 41.3 + 0.7) + Math.sin(tt * 29.9)) * 0.5 * amp
      camera.position.copy(c.pos)
      camera.position.y += sy
      camera.lookAt(c.target.x + sx, c.target.y + sy * 0.5, c.target.z)
      // Lean into turns, a touch.
      const yawRate = cv.remote ? cv.remoteYawRate : cv.body.angvel().y
      c.lean += (THREE.MathUtils.clamp(-yawRate * sp * 0.004, -0.05, 0.05) - c.lean) * (1 - Math.exp(-dt * 4))
      camera.rotateZ(c.lean)
      // A race's landing knock (camFx.jolt): the view dips and shudders for a moment.
      if (camFx.jolt > 0.005) {
        camFx.jolt *= Math.exp(-dt * 7)
        camera.position.y -= camFx.jolt * 0.6
        camera.position.x += Math.sin(tt * 43) * camFx.jolt * 0.15
      } else camFx.jolt = 0
      c.snap = false
    } else camFx.jolt = 0
    // ---- Speed feel: the view widens as you go faster. Only our own share is added and taken off,
    // so it stacks with the juice kit's FOV punch (src/games/JuiceView.tsx). ----
    const pc = camera as THREE.PerspectiveCamera
    // A race asks for its own widening (camFx.fov); the bigger of the two wins, so they never stack.
    const wantAdd = cv && world().mode === 'walk' ? Math.max(camFx.fov, Math.min(10, Math.max(0, Math.abs(cv.speed) - 4) * 0.4)) : 0
    const add = c.fovAdded + (wantAdd - c.fovAdded) * (1 - Math.exp(-dt * (wantAdd > c.fovAdded ? 3 : 6)))
    const next = Math.abs(add - wantAdd) < 0.02 ? wantAdd : add
    if (next !== c.fovAdded) {
      pc.fov += next - c.fovAdded
      c.fovAdded = next
      pc.updateProjectionMatrix()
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
        gear: dtn?.gearLabel ?? 'N',
        tach: Math.round((dtn?.tach ?? 0) * 20) / 20,
        tool: v.spec.tool ? (v.toolOn ? v.spec.tool.on : v.spec.tool.off) : '',
        toolOn: v.toolOn,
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

/** Its velocity: the body's, or worked out from the poses it follows when someone else drives it. */
const velOf = (v: VehicleSim) => (v.remote ? v.remoteVel : v.body.linvel())

const tmpQ = new THREE.Quaternion()
const tmpQ2 = new THREE.Quaternion()
const tmpP = new THREE.Vector3()
const Y = new THREE.Vector3(0, 1, 0)
const X = new THREE.Vector3(1, 0, 0)

function setIfMoved(p: THREE.Vector3, x: number, y: number, z: number) {
  if (Math.abs(p.x - x) + Math.abs(p.y - y) + Math.abs(p.z - z) > 1e-3) p.set(x, y, z)
}

function placeModel(v: VehicleSim, m: VehicleModel) {
  const t = v.body.translation(), r = v.body.rotation()
  // Only write real changes: a parked car's physics jiggles by tiny amounts every frame, which
  // would keep it out of the shadow cache and the static merge (src/render).
  setIfMoved(m.root.position, t.x, t.y, t.z)
  if (Math.abs(m.root.quaternion.x - r.x) + Math.abs(m.root.quaternion.y - r.y) + Math.abs(m.root.quaternion.z - r.z) + Math.abs(m.root.quaternion.w - r.w) > 1e-4) m.root.quaternion.set(r.x, r.y, r.z, r.w)
  const c = v.controller
  // The dirt bike: lean the whole drawing into the turn, and turn the fork (the front wheel rides in it).
  if (m.lean && Math.abs(m.lean.rotation.z - v.lean) > 1e-4) m.lean.rotation.z = v.lean
  const fork = m.fork
  if (fork) {
    tmpQ.setFromAxisAngle(Y, v.steer)
    tmpQ2.copy(fork.base).multiply(tmpQ)
    if (Math.abs(fork.obj.quaternion.y - tmpQ2.y) + Math.abs(fork.obj.quaternion.w - tmpQ2.w) + Math.abs(fork.obj.quaternion.x - tmpQ2.x) > 1e-4) fork.obj.quaternion.copy(tmpQ2)
  }
  // The mower's deck drops to cut, the skid steer's arms lift the bucket (spec.tool, X).
  const tool = m.tool
  if (tool) {
    const k = v.toolPos
    if (v.spec.kind === 'mower') setIfMoved(tool.obj.position, tool.base.x, tool.base.y + 0.08 * (1 - k), tool.base.z)
    else {
      tmpQ2.copy(tool.baseQ).multiply(tmpQ.setFromAxisAngle(X, -0.95 * k))
      if (Math.abs(tool.obj.quaternion.x - tmpQ2.x) + Math.abs(tool.obj.quaternion.w - tmpQ2.w) > 1e-4) tool.obj.quaternion.copy(tmpQ2)
    }
  }
  for (let i = 0; i < m.wheels.length; i++) {
    const w = v.spec.wheels[i]
    const len = c.wheelSuspensionLength(i) ?? v.spec.suspension.rest
    const g = m.wheels[i]
    if (fork && w.steer) {
      // In the fork's frame: where the wheel is on the bike, less the fork's pivot and rest turn.
      tmpP.set(w.drawX ?? w.x, w.y - len, w.z).sub(fork.pos).applyQuaternion(tmpQ2.copy(fork.base).invert())
      setIfMoved(g.position, tmpP.x, tmpP.y, tmpP.z)
    } else {
      setIfMoved(g.position, w.drawX ?? w.x, w.y - len, w.z)
      tmpQ.setFromAxisAngle(Y, v.remote ? (w.steer ? v.steer : 0) : (c.wheelSteering(i) ?? 0))
      if (Math.abs(g.quaternion.y - tmpQ.y) + Math.abs(g.quaternion.w - tmpQ.w) > 1e-4) g.quaternion.copy(tmpQ)
    }
    const spin = v.remote ? v.remoteSpin : (c.wheelRotation(i) ?? 0)
    if (Math.abs(g.children[0].rotation.x - spin) > 1e-3) g.children[0].rotation.x = spin
  }
}
