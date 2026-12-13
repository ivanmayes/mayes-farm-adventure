/**
 * Cross the Creek in the scene: the stepping stones for the level you're on (or will play),
 * a ring on the stone a hop would go to, crawdads on their stones, the bell on the far bank,
 * and the current's ripples on Shale Master. Stones, crawdads, the frog and the bell come from
 * the Blender creek kit (public/models/props/creek.glb, scripts/blender/props/creek.py); the code
 * shapes below stand in until it loads, or if it fails.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { makeRockMaterial } from '../../scene/rockMaterial'
import { mulberry32 } from '../../world/geometry'
import { courseFor, creekLevel, useCreekLevel, useCreekReady } from './creek'
import { crosser } from './crosser'
import { BELL, F, U, type Course, type Stone } from './course'
import { tippyTilt, type StoneKind } from './balance'
import { juice } from '../fx'
import { activeRun } from '../activities'
import { useModel } from '../../scene/useModel'
import { ghostAt, useCreekGhost } from './ghost'
import { useCourseParts } from '../courseModel'
import { useNet } from '../../net/roster'
import { remotes } from '../../net/remotes'
import { fx } from '../fx'
import { CENTRE, MAX_LANES } from './course'

export const CREEK_KIT_URL = '/models/props/creek.glb'

/** A copy of one named part of the kit, casting shadows. Geometry and materials stay shared. */
function kitPart(kit: THREE.Object3D, name: string): THREE.Object3D | null {
  const src = kit.getObjectByName(name)
  if (!src) return null
  const o = src.clone(true)
  o.position.set(0, 0, 0)
  o.rotation.set(0, 0, 0)
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; m.receiveShadow = true } })
  return o
}

/** Kit stones: origin at the top centre; [part, half-width of its top, depth below the top]. */
function kitStone(kind: StoneKind, i: number): [string, number, number] {
  const ab = i % 2 ? 'b' : 'a'
  switch (kind) {
    case 'rock': return ['rock_big', 0.62, 2]
    case 'tippy': return ['stone_tippy', 0.56, 0.95]
    case 'sink': return ['stone_sink', 0.5, 0.12]
    default: return [`stone_${kind}_${ab}`, 0.53, 1.5]
  }
}

/** A rough river stone: a squashed, jittered ball with a flat-ish top at y = 0. */
function stoneGeometry(seed: number, kind: StoneKind) {
  const g = new THREE.IcosahedronGeometry(1, 2)
  const rand = mulberry32(seed)
  const pos = g.attributes.position
  // Deep enough underneath to sit on the creek bed.
  const below = kind === 'rock' ? 2 : 2.4
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const j = 0.88 + rand() * 0.2
    v.multiplyScalar(j)
    // Flat top (shale slabs), rounder underneath; the tippy stone stays round.
    if (v.y > 0) v.y *= kind === 'tippy' ? 0.35 : 0.14
    else v.y *= below
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  return g
}

const LOOK: Record<StoneKind, { color: string; moss: number; rough?: number }> = {
  rock: { color: '#a08c72', moss: 0.25 },
  dry: { color: '#b0946e', moss: 0 },
  wet: { color: '#6c5947', moss: 0.05, rough: 0.38 },
  moss: { color: '#76844a', moss: 1 },
  tippy: { color: '#93806a', moss: 0.1 },
  sink: { color: '#7a6c5f', moss: 0.15, rough: 0.5 },
}

function useStoneParts() {
  const mats = useMemo(() => {
    const mats = {} as Record<StoneKind, THREE.Material>
    for (const k of Object.keys(LOOK) as StoneKind[]) {
      const { color, moss, rough } = LOOK[k]
      const m = makeRockMaterial({ color, moss, scale: 1.2 })
      if (rough !== undefined) m.roughness = rough
      mats[k] = m
    }
    return mats
  }, [])
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats])
  return mats
}

/** A little crawdad: the kit's, flicking its tail and snapping its claws, or a code one. */
function Crawdad({ kit, seed }: { kit: THREE.Object3D | null; seed: number }) {
  const model = useMemo(() => (kit ? kitPart(kit, 'crawdad') : null), [kit])
  useFrame((state) => {
    if (!model) return
    const t = state.clock.elapsedTime + seed
    const tail = model.getObjectByName('crawdad_tail'), l = model.getObjectByName('crawdad_claw_l'), r = model.getObjectByName('crawdad_claw_r')
    if (tail) tail.rotation.x = Math.max(0, Math.sin(t * 1.7)) ** 8 * 0.9
    const snap = Math.max(0, Math.sin(t * 2.3)) ** 4 * 0.5
    if (l) l.rotation.y = snap
    if (r) r.rotation.y = -snap
  })
  if (model) return <primitive object={model} />
  return (
    <group scale={0.9}>
      <mesh position={[0, 0.03, 0]} scale={[0.035, 0.025, 0.07]} castShadow><sphereGeometry args={[1, 10, 8]} /><meshStandardMaterial color="#9a3f22" roughness={0.5} /></mesh>
      <mesh position={[0, 0.025, -0.08]} scale={[0.03, 0.015, 0.05]}><sphereGeometry args={[1, 8, 6]} /><meshStandardMaterial color="#8a3a20" roughness={0.5} /></mesh>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.03, 0.03, 0.07]} rotation={[0, s * 0.35, 0]}>
          <mesh position={[0, 0, 0.03]} scale={[0.008, 0.008, 0.03]}><sphereGeometry args={[1, 6, 4]} /><meshStandardMaterial color="#9a3f22" /></mesh>
          <mesh position={[0, 0, 0.075]} scale={[0.018, 0.01, 0.028]}><sphereGeometry args={[1, 8, 6]} /><meshStandardMaterial color="#b4492a" roughness={0.45} /></mesh>
        </group>
      ))}
    </group>
  )
}

function Bell({ hm, kit }: { hm: Heightmap; kit: THREE.Object3D | null }) {
  const bell = useRef<THREE.Group>(null)
  const model = useMemo(() => (kit ? kitPart(kit, 'bell_post') : null), [kit])
  const y = sampleHeight(hm, BELL.x, BELL.z)
  const yaw = Math.atan2(F.x, F.z)
  useFrame(() => {
    const s = crosser.state
    const ring = s && (s.phase === 'done' || (s.phase === 'turn' && s.turned)) ? Math.sin(s.phaseT * 14) * Math.max(0, 1 - s.phaseT * 0.6) * 0.6 : 0
    if (bell.current) bell.current.rotation.x = ring
    const b = model?.getObjectByName('bell')
    if (b) b.rotation.x = ring
  })
  // The kit's arm points along +x: turn it to reach out over the path like the code post.
  if (model) return <primitive object={model} position={[BELL.x, y, BELL.z]} rotation={[0, yaw - Math.PI / 2, 0]} />
  return (
    <group position={[BELL.x, y, BELL.z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 1.1, 0]} castShadow><boxGeometry args={[0.12, 2.2, 0.12]} /><meshStandardMaterial color="#5a3d24" roughness={0.9} /></mesh>
      <mesh position={[0, 2.15, 0.25]} castShadow><boxGeometry args={[0.09, 0.09, 0.6]} /><meshStandardMaterial color="#5a3d24" roughness={0.9} /></mesh>
      <group ref={bell} position={[0, 2.1, 0.45]}>
        <mesh position={[0, -0.16, 0]} castShadow><cylinderGeometry args={[0.07, 0.16, 0.26, 16, 1, true]} /><meshStandardMaterial color="#d9a531" metalness={0.7} roughness={0.35} side={THREE.DoubleSide} /></mesh>
        <mesh position={[0, -0.3, 0]}><sphereGeometry args={[0.035, 8, 6]} /><meshStandardMaterial color="#4a3a22" /></mesh>
      </group>
    </group>
  )
}

function Stones({ course, mats, kit }: { course: Course; mats: Record<StoneKind, THREE.Material>; kit: THREE.Object3D | null }) {
  const kitStones = useMemo(() => {
    if (!kit) return null
    return course.stones.map((st) => {
      const [name, half, depth] = kitStone(st.kind, st.i)
      const o = kitPart(kit, name)
      if (!o) return null
      // Wide enough for the stone's footing, and deep enough to stand on the creek bed.
      const w = (st.r * (st.kind === 'rock' ? 1.1 : 1.02)) / half
      const d = st.kind === 'sink' ? 1 : Math.max(1, (st.y - course.water + 1.6) / depth)
      o.scale.set(w, d, w)
      return o
    })
  }, [kit, course])
  const frog = useMemo(() => (kit ? kitPart(kit, 'frog') : null), [kit])
  const frogStone = course.stones.find((st) => st.name === 'Frog Rock')
  const geos = useMemo(() => course.stones.map((s) => stoneGeometry(101 + s.i * 7 + course.stones.length, s.kind)), [course])
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos])
  const refs = useRef<(THREE.Group | null)[]>([])
  const crawdads = useRef<(THREE.Group | null)[]>([])
  const ring = useRef<THREE.Mesh>(null)
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.85, depthWrite: false }), [])
  useEffect(() => () => ringMat.dispose(), [ringMat])
  const gustT = useRef(0)
  useFrame((state, dt) => {
    const s = crosser.state && crosser.state.course === course ? crosser.state : null
    const t = state.clock.elapsedTime
    for (const st of course.stones) {
      const g = refs.current[st.i]
      if (!g) continue
      const sink = s ? s.sink[st.i] : 0
      g.position.y = st.y - sink
      // The tippy stone rocks while you stand on it (and a little on its own).
      const on = s && s.at === st.i && (s.phase === 'stand' || s.phase === 'windmill')
      g.rotation.z = st.kind === 'tippy' ? (on ? tippyTilt(s!.t) : Math.sin(t * 1.3 + st.i) * 0.02) : 0
      const c = crawdads.current[st.i]
      if (c) {
        // Crawdad Catch has them turn up anywhere; a golden one is bigger and glints.
        const worth = s ? s.crawdads.get(st.i) ?? 0 : st.crawdad ? 1 : 0
        c.visible = worth > 0
        c.scale.setScalar(worth > 1 ? 1.6 : 1)
        if (worth > 1 && Math.random() < dt * 4) juice.sparkles(st.x, st.y + 0.15, st.z, 1, '#ffd45a', 0.6)
        // Scuttle back and forth on the stone, and back off when you're close.
        c.position.x = Math.sin(t * 0.9 + st.i) * st.r * 0.4
        c.rotation.y = Math.cos(t * 0.9 + st.i) > 0 ? Math.PI / 2 : -Math.PI / 2
      }
      // Bubbles from a sinking stone.
      if (s && sink > 0.04 && Math.random() < dt * 8) juice.bubbles(st.x + (Math.random() - 0.5) * st.r, course.water - 0.2, st.z + (Math.random() - 0.5) * st.r, 1, course.water)
    }
    // The ring on the stone a hop would go to: gold for a long jump.
    const r = ring.current
    if (r) {
      const aimed = s && crosser.aimed >= 0 ? course.stones[crosser.aimed] : null
      r.visible = !!aimed
      if (aimed) {
        r.position.set(aimed.x, aimed.y - (s ? s.sink[aimed.i] : 0) + 0.06, aimed.z)
        const k = 1 + 0.07 * Math.sin(t * 7)
        r.scale.setScalar((aimed.r + 0.12) * k)
        ringMat.color.set(crosser.input.long ? '#ffb02e' : '#fff3a0')
      }
    }
    // The current: white ripples running downstream past the stones before a gust.
    if (s && s.gustSide !== 0) {
      gustT.current += dt
      if (gustT.current > 0.05) {
        gustT.current = 0
        const along = (Math.random() - 0.5) * 18
        const across = (Math.random() - 0.5) * 6 - 4
        const x = course.stones[s.at].x + U.x * along + F.x * across, z = course.stones[s.at].z + U.z * along + F.z * across
        juice.streak(x, course.water + 0.03, z, '#f4fbff', 0.05, 0.5)
      }
    }
  })
  return (
    <group>
      {course.stones.map((st: Stone) => (
        <group key={st.i} ref={(g) => { refs.current[st.i] = g }} position={[st.x, st.y, st.z]} rotation={[0, (st.i * 1.7) % Math.PI, 0]}>
          {/* The top's highest bumps sit at the stone's top (where your feet go). */}
          {kitStones?.[st.i]
            ? <primitive object={kitStones[st.i]!} />
            : <mesh geometry={geos[st.i]} material={mats[st.kind]} position-y={-0.15 * (st.r * 1.4 + 0.25) * (st.kind === 'tippy' ? 2.5 : 1)} scale={[st.r * (st.kind === 'rock' ? 1.15 : 1.08), st.r * 1.4 + 0.25, st.r * (st.kind === 'rock' ? 1.3 : 0.95)]} castShadow receiveShadow />}
          {!st.checkpoint && <group ref={(g) => { crawdads.current[st.i] = g }} position={[0, kitStones ? 0.01 : 0.03, 0]}><Crawdad kit={kit} seed={st.i * 1.3} /></group>}
          {frog && frogStone === st && <primitive object={frog} position={[st.r * 0.55, 0, -st.r * 0.3]} rotation={[0, -2.2, 0]} scale={1.3} />}
        </group>
      ))}
      <mesh ref={ring} rotation-x={-Math.PI / 2} material={ringMat} renderOrder={2}>
        <ringGeometry args={[0.86, 1, 40]} />
      </mesh>
    </group>
  )
}

const ghostMat = new THREE.MeshStandardMaterial({ color: '#bfe3ff', emissive: '#4a7aa0', transparent: true, opacity: 0.42, depthWrite: false })

/** Your best crossing, see-through, hopping the stones beside you. */
function GhostKid() {
  const parts = useCourseParts()
  const g = useRef<THREE.Group>(null)
  useFrame(() => {
    const { ghost, t } = useCreekGhost.getState()
    const p = ghost ? ghostAt(ghost, t) : null
    const o = g.current
    if (!o) return
    o.visible = !!p
    if (p) { o.position.set(p.x, p.y, p.z); o.rotation.y = p.facing }
  })
  return (
    <group ref={g} visible={false}>
      {parts
        ? <mesh geometry={parts.ghostRunner.geometry} material={ghostMat} rotation-y={Math.PI} renderOrder={2} />
        : <mesh material={ghostMat} position-y={0.75} renderOrder={2}><capsuleGeometry args={[0.25, 0.9, 4, 10]} /></mesh>}
    </group>
  )
}

/** How many lanes of stones a side-by-side race needs (the creek lobby you're in), else 1. */
function useLanes() {
  return useNet((n) => {
    const l = Object.values(n.lobbies).find((x) => !x.done && x.activity === 'creek' && x.racers.some((r) => r.id === n.me))
    return l ? Math.min(MAX_LANES, Math.max(1, l.racers.length)) : 1
  })
}

/** Someone else racing beside you falls in: you see their splash too. */
function RemoteSplashes({ water }: { water: number }) {
  const lastY = useMemo(() => new Map<string, number>(), [])
  useFrame(() => {
    for (const [id, buf] of remotes) {
      const p = buf.newest?.p
      if (!p || Math.hypot(p[0] - CENTRE.x, p[2] - CENTRE.z) > 20) { lastY.delete(id); continue }
      const was = lastY.get(id)
      lastY.set(id, p[1])
      if (was !== undefined && was > water - 0.3 && p[1] <= water - 0.3) {
        fx.splash(p[0], water, p[2], 1)
        juice.drops(p[0], water, p[2], 14, 2.4, 4)
        juice.ring(p[0], water + 0.02, p[2], 1.4, '#e9fbff')
      }
    }
  })
  return null
}

export function CreekView({ hm }: { hm: Heightmap }) {
  const ghost = useCreekGhost((s) => !!s.ghost)
  const lanes = useLanes()
  const version = useCreekReady((s) => s.version)
  const level = useCreekLevel((s) => s.level)
  const mats = useStoneParts()
  const kit = useModel(CREEK_KIT_URL)
  // Show the stones of the level being played, or the one the card is on.
  const course = useMemo(() => (version ? courseFor(activeRun()?.spec.id.startsWith('creek-') && crosser.state ? crosser.state.level : creekLevel()) : null), [version, level])
  // A side-by-side race: every racer's lane, yours included (crosser.state's course).
  const laneCourses = useMemo(() => {
    if (!course || lanes < 2) return []
    const mine = crosser.state?.course
    return Array.from({ length: lanes }, (_, k) => (mine && mine.lane === k ? mine : courseFor(course.level, k))).filter((c) => c !== course)
  }, [course, lanes, version])
  if (!course) return null
  return (
    <group>
      <Stones course={course} mats={mats} kit={kit} />
      {laneCourses.map((c) => <Stones key={c.lane} course={c} mats={mats} kit={kit} />)}
      {lanes > 1 && <RemoteSplashes water={course.water} />}
      <Bell hm={hm} kit={kit} />
      {ghost && <GhostKid />}
    </group>
  )
}
