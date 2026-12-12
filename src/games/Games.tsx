import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { startAnimalSounds } from '../animals/sounds'
import { startAnimalJuice } from '../animals/juice'
import { startAnimalSenses } from '../animals/senses'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import { modelPart } from '../scene/modelPart'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { frameInput } from '../controls/frameInput'
import { player } from '../player/motor'
import { garage } from '../vehicles/garage'
import { registerGameState, TEST_MODE } from '../debug/testHooks'
import { activeRun, activityState, addPoints, againFromCard, dismissResult, finishActivity, closeBriefing, confirmBriefing, cycleBriefing, cycleCardOption, stepCardLevel, listActivities, onQuit, ownsRing, quitActivity, quitSpot, startOf, tickActivities, useActivityHud } from './activities'
import { freezePlayer, playerRequests } from './playerApi'
import { useWorld } from '../world/store'
import { initProjectiles, liveProjectiles, tickProjectiles } from './projectiles'
import { Shots } from './ShotView'
import { HeldTool } from './HeldTool'
import { ScopeView, scopeState } from './ScopeView'
import { listTargets, targetsVersion, tickTargets, type Target } from './targets'
import { liveFx, tickFx } from './fx'
import { aimState } from './aim'
import { shownCourse, travelDir } from './course'
import { useCourseParts } from './courseModel'
import { registerCatalog } from './catalog'
import { allProps, propsVersion, type Prop } from './props'
import { castAt, fishing, fishingState, tickFishing } from './fishing/fishing'
import { FishingView } from './fishing/FishingView'
import { speciesById } from './fishing/species'
import { pilot } from './drone/pilot'
import { RaceView } from './race/RaceView'
import { JuiceView } from './JuiceView'
import { setCelebrationAnchor } from './celebrate'
import { HayingView } from './haying/HayingView'
import { ClimbingView } from './climbing/ClimbingView'

function hudOnScreen() {
  const h = useActivityHud.getState()
  return {
    briefing: h.briefing, countdown: Math.ceil(h.countdown), timeLeft: h.timeLeft === null ? null : Math.round(h.timeLeft * 10) / 10,
    status: h.status, callout: h.callout, controls: h.controls.map((c) => `${c.key}: ${c.label}`),
  }
}

/**
 * The mini-game layer in the scene: ticks activities, projectiles, targets and
 * effects once a frame, and draws the shared pieces (start rings, targets,
 * thrown things, splashes, the aim arc, course gates). Mount inside <Physics>.
 */
export function Games({ hm }: { hm: Heightmap }) {
  const { world, rapier } = useRapier()
  useEffect(() => {
    // Shots never hit whoever fires them: the drone while you fly it, else the character.
    initProjectiles(rapier, world, hm, () => (pilot.active && pilot.sim ? pilot.sim.collider : player.motor?.collider))
  }, [rapier, world, hm])
  useEffect(() => registerCatalog(hm), [hm])
  useEffect(() => startAnimalSounds(), [])
  useEffect(() => startAnimalJuice(), [])
  useEffect(() => startAnimalSenses(), [])
  // Board celebrations go off where you are (or your vehicle / drone).
  useEffect(() => setCelebrationAnchor(() => {
    const p = (pilot.active && pilot.sim ? pilot.sim.pos : null) ?? garage.driving?.pos ?? player.motor?.pos
    return p ? { x: p.x, y: p.y, z: p.z } : null
  }), [])
  // ?test only: let a browser test score and finish a run without playing it (tests/e2e/records.spec.ts).
  useEffect(() => {
    if (!TEST_MODE) return
    ;(window as unknown as { __games__?: unknown }).__games__ = { addPoints, finishActivity }
    return () => { delete (window as unknown as { __games__?: unknown }).__games__ }
  }, [])
  useEffect(() => registerGameState('games', () => ({
    ...activityState(),
    projectiles: liveProjectiles().length,
    targetsUp: listTargets().filter((t) => t.up).length,
    tool: aimState.tool?.id ?? null,
    aiming: aimState.aiming,
    scope: scopeState.on ? { zoom: Math.round(scopeState.zoom * 100) / 100, range: scopeState.range === null ? null : Math.round(scopeState.range * 10) / 10, lit: scopeState.lit, breath: Math.round(scopeState.breath * 100) / 100, sway: [scopeState.swayYaw, scopeState.swayPitch].map((v) => Math.round(v * 10000) / 10000), marks: aimState.marks.filter((m) => m.at).map((m) => m.d) } : null,
    shots: aimState.shots,
    course: shownCourse.run ? { id: shownCourse.run.course.id, passed: shownCourse.run.passed, total: shownCourse.run.total } : null,
    // What the player can read on screen, for bots that play like one (tests/dogfood/).
    hud: hudOnScreen(),
    starts: Object.fromEntries(listActivities().map((a) => [a.id, startOf(a)])),
  })), [])

  // Fishing: its state in render_game_to_text, and (in ?test) a way to cast and bite without a mouse.
  useEffect(() => {
    const off = registerGameState('fishing', fishingState)
    if (TEST_MODE) {
      window.__fishing = {
        castAt: (x: number, z: number) => castAt(x, z, playerRequests.hand.lengthSq() ? playerRequests.hand : { x: fishing.at.x, y: sampleHeight(hm, fishing.at.x, fishing.at.z) + 1.5, z: fishing.at.z }),
        forceBite: (species?: string, length?: number, inSecs?: number) => fishing.session.forceBite(species ? { species: speciesById(species), length: length ?? speciesById(species).len[1] } : undefined, inSecs),
        holdReel: (on: boolean) => { fishing.testReel = on },
      }
    }
    return () => { off(); delete window.__fishing }
  }, [hm])

  // Quitting puts you just outside the game's start ring, not back at the respawn point.
  useEffect(() => {
    onQuit((spec) => {
      const p = garage.driving?.pos ?? player.motor?.pos
      const spot = p && quitSpot(spec, p)
      if (spot) useWorld.getState().travelTo(spot.x, spot.z, spot.yawDeg)
    })
    return () => onQuit(null)
  }, [])

  // Frames the start card has been up: the E that opened it must not also start the game.
  const cardFrames = useRef(0)
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    const a = frameInput.actions
    if (useActivityHud.getState().briefing) {
      freezePlayer(0.2)
      if (cardFrames.current++ > 0) {
        if (a.has('interact') || a.has('jump')) {
          confirmBriefing()
          // The press that started the game is used up: it mustn't also get you off the horse it just put you on.
          a.delete('interact')
          a.delete('jump')
        }
        else if (a.has('reset') || a.has('seatDrop')) closeBriefing()
        else if (a.has('tabPrev')) cycleBriefing(-1)
        else if (a.has('tabNext')) cycleBriefing(1)
        else if (a.has('driveMode')) cycleCardOption()
        else if (a.has('levelUp')) stepCardLevel(1)
        else if (a.has('levelDown')) stepCardLevel(-1)
      }
    } else {
      cardFrames.current = 0
      // A results card is up: E / Y goes again (quickRetry games start at once, the rest open
      // their start card), B closes it. Those presses are used up: no getting out, flying or lights.
      if (useActivityHud.getState().result && !activeRun()) {
        if (a.has('interact') && againFromCard()) {
          a.delete('interact')
          a.delete('toggleFly')
        } else if (a.has('seatDrop')) {
          dismissResult()
          a.delete('seatDrop')
          a.delete('lights')
        }
      }
    }
    // R / Start during a game quits it (frameInput.ts skips the respawn then).
    if (a.has('reset') && activeRun()) quitActivity()
    const p = garage.driving?.pos ?? player.motor?.pos
    tickActivities(dt, p ? { x: p.x, z: p.z } : undefined)
    tickFishing(dt, player.motor ? { x: player.motor.pos.x, z: player.motor.pos.z } : undefined)
    tickProjectiles(dt)
    tickTargets(dt)
    tickFx(dt)
  }, -5)

  return (
    <>
      <StartRings hm={hm} />
      <Suspense fallback={null}>
        <Targets />
      </Suspense>
      <Shots />
      <HeldTool />
      <ScopeView />
      <Effects />
      <JuiceView />
      <AimArc />
      <CourseView hm={hm} />
      {/* Blender models load here; until then these draw nothing (the rest of the games keep running). */}
      <Suspense fallback={null}>
        <Props />
        <FishingView hm={hm} />
      </Suspense>
      <RaceView hm={hm} />
      <HayingView hm={hm} />
      <ClimbingView hm={hm} />
    </>
  )
}

declare global {
  interface Window {
    /** ?test only: cast the bobber at a point, make a fish bite now, hold the reel. */
    __fishing?: { castAt: (x: number, z: number) => void; forceBite: (species?: string, length?: number, inSecs?: number) => void; holdReel: (on: boolean) => void }
  }
}

const ringMat = new THREE.MeshBasicMaterial({ color: '#f0c86a', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })
const BEAM_OPACITY = 0.18
const beamMat = new THREE.MeshBasicMaterial({ color: '#f0c86a', transparent: true, opacity: BEAM_OPACITY, depthWrite: false, side: THREE.DoubleSide })
/** A start beam fades out as the camera comes within these metres of its edge (gone inside it). */
const BEAM_FADE = [0.5, 5] as const

/** A glowing ring and a soft light beam at every activity's start spot (hidden while a game runs). */
function StartRings({ hm }: { hm: Heightmap }) {
  const group = useRef<THREE.Group>(null)
  const version = useRef(-1)
  const beams = useRef<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; x: number; z: number; top: number; r: number }[]>([])
  useFrame(({ clock, camera }) => {
    const g = group.current
    if (!g) return
    const acts = listActivities()
    if (version.current !== acts.length) {
      version.current = acts.length
      g.clear()
      for (const b of beams.current) b.mat.dispose()
      beams.current = []
      for (const a of acts) {
        const s = ownsRing(a) ? startOf(a) : null
        if (!s) continue
        const y = sampleHeight(hm, s.x, s.z)
        const ring = new THREE.Mesh(new THREE.RingGeometry(s.radius - 0.18, s.radius, 48), ringMat)
        ring.rotation.x = -Math.PI / 2
        ring.position.set(s.x, y + 0.06, s.z)
        // Each beam fades on its own when the camera is in or next to it (a start ring by a spawn point).
        const mat = beamMat.clone() as THREE.MeshBasicMaterial
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(s.radius * 0.95, s.radius, 3, 32, 1, true), mat)
        beam.position.set(s.x, y + 1.5, s.z)
        beams.current.push({ mesh: beam, mat, x: s.x, z: s.z, top: y + 3, r: s.radius })
        g.add(ring, beam)
      }
    }
    g.visible = !activeRun()
    ringMat.opacity = 0.6 + 0.3 * Math.sin(clock.elapsedTime * 3)
    for (const b of beams.current) {
      // Gone with the camera inside the beam, back to full a few metres out (or from above it).
      const d = Math.hypot(camera.position.x - b.x, camera.position.z - b.z) - b.r
      const k = camera.position.y > b.top + 1 ? 1 : THREE.MathUtils.smoothstep(d, BEAM_FADE[0], BEAM_FADE[1])
      b.mat.opacity = BEAM_OPACITY * k
      b.mesh.visible = k > 0.01
    }
  })
  return <group ref={group} />
}

const targetMats = {
  can: new THREE.MeshStandardMaterial({ color: '#c8402f', metalness: 0.5, roughness: 0.4 }),
  bottle: new THREE.MeshStandardMaterial({ color: '#3f7f4a', roughness: 0.2, transparent: true, opacity: 0.85 }),
  balloon: new THREE.MeshStandardMaterial({ color: '#e04a6a', roughness: 0.3 }),
  mole: new THREE.MeshStandardMaterial({ color: '#5a4636', roughness: 0.9 }),
  face: new THREE.MeshStandardMaterial({ color: '#f6f1e4', roughness: 0.7 }),
  red: new THREE.MeshStandardMaterial({ color: '#c8402f', roughness: 0.7 }),
}

// Targets are rebuilt whenever the list changes (a game starts, a pyramid restocks), so meshes share
// cached materials and geometries instead of allocating GPU buffers on every rebuild.
const cached = <T,>(make: (key: string) => T) => {
  const map = new Map<string, T>()
  return (key: string) => {
    let v = map.get(key)
    if (v === undefined) map.set(key, (v = make(key)))
    return v
  }
}
const canMat = cached((colour) => new THREE.MeshStandardMaterial({ color: colour, metalness: 0.5, roughness: 0.4 }))
const balloonMat = cached((colour) => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.3 }))
const geometry = cached((key) => {
  const [shape, ...n] = key.split(':')
  const [a, b] = n.map(Number)
  if (shape === 'cylinder') return new THREE.CylinderGeometry(a, a, b, 12)
  if (shape === 'sphere') return new THREE.SphereGeometry(a, 16, 12)
  if (shape === 'capsule') return new THREE.CapsuleGeometry(a, b, 4, 12)
  return new THREE.CircleGeometry(a, 32)
})

// Can, bottle, balloon and bullseye modelled in Blender (scripts/blender/props/targets.py):
// unit-sized, light vertex colours that the target's colour tints. Code shapes stay as the fallback.
const TARGETS_URL = '/models/props/targets.glb'
useGLTF.preload(TARGETS_URL)
type TargetModels = Map<string, THREE.BufferGeometry>
const vcMat = cached((key) => {
  const [kind, colour] = key.split('|')
  const base = kind === 'bottle' ? targetMats.bottle : kind === 'balloon' ? (colour ? balloonMat(colour) : targetMats.balloon)
    : kind === 'bullseye' ? targetMats.face : colour ? canMat(colour) : targetMats.can
  const m = base.clone()
  m.vertexColors = true
  if (kind === 'bullseye') { m.color.set('#ffffff'); m.roughness = 0.75 }
  return m
})

function modelTarget(t: Target, models: TargetModels): THREE.Object3D | null {
  const geo = models.get(t.kind)
  if (!geo) return null
  const g = new THREE.Group()
  const m = new THREE.Mesh(geo, vcMat(`${t.kind}|${t.colour ?? ''}`))
  m.castShadow = true
  const h = t.height ?? t.radius * 2
  if (t.kind === 'can' || t.kind === 'bottle') m.scale.set(t.radius, h, t.radius)
  else if (t.kind === 'balloon') m.scale.setScalar(t.radius)
  else if (t.kind === 'bullseye') { m.scale.setScalar(t.radius); g.rotation.y = t.facing ?? 0 }
  g.add(m)
  return g
}

function targetMesh(t: Target, models?: TargetModels): THREE.Object3D {
  const fromModel = models && modelTarget(t, models)
  if (fromModel) return fromModel
  const g = new THREE.Group()
  const h = t.height ?? t.radius * 2
  if (t.kind === 'can' || t.kind === 'bottle') {
    const mat = t.kind === 'bottle' ? targetMats.bottle : t.colour ? canMat(t.colour) : targetMats.can
    const m = new THREE.Mesh(geometry(`cylinder:${t.radius}:${h}`), mat)
    m.position.y = h / 2
    m.castShadow = true
    g.add(m)
  } else if (t.kind === 'balloon') {
    const m = new THREE.Mesh(geometry(`sphere:${t.radius}`), t.colour ? balloonMat(t.colour) : targetMats.balloon)
    m.scale.y = 1.15
    g.add(m)
  } else if (t.kind === 'mole') {
    const m = new THREE.Mesh(geometry(`capsule:${t.radius}:${h - t.radius * 2}`), targetMats.mole)
    m.position.y = h / 2
    g.add(m)
  } else if (t.kind === 'bullseye') {
    const rings = [1, 0.75, 0.5, 0.25]
    rings.forEach((k, i) => {
      const m = new THREE.Mesh(geometry(`circle:${t.radius * k}`), i % 2 ? targetMats.red : targetMats.face)
      m.position.z = i * 0.002
      g.add(m)
    })
    g.rotation.y = t.facing ?? 0
  }
  return g
}

/** Draws the registered targets by kind ('custom' ones are drawn by their game). */
function Targets() {
  const group = useRef<THREE.Group>(null)
  const meshes = useMemo(() => new Map<string, THREE.Object3D>(), [])
  const version = useRef(-1)
  const gltf = useGLTF(TARGETS_URL)
  const models = useMemo(() => {
    const out: TargetModels = new Map()
    for (const k of ['can', 'bottle', 'balloon', 'bullseye']) {
      const p = modelPart(gltf.scene, k)
      if (p) out.set(k, p.geometry)
    }
    version.current = -1
    return out
  }, [gltf])
  useFrame(() => {
    const g = group.current
    if (!g) return
    if (version.current !== targetsVersion.n) {
      version.current = targetsVersion.n
      g.clear()
      meshes.clear()
      for (const t of listTargets()) {
        if (t.kind === 'custom') continue
        const m = targetMesh(t, models)
        meshes.set(t.id, m)
        g.add(m)
      }
    }
    for (const t of listTargets()) {
      const m = meshes.get(t.id)
      if (!m) continue
      m.position.set(t.x, t.y, t.z)
      if (t.up) { m.visible = true; m.rotation.x = 0; m.rotation.z = 0; m.scale.setScalar(1); continue }
      if (t.kind === 'can' || t.kind === 'bottle') {
        // Tumbles end over end while it flies (a turn and a quarter in 1.2 s), landing on its side.
        m.rotation.x = Math.PI / 2 + CAN_SPIN * Math.max(0, CAN_TUMBLE - t.downFor)
        m.visible = t.downFor < 3
      }
      else if (t.kind === 'balloon') m.visible = false
      else if (t.kind === 'mole') m.scale.y = Math.max(0.05, 1 - t.downFor * 6)
      else if (t.kind === 'bullseye') m.visible = true // stays; the game marks the hit
    }
  })
  return <group ref={group} />
}

/** A soft round blob (white, fading to clear at the edge) for dust puffs. */
let dot: THREE.CanvasTexture | null = null
function softDot() {
  if (dot) return dot
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  // A few overlapping blobs, so a puff isn't a perfect disc.
  for (const [x, y, r] of [[32, 34, 28], [22, 28, 16], [42, 26, 15], [36, 42, 14]] as const) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r)
    gr.addColorStop(0, 'rgba(255,255,255,0.75)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.fillRect(0, 0, 64, 64)
  }
  dot = new THREE.CanvasTexture(c)
  dot.colorSpace = THREE.SRGBColorSpace
  return dot
}

/** Splash crowns, ripples, dust puffs and pops (fx.ts). */
/** A knocked can turns 1.25 times over CAN_TUMBLE seconds: starts upright, ends on its side. */
const CAN_TUMBLE = 1.2
const CAN_SPIN = (4 * Math.PI - Math.PI / 2) / CAN_TUMBLE

function Effects() {
  const group = useRef<THREE.Group>(null)
  const camera = useThree((st) => st.camera)
  const pool = useMemo(() => {
    const ring = new THREE.RingGeometry(0.8, 1, 32)
    const ball = new THREE.SphereGeometry(1, 8, 6)
    const cone = new THREE.CylinderGeometry(0.4, 1, 1, 16, 1, true)
    // A landing ring with a dot in the middle, lying in the XY plane (turned onto the surface normal).
    const markGeo = mergeRingDot()
    return Array.from({ length: 64 }, () => {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide })
      // Drawn over the grass (no depth test): a ring hidden in tall grass tells you nothing.
      const markMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide })
      // Dust puffs: a soft round billboard, so a cloud of them reads as dust, not as balls.
      const puffMat = new THREE.SpriteMaterial({ map: softDot(), transparent: true, depthWrite: false })
      return { ring: new THREE.Mesh(ring, mat), ball: new THREE.Mesh(ball, mat), cone: new THREE.Mesh(cone, mat), mark: Object.assign(new THREE.Mesh(markGeo, markMat), { renderOrder: 6 }), puff: new THREE.Sprite(puffMat), mat, markMat, puffMat }
    })
  }, [])
  const zAxis = useMemo(() => new THREE.Vector3(0, 0, 1), [])
  const normal = useMemo(() => new THREE.Vector3(), [])
  const toCam = useMemo(() => new THREE.Vector3(), [])
  useEffect(() => {
    const g = group.current!
    for (const p of pool) { p.ring.rotation.x = -Math.PI / 2; g.add(p.ring, p.ball, p.cone, p.mark, p.puff) }
  }, [pool])
  useFrame(() => {
    const items = liveFx()
    pool.forEach((p, i) => {
      const it = items[i]
      p.ring.visible = p.ball.visible = p.cone.visible = p.mark.visible = p.puff.visible = false
      if (!it) return
      const k = it.age / it.life
      if (it.kind === 'mark') {
        // Pops in, stays, fades over the last third.
        p.mark.visible = true
        p.markMat.color.set(it.colour)
        p.markMat.opacity = Math.min(1, (1 - k) * 3) * 0.95
        p.mark.position.set(it.x, it.y, it.z)
        // Tipped part way toward the camera: flat on the grass it would be a thin line seen from the firing line.
        toCam.subVectors(camera.position, p.mark.position)
        const camDist = toCam.length()
        normal.set(it.nx, it.ny, it.nz).addScaledVector(toCam, 1 / Math.max(camDist, 1e-3)).normalize()
        p.mark.quaternion.setFromUnitVectors(zAxis, normal)
        // Never smaller than about 1.4 degrees across, so a miss 25 m away still shows.
        const far = Math.max(1, (camDist * 0.012) / it.size)
        p.mark.scale.setScalar(it.size * far * Math.min(1, 0.4 + it.age * 6))
        return
      }
      p.mat.color.set(it.colour)
      p.mat.opacity = (1 - k) * 0.8
      if (it.kind === 'ripple') {
        p.ring.visible = true
        p.ring.position.set(it.x, it.y + 0.02, it.z)
        p.ring.scale.setScalar(it.size * (0.3 + 2.2 * k))
      } else if (it.kind === 'splash') {
        p.cone.visible = true
        p.cone.position.set(it.x, it.y + it.size * 0.5 * Math.sin(k * Math.PI), it.z)
        p.cone.scale.set(it.size * (0.3 + 0.6 * k), it.size * Math.sin(k * Math.PI) + 0.01, it.size * (0.3 + 0.6 * k))
      } else if (it.kind === 'puff') {
        // Billows up and out, thinning as it goes.
        p.puff.visible = true
        p.puffMat.color.set(it.colour)
        p.puffMat.opacity = Math.min(1, k * 8) * (1 - k) * 0.95
        p.puffMat.rotation = it.x * 7.3 + k * 0.6
        p.puff.position.set(it.x, it.y + it.size * 0.7 * k, it.z)
        p.puff.scale.setScalar(it.size * (0.9 + 1.6 * k) * 2)
      } else {
        p.ball.visible = true
        p.ball.position.set(it.x, it.y + it.size * 0.6 * k, it.z)
        p.ball.scale.setScalar(it.size * (0.3 + (it.kind === 'pop' ? 1.4 : 0.9) * k))
      }
    })
  })
  return <group ref={group} />
}

/** The predicted throw arc while aiming a tool that shows one. */
function AimArc() {
  const line = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(42 * 3), 3))
    const l = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: '#f6f1e4', dashSize: 0.25, gapSize: 0.18, transparent: true, opacity: 0.9, depthTest: false }))
    l.frustumCulled = false
    l.renderOrder = 10
    return l
  }, [])
  const dot = useMemo(() => new THREE.Mesh(new THREE.RingGeometry(0.18, 0.28, 24), new THREE.MeshBasicMaterial({ color: '#f0c86a', depthTest: false, side: THREE.DoubleSide })), [])
  useFrame(() => {
    const path = aimState.path
    line.visible = dot.visible = path.length > 1
    if (!line.visible) return
    const pos = line.geometry.attributes.position as THREE.BufferAttribute
    const n = Math.min(path.length, 42)
    for (let i = 0; i < n; i++) pos.setXYZ(i, path[i].x, path[i].y, path[i].z)
    pos.needsUpdate = true
    line.geometry.setDrawRange(0, n)
    line.computeLineDistances()
    const end = path[n - 1]
    dot.position.set(end.x, end.y + 0.05, end.z)
    dot.rotation.x = -Math.PI / 2
  })
  return (
    <>
      <primitive object={line} />
      <primitive object={dot} />
    </>
  )
}

const gateMat = new THREE.MeshStandardMaterial({ color: '#f6f1e4', roughness: 0.6 })
const nextMat = new THREE.MeshStandardMaterial({ color: '#f0c86a', emissive: '#7a5410', roughness: 0.4 })
/**
 * The next ring in the air shows through leaves and hills as a faint ghost, so you can always find it.
 * The ring itself is drawn normally (nextMat) on top of that, so you can still see whether the
 * drone is in front of it, inside it or behind it.
 */
const nextRingGhostMat = new THREE.MeshBasicMaterial({ color: '#f0c86a', transparent: true, opacity: 0.4, depthTest: false, depthWrite: false })

/** The shown course's gates and rings, the next one in gold (Blender pieces once loaded, courseModel.ts). */
function CourseView({ hm }: { hm: Heightmap }) {
  const group = useRef<THREE.Group>(null)
  const built = useRef<unknown>(null)
  const parts = useRef<THREE.Mesh[][]>([])
  const model = useCourseParts()
  useFrame(() => {
    const g = group.current
    const run = shownCourse.run
    if (!g) return
    const key = run ? [run, model] : null
    if (!sameKey(built.current, key)) {
      built.current = key
      g.clear()
      parts.current = []
      if (run) {
        run.course.gates.forEach((gate, i) => {
          const c = run.centre(i)
          const dir = travelDir(gate.heading)
          const holder = new THREE.Group()
          holder.position.copy(c)
          holder.rotation.y = Math.atan2(dir.x, dir.z)
          const meshes: THREE.Mesh[] = []
          // `base`: the piece's own look when it isn't the next gate; `keep`: never turns gold.
          const piece = (geo: THREE.BufferGeometry, mat: THREE.Material, keep = false) => {
            const m = new THREE.Mesh(geo, mat)
            m.userData.base = mat
            m.userData.keep = keep
            m.castShadow = true
            meshes.push(m)
            return m
          }
          if (gate.kind === 'ring') {
            const geo = model ? model.ring.geometry : new THREE.TorusGeometry(gate.width / 2, 0.16, 8, 40)
            const ring = piece(geo, model ? model.ring.material : gateMat)
            const ghost = new THREE.Mesh(geo, nextRingGhostMat)
            ghost.userData.ghost = true
            ghost.renderOrder = 20
            if (model) { ring.scale.setScalar(gate.width / 2); ghost.scale.setScalar(gate.width / 2) }
            meshes.push(ghost)
          } else {
            const h = gate.height ?? 4
            for (const s of [-1, 1]) {
              const x = (s * gate.width) / 2
              if (model) {
                piece(model.post.geometry, model.post.material).position.set(x, -0.5, 0)
                meshes[meshes.length - 1].scale.y = h
                piece(model.cap.geometry, model.cap.material, true).position.set(x, h - 0.5, 0)
                piece(model.foot.geometry, model.foot.material, true).position.set(x, -0.08, 0)
              } else {
                piece(new THREE.CylinderGeometry(0.12, 0.12, h, 8), gateMat).position.set(x, h / 2 - 0.5, 0)
              }
            }
            if (model) {
              const banner = piece(model.banner.geometry, model.banner.material)
              banner.scale.x = gate.width
              banner.position.y = h - 0.95
            } else {
              piece(new THREE.BoxGeometry(gate.width, 0.5, 0.05), gateMat).position.y = h - 0.6
            }
          }
          holder.add(...meshes)
          g.add(holder)
          parts.current.push(meshes)
        })
      }
    }
    if (!run) return
    parts.current.forEach((meshes, i) => {
      const isNext = i === run.next && !run.done
      for (const m of meshes) {
        if (m.userData.ghost) { m.visible = isNext; continue }
        if (!m.userData.keep) m.material = isNext ? nextMat : m.userData.base
        m.visible = !run.done && (isNext || i > run.next || (run.course.laps ?? 1) > 1)
      }
    })
  })
  void hm
  return <group ref={group} />
}

const sameKey = (a: unknown, b: unknown[] | null) =>
  a === b || (Array.isArray(a) && !!b && a.length === b.length && a.every((x, i) => x === b[i]))

const propMat = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true })
const PROP_MATS = {
  barrelRed: propMat('#b8432f'), barrelBand: propMat('#e8e2d0'), bale: propMat('#d6b25e'), baleEnd: propMat('#c49a45'),
  hive: propMat('#b88a3a'), hiveDark: propMat('#7a5524'), mouse: propMat('#8a7f74'), ear: propMat('#d9a3a0'),
}

/** One prop as a little group of shapes, standing on its bottom centre. */
/** Prop shapes, shared by every prop so rebuilding the props allocates no GPU buffers. */
const PROP_GEOS = {
  barrel: new THREE.CylinderGeometry(0.42, 0.42, 0.9, 14),
  band: new THREE.CylinderGeometry(0.43, 0.43, 0.08, 14),
  bale: new THREE.CylinderGeometry(0.75, 0.75, 1.2, 16),
  comb: [0, 1, 2, 3].map((i) => new THREE.SphereGeometry(0.28 - i * 0.05, 10, 8)),
  branch: new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6),
  mouse: new THREE.SphereGeometry(0.07, 8, 6),
  ear: new THREE.SphereGeometry(0.025, 6, 4),
}

/** Blender models of the props (scripts/blender/props/farmprops.py): roots barrel, bale, hive, mouse. */
const FARM_PROPS_URL = '/models/props/farmprops.glb'
useGLTF.preload(FARM_PROPS_URL)

function propMesh(p: Prop, models?: THREE.Object3D): THREE.Object3D {
  const model = models?.getObjectByName(p.kind)
  if (model) {
    const g = new THREE.Group()
    const m = model.clone(true)
    m.position.set(0, 0, 0)
    m.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true })
    g.add(m)
    g.rotation.y = p.rot ?? 0
    return g
  }
  const g = new THREE.Group()
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = true
    g.add(m)
    return m
  }
  if (p.kind === 'barrel') {
    add(PROP_GEOS.barrel, PROP_MATS.barrelRed, 0, 0.45)
    add(PROP_GEOS.band, PROP_MATS.barrelBand, 0, 0.7)
    add(PROP_GEOS.band, PROP_MATS.barrelBand, 0, 0.2)
  } else if (p.kind === 'bale') {
    // A round bale lying on its side, its flat ends facing along the ring.
    const b = add(PROP_GEOS.bale, PROP_MATS.bale, 0, 0.75)
    b.rotation.z = Math.PI / 2
  } else if (p.kind === 'hive') {
    // A wild hive hanging under a branch: stacked rounded combs.
    for (let i = 0; i < 4; i++) add(PROP_GEOS.comb[i], i % 2 ? PROP_MATS.hiveDark : PROP_MATS.hive, 0, -i * 0.17, 0)
    add(PROP_GEOS.branch, PROP_MATS.hiveDark, 0, 0.6, 0).rotation.z = 0.2
  } else {
    add(PROP_GEOS.mouse, PROP_MATS.mouse, 0, 0.06).scale.set(1, 0.8, 1.5)
    for (const s of [-1, 1]) add(PROP_GEOS.ear, PROP_MATS.ear, s * 0.04, 0.12, 0.06)
  }
  g.rotation.y = p.rot ?? 0
  return g
}

/** Game props (src/games/props.ts): barrels, bales, hives, mice. Mice only show when a game unhides them. */
function Props() {
  const models = useGLTF(FARM_PROPS_URL).scene
  const group = useRef<THREE.Group>(null)
  const version = useRef(-1)
  const meshes = useRef<{ p: Prop; o: THREE.Object3D }[]>([])
  useFrame(() => {
    const g = group.current
    if (!g) return
    if (version.current !== propsVersion.n) {
      version.current = propsVersion.n
      g.clear()
      meshes.current = allProps().map((p) => {
        const o = propMesh(p, models)
        g.add(o)
        return { p, o }
      })
    }
    for (const { p, o } of meshes.current) {
      o.position.set(p.x, p.y, p.z)
      o.rotation.y = p.rot ?? 0
      o.visible = !p.hidden
    }
  })
  return <group ref={group} />
}

/** A ring with a dot in its middle, in the XY plane, radius 1. */
function mergeRingDot() {
  const ring = new THREE.RingGeometry(0.72, 1, 28)
  const dot = new THREE.CircleGeometry(0.28, 16)
  const pos = [...ring.attributes.position.array, ...dot.attributes.position.array]
  const off = ring.attributes.position.count
  const index = [...ring.index!.array, ...Array.from(dot.index!.array, (i) => i + off)]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  ring.dispose()
  dot.dispose()
  return g
}
