/**
 * The race layer in the scene: Dirt Rally's dirt ribbon and its props (with their colliders),
 * the best run's ghost while you race, and the ride held on the line through the countdown.
 * Mounted by <Games/> inside <Physics>.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { activeRun } from '../activities'
import { COURSES, drivenLine } from './courses'
import { buildRallyColliders, rallyPieces, TRACK_WIDTH } from './props'
import { raceState, tickRaceReturn } from './race'
import { ghostAt } from './ghost'
import { registerGameState } from '../../debug/testHooks'

const dirtMat = new THREE.MeshStandardMaterial({ color: '#8a6a48', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
const rampMat = new THREE.MeshStandardMaterial({ color: '#7a5a3c', roughness: 0.95 })
const baleMat = new THREE.MeshStandardMaterial({ color: '#d8b864', roughness: 0.9 })
const wrapMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.5 })
const woodMat = new THREE.MeshStandardMaterial({ color: '#6b5440', roughness: 0.9 })
const ghostMat = new THREE.MeshStandardMaterial({ color: '#bfe3ff', emissive: '#4a7aa0', transparent: true, opacity: 0.45, depthWrite: false })

/** A strip of dirt along the rally line, laid on the ground. */
function ribbon(hm: Heightmap): THREE.BufferGeometry {
  const line = drivenLine(COURSES.find((c) => c.id === 'rally')!)
  const pos: number[] = [], idx: number[] = []
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)]
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1
    const sx = -dz / l, sz = dx / l
    for (const w of [-TRACK_WIDTH / 2 - 0.5, TRACK_WIDTH / 2 + 0.5]) {
      const x = line[i][0] + sx * w, z = line[i][1] + sz * w
      pos.push(x, sampleHeight(hm, x, z) + 0.06, z)
    }
    if (i) idx.push((i - 1) * 2, (i - 1) * 2 + 1, i * 2, (i - 1) * 2 + 1, i * 2 + 1, i * 2)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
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
      ghost: !!raceState.ghost, rallyPieces: rallyCount,
    }
  }), [rallyCount])

  const track = useMemo(() => {
    const g = new THREE.Group()
    g.name = 'race-rally'
    const strip = new THREE.Mesh(ribbon(hm), dirtMat)
    strip.receiveShadow = true
    g.add(strip)
    for (const p of rallyPieces(hm)) {
      if (p.kind === 'hull') {
        const m = new THREE.Mesh(new ConvexGeometry(p.points.map(([x, y, z]) => new THREE.Vector3(x, y, z))), rampMat)
        m.castShadow = m.receiveShadow = true
        g.add(m)
        continue
      }
      const holder = new THREE.Group()
      holder.position.set(...p.at)
      holder.rotation.y = p.yaw
      if (p.what === 'bale') {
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
      holder.traverse((o) => { o.castShadow = true })
      g.add(holder)
    }
    return g
  }, [hm])

  const ghost = useMemo(() => {
    const g = new THREE.Group()
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 1.1, 4, 12), ghostMat)
    body.position.y = 1
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 10), ghostMat)
    nose.rotation.x = -Math.PI / 2
    nose.position.set(0, 1.2, -0.7)
    g.add(body, nose)
    g.visible = false
    return g
  }, [])
  const held = useRef(false)

  useFrame(() => {
    tickRaceReturn(hm)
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
