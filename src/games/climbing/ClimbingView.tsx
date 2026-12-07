/**
 * The climbing bluff's face in the scene: the limestone wall (a mesh over the stretched
 * terrain, beds that stick out as ledges), the holds of every route, top-rope anchors and ropes,
 * fossils, the phoebe nest, the ridge cairn, route signs, the aim rings and the jump gauge.
 * Everything is built from face.ts / routes.ts, so the holds sit on the rock the climber touches.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { mulberry32 } from '../../world/geometry'
import { makeRockMaterial } from '../../scene/rockMaterial'
import { activeRun } from '../activities'
import { player } from '../../player/motor'
import { face, faceHeight, facePoint, faceNormal } from './face'
import { routes, routePoint, routeNormal, routeStart, GRADE_COLOUR, type HoldType, type Route } from './routes'
import { climber } from './climber'
import { JUMP_WINDOW } from './climb'
import { BLUFF_RUN, CAIRN, bluffLog, useBluffLog, useClimbReady } from './climbingGames'
import { tickRaise } from './raise'
import { ClimbHelp } from './ClimbHelp'
import { useStretch } from '../../world/bluffStretch'

const STEP_S = 0.6
const STEP_Y = 0.45
/** Metres at each end where the rock sinks back into the hill. */
const END_FADE = 9

function buildWall(hm: Heightmap) {
  const nS = Math.ceil(face.length / STEP_S) + 1
  let maxH = 0
  for (const c of face.cols) maxH = Math.max(maxH, c.top.y - c.foot.y)
  const nY = Math.ceil(maxH / STEP_Y) + 1
  const rows = nY + 2 // + the lip and the cap behind the top edge
  const pos = new Float32Array(nS * rows * 3)
  const col = new Float32Array(nS * rows * 3)
  const p = new THREE.Vector3(), n = new THREE.Vector3()
  const c = new THREE.Color()
  const base = new THREE.Color('#b9b2a2'), dark = new THREE.Color('#7d7568'), warm = new THREE.Color('#c4a77f'), streak = new THREE.Color('#5f5a52')
  for (let i = 0; i < nS; i++) {
    const s = Math.min(face.length, i * STEP_S)
    const h = faceHeight(s)
    faceNormal(s, n)
    const endK = Math.min(1, Math.min(s, face.length - s) / END_FADE)
    const sink = (1 - endK) * 3.5
    // A dark water streak down the face here and there.
    const st = Math.max(0, Math.sin(s * 0.37) * Math.sin(s * 0.11 + 1.3) - 0.55) * 2.2
    for (let j = 0; j < rows; j++) {
      let y: number
      if (j < nY) y = Math.min(h, (j / (nY - 1)) * h)
      else y = h
      facePoint(s, y, -sink, p)
      if (j === nY) p.addScaledVector(n, -0.8).y += 0.08 // the lip, rounded back
      if (j === nY + 1) { p.addScaledVector(n, -2.6); p.y = sampleHeight(hm, p.x, p.z) - 0.3 }
      const k = (i * rows + j) * 3
      pos[k] = p.x; pos[k + 1] = p.y; pos[k + 2] = p.z
      // Beds: alternating light and darker limestone, warm iron stains, a dark streak.
      const bed = Math.floor(y / 1.05 + 0.35 * Math.sin(s * 0.045))
      const r = mulberry32(bed * 7919 + 13)()
      c.copy(base).lerp(dark, r * 0.45).lerp(warm, Math.max(0, Math.sin(bed * 2.1 + s * 0.02)) * 0.25).lerp(streak, Math.min(0.6, st * (0.5 + 0.5 * (1 - y / Math.max(1, h)))))
      col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b
    }
  }
  const idx: number[] = []
  for (let i = 0; i < nS - 1; i++) for (let j = 0; j < rows - 1; j++) {
    const a = i * rows + j, b = (i + 1) * rows + j
    idx.push(a, b, a + 1, b, b + 1, a + 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

/** Shapes for each hold type, made to sit on the wall with +z out of the rock. */
function holdGeometry(type: HoldType) {
  let g: THREE.BufferGeometry
  switch (type) {
    case 'jug': g = new THREE.SphereGeometry(0.13, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2); g.rotateX(Math.PI / 2); g.scale(1.3, 0.8, 1); break
    case 'pocket': g = new THREE.TorusGeometry(0.085, 0.04, 5, 9); g.scale(1.2, 0.9, 0.8); break
    case 'crimp': g = new THREE.BoxGeometry(0.24, 0.045, 0.07); g.translate(0, 0, 0.035); break
    case 'ledge': g = new THREE.BoxGeometry(0.46, 0.08, 0.22); g.translate(0, -0.02, 0.1); break
    case 'loose': g = new THREE.DodecahedronGeometry(0.17, 0); g.scale(1.2, 0.9, 0.8); break
    case 'top': g = new THREE.TorusGeometry(0.06, 0.018, 5, 10); g.rotateX(Math.PI / 2); break
  }
  return g.toNonIndexed()
}

const HOLD_TYPES: HoldType[] = ['jug', 'pocket', 'crimp', 'ledge', 'loose']
const HOLD_TINT: Record<HoldType, string> = { jug: '#d8d0bf', pocket: '#4b443b', crimp: '#e6dfd0', ledge: '#cfc6b3', loose: '#a1866a', top: '#a9b0b8' }

function placeHolds(list: { r: Route; i: number }[], mesh: THREE.InstancedMesh) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), n = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1)
  const c = new THREE.Color()
  list.forEach(({ r, i }, k) => {
    const h = r.holds[i]
    routePoint(r, h.u, h.y, 0, p)
    routeNormal(r, n)
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
    const rr = mulberry32(i * 31 + r.seed)()
    s.setScalar(0.85 + rr * 0.35)
    m.compose(p, q, s)
    mesh.setMatrixAt(k, m)
    // Chalk on the holds, with a little of the route's colour so a route reads as a line.
    c.set(HOLD_TINT[h.type]).lerp(new THREE.Color(GRADE_COLOUR[r.grade]), h.type === 'pocket' ? 0.15 : 0.28)
    mesh.setColorAt(k, c)
  })
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.computeBoundingSphere()
}

function Wall({ hm }: { hm: Heightmap }) {
  const geo = useMemo(() => buildWall(hm), [hm])
  const mat = useMemo(() => {
    const m = makeRockMaterial({ color: '#ffffff', moss: 0.35, scale: 2.6 })
    m.vertexColors = true
    m.side = THREE.DoubleSide
    return m
  }, [])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  return <mesh geometry={geo} material={mat} castShadow receiveShadow />
}

function Holds() {
  const groups = useMemo(() => HOLD_TYPES.map((type) => {
    const list: { r: Route; i: number }[] = []
    for (const r of routes) r.holds.forEach((h, i) => { if (h.type === type) list.push({ r, i }) })
    return { type, list, geo: holdGeometry(type) }
  }), [])
  const mat = useMemo(() => makeRockMaterial({ color: '#ffffff', moss: 0.05, scale: 1.2 }), [])
  const refs = useRef<(THREE.InstancedMesh | null)[]>([])
  useEffect(() => { groups.forEach((g, k) => { const m = refs.current[k]; if (m) placeHolds(g.list, m) }) }, [groups])
  return (
    <>
      {groups.map((g, k) => (
        <instancedMesh key={g.type} ref={(m) => { refs.current[k] = m }} args={[g.geo, mat, Math.max(1, g.list.length)]} count={g.list.length} castShadow receiveShadow />
      ))}
      <Footholds mat={mat} />
    </>
  )
}

/** Footholds: little chalked edges the feet step onto (routes.ts footholds). */
function Footholds({ mat }: { mat: THREE.Material }) {
  const list = useMemo(() => routes.flatMap((r) => r.feet.filter((f) => f.chip).map((f) => ({ r, f }))), [])
  const geo = useMemo(() => {
    const g = new THREE.BoxGeometry(0.13, 0.035, 0.07)
    g.translate(0, 0, 0.03)
    return g.toNonIndexed()
  }, [])
  const ref = useRef<THREE.InstancedMesh>(null)
  useEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), n = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1)
    const c = new THREE.Color()
    list.forEach(({ r, f }, k) => {
      routePoint(r, f.u, f.y, 0, p)
      routeNormal(r, n)
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
      const rr = mulberry32(k * 17 + r.seed)
      s.set(0.8 + rr() * 0.5, 0.8 + rr() * 0.4, 1)
      m.compose(p, q, s)
      mesh.setMatrixAt(k, m)
      c.set('#d9d1c0').lerp(new THREE.Color(GRADE_COLOUR[r.grade]), 0.12)
      mesh.setColorAt(k, c)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [list])
  useEffect(() => () => geo.dispose(), [geo])
  return <instancedMesh ref={ref} args={[geo, mat, Math.max(1, list.length)]} count={list.length} receiveShadow />
}

/** Fossils (crinoid stems: a stack of little discs), the phoebe nest, the bolts at each top. */
function Details() {
  const version = useBluffLog((s) => s.version)
  const { fossils, nests, anchors } = useMemo(() => {
    const fossils: { p: THREE.Vector3; q: THREE.Quaternion; key: string }[] = []
    const nests: { p: THREE.Vector3; q: THREE.Quaternion }[] = []
    const anchors: { p: THREE.Vector3; q: THREE.Quaternion }[] = []
    const n = new THREE.Vector3()
    for (const r of routes) {
      routeNormal(r, n)
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)
      r.holds.forEach((h, i) => {
        if (h.fossil) fossils.push({ p: routePoint(r, h.u + 0.16, h.y + 0.06, 0.01), q, key: `${r.id}:${i}` })
        if (h.nest) nests.push({ p: routePoint(r, h.u, h.y + 0.02, 0.06), q })
      })
      anchors.push({ p: routePoint(r, 0, r.height, -1.6), q })
    }
    return { fossils, nests, anchors }
  }, [])
  return (
    <>
      {fossils.map((f) => {
        const found = bluffLog.fossils.has(f.key)
        return (
          <group key={f.key} position={f.p} quaternion={f.q}>
            {[0, 1, 2, 3, 4].map((k) => (
              <mesh key={k} position={[0, k * 0.045 - 0.09, 0.005]} rotation-x={Math.PI / 2}>
                <cylinderGeometry args={[0.028, 0.028, 0.035, 8]} />
                <meshStandardMaterial color={found ? '#e8c25a' : '#efe6cf'} roughness={0.7} emissive={found ? '#5a4310' : '#000'} />
              </mesh>
            ))}
          </group>
        )
      })}
      {nests.map((nst, k) => (
        <group key={k} position={nst.p} quaternion={nst.q}>
          <mesh position={[0, 0.03, 0.05]} rotation-x={Math.PI}>
            <sphereGeometry args={[0.09, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color="#6a5233" roughness={1} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[-0.025, 0.045, 0.05]}><sphereGeometry args={[0.022, 8, 6]} /><meshStandardMaterial color="#f4f1ea" /></mesh>
          <mesh position={[0.025, 0.045, 0.06]}><sphereGeometry args={[0.022, 8, 6]} /><meshStandardMaterial color="#f4f1ea" /></mesh>
        </group>
      ))}
      {anchors.map((a, k) => (
        <group key={k} position={a.p}>
          <mesh position={[0, 0.25, 0]}><cylinderGeometry args={[0.05, 0.05, 0.6, 6]} /><meshStandardMaterial color="#8d949b" metalness={0.6} roughness={0.4} /></mesh>
          <mesh position={[0, 0.5, 0]} rotation-x={Math.PI / 2}><torusGeometry args={[0.07, 0.018, 5, 10]} /><meshStandardMaterial color="#c9ced4" metalness={0.7} roughness={0.3} /></mesh>
        </group>
      ))}
      <group userData={{ version }} />
    </>
  )
}

/** A sign post at each route's foot in its grade colour. */
function Signs({ hm }: { hm: Heightmap }) {
  return (
    <>
      {routes.map((r) => {
        const st = routeStart(r)
        const n = routeNormal(r)
        // Beside the start ring, toward the wall and off to the left: the climbing camera looks from the right.
        const x = st.x - n.x * 1.5 - n.z * 2.4, z = st.z - n.z * 1.5 + n.x * 2.4
        const y = sampleHeight(hm, x, z)
        return (
          <group key={r.id} position={[x, y, z]} rotation-y={Math.atan2(n.x, n.z)}>
            <mesh position={[0, 0.6, 0]} castShadow><boxGeometry args={[0.08, 1.2, 0.08]} /><meshStandardMaterial color="#6b4f33" /></mesh>
            <mesh position={[0, 1.2, 0.05]} castShadow><boxGeometry args={[0.42, 0.42, 0.04]} /><meshStandardMaterial color={GRADE_COLOUR[r.grade]} /></mesh>
          </group>
        )
      })}
    </>
  )
}

/** The ridge cairn: a stone for every top. */
function Cairn({ hm }: { hm: Heightmap }) {
  useBluffLog((s) => s.version)
  const count = 4 + Math.min(30, bluffLog.tops)
  const stones = useMemo(() => {
    const rnd = mulberry32(77)
    const out: { p: [number, number, number]; s: number; r: number }[] = []
    let y = 0
    for (let i = 0; i < 34; i++) {
      const s = 0.42 - i * 0.009 + rnd() * 0.08
      out.push({ p: [(rnd() - 0.5) * 0.12, y + s * 0.35, (rnd() - 0.5) * 0.12], s, r: rnd() * 6 })
      y += s * 0.55
    }
    return out
  }, [])
  const gy = sampleHeight(hm, CAIRN.x, CAIRN.z)
  return (
    <group position={[CAIRN.x, gy - 0.05, CAIRN.z]}>
      {stones.slice(0, count).map((st, k) => (
        <mesh key={k} position={st.p} rotation={[st.r, st.r * 1.7, 0]} scale={[st.s, st.s * 0.6, st.s]} castShadow>
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color={k % 3 ? '#a59f92' : '#8f8a7e'} roughness={1} flatShading />
        </mesh>
      ))}
    </group>
  )
}

const UP = new THREE.Vector3(0, 1, 0)
/** The jump gauge ring's scale as the jump loads (p 0..1): big, shrinking to nothing. */
const gaugeScale = (p: number) => 2.6 * (1 - p) + 0.2

/** Ropes (hanging from each anchor to the foot; the one you're on runs to your harness), aim rings, the jump gauge, Bluff Run posts. */
function Live({ hm }: { hm: Heightmap }) {
  const ropes = useRef<THREE.Group>(null)
  const ringL = useRef<THREE.Mesh>(null)
  const ringR = useRef<THREE.Mesh>(null)
  const gauge = useRef<THREE.Mesh>(null)
  const target = useRef<THREE.Mesh>(null)
  const post = useRef<THREE.Group>(null)
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), n: new THREE.Vector3(), q: new THREE.Quaternion() }), [])
  const segs = useMemo(() => routes.map(() => [0, 1].map(() => new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 5), new THREE.MeshStandardMaterial({ color: '#d6462f', roughness: 0.8 })))), [])
  useEffect(() => {
    const g = ropes.current
    if (!g) return
    segs.flat().forEach((m) => g.add(m))
    return () => { segs.flat().forEach((m) => { g.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose() }) }
  }, [segs])

  const lay = (m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    const d = tmp.c.copy(b).sub(a)
    const len = d.length()
    m.position.copy(a).addScaledVector(d, 0.5)
    m.scale.set(1, Math.max(0.001, len), 1)
    m.quaternion.setFromUnitVectors(UP, d.normalize())
  }

  useFrame(({ clock }) => {
    // Ropes: anchor -> over the lip -> down to the foot, or to the harness of whoever's on it.
    routes.forEach((r, k) => {
      const anchor = routePoint(r, 0, r.height, -1.6, tmp.a)
      anchor.y += 0.5
      const on = climber.on && climber.route === r
      const lipU = on ? climber.pelvis.u * 0.5 : 0
      const lip = routePoint(r, lipU, r.height + 0.05, 0.12, tmp.b)
      lay(segs[k][0], anchor, lip)
      const end = on ? climber.body.harness : routePoint(r, 0.15, 0.4, 0.25, tmp.n)
      lay(segs[k][1], lip, end)
    })
    // Aim rings: where each hand would go (Kid: one ring), and the jump gauge.
    const s = climber.state
    const show = climber.on && s && climber.phase === 'climb' && !climber.locked && s.falling === 0
    const r = climber.route
    const kid = s?.level === 'kid'
    const ring = (mesh: THREE.Mesh | null, i: number, colour: string) => {
      if (!mesh) return
      mesh.visible = !!(show && r && i >= 0 && !s!.dyno)
      if (!mesh.visible || !r) return
      const h = r.holds[i]
      routePoint(r, h.u, h.y, 0.12, mesh.position)
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), routeNormal(r, tmp.n))
      const pulse = 1 + 0.12 * Math.sin(clock.elapsedTime * 7)
      mesh.scale.setScalar(pulse)
      ;(mesh.material as THREE.MeshBasicMaterial).color.set(colour)
    }
    if (kid) { ring(ringL.current, climber.aim.any, '#7cf27c'); if (ringR.current) ringR.current.visible = false }
    else { ring(ringL.current, climber.aim.l, '#5ab0ff'); ring(ringR.current, climber.aim.r, '#ffa040') }
    if (gauge.current && target.current) {
      const d = show && s?.dyno && r ? s.dyno : null
      gauge.current.visible = target.current.visible = !!d
      if (d && r && s) {
        const h = r.holds[d.hold]
        routePoint(r, h.u, h.y, 0.14, gauge.current.position)
        target.current.position.copy(gauge.current.position)
        routeNormal(r, tmp.n)
        gauge.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tmp.n)
        target.current.quaternion.copy(gauge.current.quaternion)
        // The ring shrinks from big to nothing; catch it while it sits on the target circle.
        const [lo, hi] = JUMP_WINDOW[s.level]
        gauge.current.scale.setScalar(gaugeScale(Math.min(1, d.p)))
        // The target band: the ring's size while the catch window is open.
        if (target.current.userData.level !== s.level) {
          target.current.geometry.dispose()
          target.current.geometry = new THREE.RingGeometry(0.17 * gaugeScale(hi), 0.17 * gaugeScale(lo), 32)
          target.current.userData.level = s.level
        }
        const inWindow = d.p >= lo && d.p <= hi
        ;(gauge.current.material as THREE.MeshBasicMaterial).color.set(inWindow ? '#7cf27c' : '#ffd24a')
      }
    }
    // Bluff Run: a glowing post at the next place to run to.
    const run = activeRun()
    const g = post.current
    if (g) {
      const stage = run?.spec.id === 'bluff-run' ? (run.data.climb as { bluffRun?: { stage: string } } | undefined)?.bluffRun?.stage : null
      g.visible = stage === 'toWall' || stage === 'toCairn'
      if (g.visible) {
        const phoebe = routes.find((x) => x.id === BLUFF_RUN.route)
        const at = stage === 'toWall' && phoebe ? routeStart(phoebe) : CAIRN
        g.position.set(at.x, sampleHeight(hm, at.x, at.z), at.z)
        const m = player.motor
        const far = m ? Math.hypot(m.pos.x - at.x, m.pos.z - at.z) : 0
        g.scale.set(1, 0.6 + Math.min(1.4, far / 60), 1)
      }
    }
  })
  return (
    <>
      <group ref={ropes} />
      <mesh ref={ringL} visible={false} renderOrder={5}>
        <ringGeometry args={[0.16, 0.21, 24]} />
        <meshBasicMaterial color="#7cf27c" transparent opacity={0.9} depthTest={false} />
      </mesh>
      <mesh ref={ringR} visible={false} renderOrder={5}>
        <ringGeometry args={[0.16, 0.21, 24]} />
        <meshBasicMaterial color="#ffa040" transparent opacity={0.9} depthTest={false} />
      </mesh>
      <mesh ref={gauge} visible={false} renderOrder={6}>
        <ringGeometry args={[0.15, 0.19, 32]} />
        <meshBasicMaterial color="#ffd24a" transparent opacity={0.95} depthTest={false} />
      </mesh>
      <mesh ref={target} visible={false} renderOrder={5}>
        <ringGeometry args={[0.1, 0.2, 32]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.35} depthTest={false} />
      </mesh>
      <group ref={post} visible={false}>
        <mesh position={[0, 4, 0]}>
          <cylinderGeometry args={[0.25, 0.25, 8, 10, 1, true]} />
          <meshBasicMaterial color="#ffd24a" transparent opacity={0.45} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      </group>
    </>
  )
}

export function ClimbingView({ hm }: { hm: Heightmap }) {
  const version = useClimbReady((s) => s.version)
  // The wall, holds and the rest only exist while the bluff is raised for a climb (raise.ts).
  const raised = useStretch((s) => (s.on ? s.version : 0))
  useFrame(() => tickRaise())
  if (!version || !face.ready || !routes.length) return null
  return (
    <group key={version}>
      <Signs hm={hm} />
      {raised > 0 && (
        <group key={raised}>
          <Wall hm={hm} />
          <Holds />
          <Details />
          <Cairn hm={hm} />
          <Live hm={hm} />
          <ClimbHelp />
        </group>
      )}
    </group>
  )
}
