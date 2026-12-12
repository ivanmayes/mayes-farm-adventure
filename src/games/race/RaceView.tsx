/**
 * The race layer in the scene: Dirt Rally's dirt ribbon and its props (with their colliders),
 * the best run's ghost while you race, and the ride held on the line through the countdown.
 * Mounted by <Games/> inside <Physics>.
 */
import { raceFeel, tickRaceFeel } from './feel'
import { useRaceHud } from './raceHud'
import { camFx } from '../../vehicles/garage'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { activeRun } from '../activities'
import { BIG_AIR, BIG_AIR_LANE, COURSES, drivenLine } from './courses'
import { buildRallyColliders, rallyPieces, TRACK_WIDTH } from './props'
import { raceState, tickRaceReturn } from './race'
import { ghostAt } from './ghost'
import { dirtTextures } from './dirtTexture'
import { registerGameState } from '../../debug/testHooks'
import { useCourseParts } from '../courseModel'
import { useVehicleModels, buildVehicleModel } from '../../vehicles/models'
import { SPECS } from '../../vehicles/specs'

// Made on first use (they paint a canvas): the track's dirt with its see-through edge, and the ramps' packed dirt.
let mats: { dirt: THREE.MeshStandardMaterial; ramp: THREE.MeshStandardMaterial } | null = null
function dirtMats() {
  if (mats) return mats
  const t = dirtTextures()
  mats = {
    dirt: new THREE.MeshStandardMaterial({ map: t.edge, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    ramp: new THREE.MeshStandardMaterial({ map: t.solid, color: '#d9cbb8', roughness: 0.95, vertexColors: true, flatShading: true }),
  }
  return mats
}
const baleMat = new THREE.MeshStandardMaterial({ color: '#d8b864', roughness: 0.9 })
const wrapMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.5 })
const woodMat = new THREE.MeshStandardMaterial({ color: '#6b5440', roughness: 0.9 })
const ghostMat = new THREE.MeshStandardMaterial({ color: '#bfe3ff', emissive: '#4a7aa0', transparent: true, opacity: 0.45, depthWrite: false })

/** A strip of dirt along a line (the rally line by default), laid on the ground. */
function ribbon(hm: Heightmap, line: [number, number][] = drivenLine(COURSES.find((c) => c.id === 'rally')!), half = TRACK_WIDTH / 2 + 2): THREE.BufferGeometry {
  // Across: 9 vertices over the track plus a soft edge each side (the texture fades out there).
  const cols = 9
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  let along = 0
  for (let i = 0; i < line.length; i++) {
    if (i) along += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)]
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1
    const sx = -dz / l, sz = dx / l
    for (let k = 0; k < cols; k++) {
      const u = k / (cols - 1), w = -half + u * half * 2
      const x = line[i][0] + sx * w, z = line[i][1] + sz * w
      pos.push(x, sampleHeight(hm, x, z) + 0.05, z)
      uv.push(u, along / 8)
    }
    if (i) for (let k = 0; k < cols - 1; k++) {
      const p0 = (i - 1) * cols + k, p1 = i * cols + k
      idx.push(p0, p0 + 1, p1, p0 + 1, p1 + 1, p1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Ramps and humps get the dirt too, laid on from above (every 5 m). */
function withTopUV(geo: THREE.BufferGeometry) {
  const p = geo.getAttribute('position')
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / 5; uv[i * 2 + 1] = p.getZ(i) / 5 + p.getY(i) / 5 }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  // Shade the faces so a ramp reads as a ramp: packed light top, sun-dried faces, darker damp sides and foot.
  geo.computeVertexNormals()
  const n = geo.getAttribute('normal')
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < p.count; i++) { lo = Math.min(lo, p.getY(i)); hi = Math.max(hi, p.getY(i)) }
  const col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const up = n.getY(i)
    const face = up > 0.97 ? 1.08 : up > 0.35 ? 0.92 : 0.66
    const foot = 0.78 + 0.22 * Math.min(1, (p.getY(i) - lo) / Math.max(0.3, hi - lo) * 1.6)
    const k = face * foot
    col[i * 3] = k; col[i * 3 + 1] = k * 0.97; col[i * 3 + 2] = k * 0.92
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return geo
}

export function RaceView({ hm }: { hm: Heightmap }) {
  const { world, rapier } = useRapier()
  useEffect(() => buildRallyColliders(rapier, world, hm), [rapier, world, hm])
  const rallyCount = useMemo(() => rallyPieces(hm).length, [hm])
  // What a player sees of the race, for tests and bots: the course, ride, level and the next gate.
  useEffect(() => registerGameState('race', () => {
    const cr = raceState.cr
    const next = cr && !cr.done ? cr.course.gates[cr.next] : null
    return {
      course: raceState.course?.id ?? null, ride: raceState.ride?.id ?? null, level: raceState.course ? raceState.level : null,
      passed: cr?.passed ?? 0, total: cr?.total ?? 0, nextGate: next ? [Math.round(next.x), Math.round(next.z)] : null,
      ghost: !!raceState.ghost, rallyPieces: rallyCount, landings: raceFeel.landings, perfect: raceFeel.perfect, fovAdd: camFx.fov,
      bestAir: raceState.bestAir, clean: raceState.clean, mission: raceState.mission ? { id: raceState.mission.id, done: raceState.mission.done } : null,
      hud: (({ on, you, lap, next }) => ({ on, you, lap, next }))(useRaceHud.getState()),
    }
  }), [rallyCount])

  const course = useCourseParts()
  const vehicleScene = useVehicleModels()
  const track = useMemo(() => {
    const g = new THREE.Group()
    g.name = 'race-rally'
    const strip = new THREE.Mesh(ribbon(hm), dirtMats().dirt)
    strip.renderOrder = 1
    strip.receiveShadow = true
    g.add(strip)
    // Big Air's run-in: a straight dirt strip up to the foot of the ramp, split every 4 m so it lies on the ground.
    const [s0] = BIG_AIR_LANE.points, runIn: [number, number][] = []
    for (let z = s0[1]; z > BIG_AIR.z; z -= 4) runIn.push([s0[0], z])
    runIn.push([BIG_AIR.x, BIG_AIR.z])
    const lane = new THREE.Mesh(ribbon(hm, runIn, BIG_AIR.width / 2 + 1), dirtMats().dirt)
    lane.renderOrder = 1
    lane.receiveShadow = true
    g.add(lane)
    const pieces = rallyPieces(hm)
    const posts = pieces.flatMap((p) => (p.kind === 'box' && p.what === 'post' ? [p] : []))
    let gateHung = false
    for (const p of pieces) {
      if (p.kind === 'hull') {
        const m = new THREE.Mesh(withTopUV(new ConvexGeometry(p.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)))), dirtMats().ramp)
        m.castShadow = m.receiveShadow = true
        g.add(m)
        continue
      }
      const holder = new THREE.Group()
      holder.position.set(...p.at)
      holder.rotation.y = p.yaw
      const add = (part: { geometry: THREE.BufferGeometry; material: THREE.Material }) => {
        const m = new THREE.Mesh(part.geometry, part.material)
        holder.add(m)
        return m
      }
      if (p.what === 'bale' && course?.bale) {
        // farmprops.py bale: axis x, bottom at y 0; the collider is axis z, centred.
        const m = course.bale.clone(true)
        holder.add(m)
        m.rotation.set(0, Math.PI / 2, 0)
        m.position.set(0, 0, 0)
        m.position.y = -p.half[1]
      } else if (p.what === 'post' && course) {
        add(course.cattlePost)
      } else if (p.what === 'rail' && course) {
        add(course.cattleFence)
        // The tube gate stands swung back along the first fence, hinged at the gateway end.
        if (!gateHung && posts.length) {
          gateHung = true
          const local = (x: number, z: number) => {
            const dx = x - p.at[0], dz = z - p.at[2]
            return dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw) // along the fence (local z)
          }
          const near = posts.reduce((a, b) => (Math.hypot(a.at[0] - p.at[0], a.at[2] - p.at[2]) < Math.hypot(b.at[0] - p.at[0], b.at[2] - p.at[2]) ? a : b))
          const sign = Math.sign(local(near.at[0], near.at[2])) || 1
          const gate = add(course.tubeGate)
          gate.position.set(0.3, -p.half[1], sign * (p.half[2] - 0.1))
          gate.rotation.y = sign > 0 ? Math.PI : 0
        }
      } else if (p.what === 'bale') {
        // A round bale lying on its side, net wrap on the curve.
        const bale = new THREE.Mesh(new THREE.CylinderGeometry(p.half[0], p.half[0], p.half[2] * 2, 20), baleMat)
        bale.rotation.x = Math.PI / 2
        const wrap = new THREE.Mesh(new THREE.CylinderGeometry(p.half[0] + 0.01, p.half[0] + 0.01, p.half[2] * 1.6, 20, 1, true), wrapMat)
        wrap.rotation.x = Math.PI / 2
        holder.add(bale, wrap)
      } else {
        holder.add(new THREE.Mesh(new THREE.BoxGeometry(p.half[0] * 2, p.half[1] * 2, p.half[2] * 2), woodMat))
        if (p.what === 'rail') for (const y of [-0.25, 0.25]) {
          const r = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, p.half[2] * 2), woodMat)
          r.position.set(0.06, y, 0)
          holder.add(r)
        }
      }
      holder.traverse((o) => { o.castShadow = true; o.receiveShadow = true })
      g.add(holder)
    }
    return g
  }, [hm, course])

  // The ghost: a translucent copy of the ride (Blender vehicles / runner once loaded), rebuilt per ride.
  const ghost = useMemo(() => { const g = new THREE.Group(); g.visible = false; return g }, [])
  const ghostFor = useRef<string | null>(null)
  const buildGhost = (rideId: string) => {
    ghost.clear()
    const kind = rideId === 'foot' ? null : (rideId as keyof typeof SPECS)
    let body: THREE.Object3D
    if (kind && SPECS[kind] && vehicleScene) {
      body = buildVehicleModel(kind, SPECS[kind], vehicleScene).root.clone(true)
    } else if (!kind && course) {
      body = new THREE.Mesh(course.ghostRunner.geometry, ghostMat)
    } else {
      const fallback = new THREE.Group()
      const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.1, 4, 12), ghostMat)
      capsule.position.y = 1
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 10), ghostMat)
      nose.rotation.x = -Math.PI / 2
      nose.position.set(0, 1.2, -0.7)
      fallback.add(capsule, nose)
      body = fallback
    }
    body.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) { m.material = ghostMat; m.castShadow = false; m.renderOrder = 2 }
      if ((o as THREE.Light).isLight) o.visible = false
    })
    // Stand it on the ground: the lowest point at y 0.
    body.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(body)
    if (Number.isFinite(box.min.y)) body.position.y -= box.min.y
    ghost.add(body)
  }
  const held = useRef(false)

  useFrame((_, dt) => {
    tickRaceReturn(hm)
    tickRaceFeel(Math.min(dt, 0.05), hm)
    const run = activeRun()
    const racing = !!run && !!raceState.course && run.spec.id.startsWith('race-')
    // Hold the ride on the line through the countdown.
    if (racing && run.phase === 'countdown' && raceState.sim && raceState.start) {
      const s = raceState.start, v = raceState.sim
      if (!held.current || Math.hypot(v.pos.x - s.x, v.pos.z - s.z) > 0.4) v.place(s.x, s.z, s.heading)
      held.current = true
    } else held.current = false
    // The ghost: your best run on this course, ride and level.
    const gh = racing ? raceState.ghost : null
    const at = gh && run!.phase === 'running' ? ghostAt(gh, run!.elapsed) : null
    ghost.visible = !!at
    if (at) {
      const key = `${raceState.ride?.id}:${!!vehicleScene}:${!!course}`
      if (ghostFor.current !== key) { ghostFor.current = key; buildGhost(raceState.ride?.id ?? 'foot') }
      ghost.position.set(at.x, sampleHeight(hm, at.x, at.z), at.z)
      ghost.rotation.y = at.heading
    }
  })

  return (
    <>
      <primitive object={track} />
      <primitive object={ghost} />
    </>
  )
}
