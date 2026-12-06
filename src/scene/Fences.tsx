import { Suspense, useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { modelPart } from './modelPart'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import type { Vec2 } from '../world/layout'
import { fenceLayout, type Gap } from '../world/fences'
import { useTime } from '../world/time'

/**
 * Ozark cattle fence: green steel T-posts every 3.5 m with a wooden line post
 * every eighth, four strands of barbed wire, H-braced wooden corners, tube
 * gates where the farm tracks cross, and cattle guards where the gravel road
 * crosses the property line. Gates stand open so you can drive through.
 * Posts, rails and gates are modelled in Blender (scripts/blender/props/fences.py,
 * public/models/props/fences.glb); the code shapes below draw until that loads.
 */
const FENCES_URL = '/models/props/fences.glb'
useGLTF.preload(FENCES_URL)

const SPAN = 3.5
const WIRE_HEIGHTS = [0.45, 0.72, 0.99, 1.26]
const DRIVEWAY_GUARD: Gap = { at: [-333, -587], angle: Math.PI / 2 + 0.12, width: 5.5, kind: 'cattleGuard', roadAngle: 0.12 }

const mats = {
  tpost: new THREE.MeshStandardMaterial({ color: '#2f5b3b', roughness: 0.6, metalness: 0.3, flatShading: true }),
  tip: new THREE.MeshStandardMaterial({ color: '#e8e6df', roughness: 0.6, flatShading: true }),
  wood: new THREE.MeshStandardMaterial({ color: '#7b6a55', roughness: 1, flatShading: true }),
  galv: new THREE.MeshStandardMaterial({ color: '#b1b8ba', roughness: 0.4, metalness: 0.6, flatShading: true }),
  pit: new THREE.MeshStandardMaterial({ color: '#2a2622', roughness: 1 }),
  concrete: new THREE.MeshStandardMaterial({ color: '#a7a39a', roughness: 0.95, flatShading: true }),
}

/** Barbed wire: a twisted strand with a barb every ~13 cm, on a narrow alpha-tested card. */
function barbedTexture() {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 16
  const g = c.getContext('2d')!
  g.strokeStyle = '#6f7275'
  g.lineWidth = 2
  g.beginPath()
  for (let x = 0; x <= 64; x += 2) g.lineTo(x, 8 + Math.sin((x / 64) * Math.PI * 4) * 1.2)
  g.stroke()
  g.lineWidth = 1.5
  for (const x of [16, 48]) {
    g.beginPath(); g.moveTo(x - 4, 2); g.lineTo(x + 4, 14); g.stroke()
    g.beginPath(); g.moveTo(x + 4, 2); g.lineTo(x - 4, 14); g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function resample(points: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [points[0]]
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]]
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  return out
}

/** Wire strands between posts, as one merged mesh: two crossed cards per span and strand. */
function wireGeometry(hm: Heightmap, runs: Vec2[][]) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  const W = 0.05
  for (const run of runs) {
    const pts = resample(run, SPAN)
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1]
      const ay = sampleHeight(hm, ax, az), by = sampleHeight(hm, bx, bz)
      const len = Math.hypot(bx - ax, bz - az)
      const nx = -(bz - az) / len, nz = (bx - ax) / len
      for (const h of WIRE_HEIGHTS) {
        // A little sag mid-span is implied by the texture; the strands run straight post to post.
        for (const [ox, oy, oz] of [[0, W / 2, 0], [nx * W / 2, 0, nz * W / 2]]) {
          const base = pos.length / 3
          pos.push(ax - ox, ay + h - oy, az - oz, bx - ox, by + h - oy, bz - oz, bx + ox, by + h + oy, bz + oz, ax + ox, ay + h + oy, az + oz)
          const u = len / 0.26
          uv.push(0, 0, u, 0, u, 1, 0, 1)
          idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
        }
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** One T-post: the stake with a white-painted top. Two parts, matching mats.tpost and mats.tip. */
function tpostParts() {
  const stake = mergeGeometries([new THREE.BoxGeometry(0.045, 1.5, 0.012), new THREE.BoxGeometry(0.012, 1.5, 0.04).translate(0, 0, 0.014)])!.translate(0, 0.75 - 0.15, 0)
  const tip = new THREE.BoxGeometry(0.05, 0.09, 0.05).translate(0, 1.38, 0.005)
  return [stake, tip]
}

function Instanced({ geometry, material, matrices, shadows = true }: { geometry: THREE.BufferGeometry; material: THREE.Material; matrices: THREE.Matrix4[]; shadows?: boolean }) {
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(geometry, material, Math.max(1, matrices.length))
    matrices.forEach((mm, i) => m.setMatrixAt(i, mm))
    m.count = matrices.length
    m.castShadow = shadows
    m.receiveShadow = true
    m.computeBoundingSphere()
    return m
  }, [geometry, material, matrices, shadows])
  useEffect(() => () => mesh.dispose(), [mesh])
  return <primitive object={mesh} />
}

/** Tube gate hung on a braced post, swung open. model: the Blender gate (4.6 m long along x, stretched a little to fit). */
function PipeGate({ hm, gap, model }: { hm: Heightmap; gap: Gap; model?: { geometry: THREE.BufferGeometry; material: THREE.Material } }) {
  const geo = useMemo(() => {
    const len = gap.width - 0.4
    const parts: THREE.BufferGeometry[] = []
    for (const h of [0.25, 0.5, 0.75, 1.0, 1.25]) parts.push(new THREE.CylinderGeometry(0.022, 0.022, len, 6).rotateZ(Math.PI / 2).translate(len / 2, h, 0))
    for (const x of [0.02, len / 3, (2 * len) / 3, len - 0.02]) parts.push(new THREE.CylinderGeometry(0.02, 0.02, 1.05, 6).translate(x, 0.75, 0))
    // Diagonal brace.
    const diag = Math.hypot(len / 3, 1)
    parts.push(new THREE.CylinderGeometry(0.016, 0.016, diag, 5).rotateZ(Math.atan2(len / 3, 1)).translate(len / 6, 0.75, 0))
    return mergeGeometries(parts)!
  }, [gap])
  const hinge: Vec2 = [gap.at[0] - Math.cos(gap.angle) * (gap.width / 2 - 0.2), gap.at[1] - Math.sin(gap.angle) * (gap.width / 2 - 0.2)]
  // Swung 75° off the fence line, away from the road.
  const open = gap.angle + 1.3
  const at: [number, number, number] = [hinge[0], sampleHeight(hm, hinge[0], hinge[1]) + 0.05, hinge[1]]
  if (model) return <mesh geometry={model.geometry} material={model.material} position={at} rotation-y={-open} scale-x={(gap.width - 0.4) / GATE_LEN} castShadow />
  return <mesh geometry={geo} material={mats.galv} position={at} rotation-y={-open} castShadow />
}

/** Steel pipes across a pit, with concrete sides: livestock won't cross it, wheels will. */
function CattleGuard({ hm, gap }: { hm: Heightmap; gap: Gap }) {
  const geo = useMemo(() => {
    const w = gap.width // across the road
    const parts: THREE.BufferGeometry[] = []
    for (let i = 0; i < 9; i++) parts.push(new THREE.CylinderGeometry(0.05, 0.05, w, 8).rotateX(Math.PI / 2).translate(-1.2 + i * 0.3, 0.04, 0))
    return mergeGeometries(parts)!
  }, [gap])
  // Pipes flush with the road (roads are painted on the graded terrain); the pit box stays under the ground.
  const y = sampleHeight(hm, gap.at[0], gap.at[1]) + 0.02
  return (
    <group position={[gap.at[0], y, gap.at[1]]} rotation-y={-gap.roadAngle}>
      <mesh material={mats.pit} position-y={-0.33} receiveShadow>
        <boxGeometry args={[2.6, 0.6, gap.width - 0.2]} />
      </mesh>
      <mesh geometry={geo} material={mats.galv} castShadow receiveShadow />
      {[-1, 1].map((s) => (
        <mesh key={s} material={mats.concrete} position={[0, 0, (s * gap.width) / 2]} castShadow receiveShadow>
          <boxGeometry args={[2.9, 0.5, 0.35]} />
        </mesh>
      ))}
    </group>
  )
}

/** Length of the Blender gate (scripts/blender/props/fences.py GATE_LEN). */
const GATE_LEN = 4.6

export function Fences({ hm }: { hm: Heightmap }) {
  const fl = useMemo(() => fenceLayout(), [])
  const season = useTime((s) => s.season)
  const { tposts, woodPosts, rails, wires } = useMemo(() => {
    const tposts: THREE.Matrix4[] = []
    const woodPosts: THREE.Matrix4[] = []
    const rails: THREE.Matrix4[] = []
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1)
    let n = 0
    for (const run of fl.runs) {
      const pts = resample(run, SPAN)
      pts.forEach(([x, z], i) => {
        const nb = pts[Math.min(i + 1, pts.length - 1)], pb = pts[Math.max(i - 1, 0)]
        const a = Math.atan2(nb[1] - pb[1], nb[0] - pb[0])
        // Slight lean and twist per post so the line doesn't look ruled.
        const h = Math.sin(x * 12.9 + z * 78.2) * 43758.5
        const r = h - Math.floor(h)
        q.setFromEuler(new THREE.Euler((r - 0.5) * 0.06, -a + (r - 0.5) * 0.3, (r - 0.5) * 0.05))
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, sampleHeight(hm, x, z), z), q, one)
        // Wooden line post every eighth, and at both ends of every run.
        if (n++ % 8 === 0 || i === 0 || i === pts.length - 1) woodPosts.push(m)
        else tposts.push(m)
      })
    }
    // H-braces: two posts 2.4 m apart, a rail between them near the top.
    for (const b of fl.braces) {
      const dx = Math.cos(b.angle), dz = Math.sin(b.angle)
      const y0 = sampleHeight(hm, b.at[0], b.at[1])
      const other: Vec2 = [b.at[0] - dx * 2.4, b.at[1] - dz * 2.4]
      for (const p of [b.at, other]) {
        woodPosts.push(new THREE.Matrix4().compose(new THREE.Vector3(p[0], sampleHeight(hm, p[0], p[1]), p[1]), q.setFromAxisAngle(up, 0), new THREE.Vector3(1.4, 1.1, 1.4)))
      }
      const mid = new THREE.Vector3((b.at[0] + other[0]) / 2, y0 + 1.2, (b.at[1] + other[1]) / 2)
      rails.push(new THREE.Matrix4().compose(mid, q.setFromAxisAngle(up, -b.angle), one))
    }
    return { tposts, woodPosts, rails, wires: wireGeometry(hm, fl.runs) }
  }, [hm, fl])

  const geos = useMemo(() => {
    const [stake, tip] = tpostParts()
    return {
      stake,
      tip,
      wood: new THREE.CylinderGeometry(0.075, 0.09, 1.9, 7).translate(0, 0.95 - 0.25, 0),
      rail: new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6).rotateZ(Math.PI / 2),
    }
  }, [])
  const wireMat = useMemo(() => new THREE.MeshStandardMaterial({ map: barbedTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.5 }), [])
  // Winter wood looks a little greyer and wetter.
  useEffect(() => { mats.wood.color.set(season === 'winter' ? '#6f655a' : '#7b6a55') }, [season])
  useEffect(() => () => { wires.dispose(); wireMat.map?.dispose(); wireMat.dispose() }, [wires, wireMat])

  const codeParts = (
    <>
      <Instanced geometry={geos.stake} material={mats.tpost} matrices={tposts} />
      <Instanced geometry={geos.tip} material={mats.tip} matrices={tposts} shadows={false} />
      <Instanced geometry={geos.wood} material={mats.wood} matrices={woodPosts} />
      <Instanced geometry={geos.rail} material={mats.wood} matrices={rails} />
      {fl.gaps.map((g, i) => (g.kind === 'gate' ? <PipeGate key={i} hm={hm} gap={g} /> : null))}
    </>
  )
  return (
    <group>
      <Suspense fallback={codeParts}>
        <ModelParts hm={hm} gaps={fl.gaps} tposts={tposts} woodPosts={woodPosts} rails={rails} />
      </Suspense>
      <mesh geometry={wires} material={wireMat} />
      {fl.gaps.map((g, i) => (g.kind === 'cattleGuard' ? <CattleGuard key={i} hm={hm} gap={g} /> : null))}
      <CattleGuard hm={hm} gap={DRIVEWAY_GUARD} />
    </group>
  )
}

/** The Blender posts, rails and gates, instanced on the same spots as the code ones. */
function ModelParts({ hm, gaps, tposts, woodPosts, rails }: { hm: Heightmap; gaps: Gap[]; tposts: THREE.Matrix4[]; woodPosts: THREE.Matrix4[]; rails: THREE.Matrix4[] }) {
  const gltf = useGLTF(FENCES_URL)
  const season = useTime((s) => s.season)
  const parts = useMemo(() => {
    const get = (name: string) => {
      const p = modelPart(gltf.scene, name)
      return p ? { geometry: p.geometry, material: (p.material as THREE.MeshStandardMaterial).clone() } : null
    }
    return { tpost: get('tpost'), wood: get('wood_post'), rail: get('rail'), gate: get('gate') }
  }, [gltf])
  // Winter wood looks a little greyer and wetter.
  useEffect(() => {
    for (const p of [parts.wood, parts.rail]) (p?.material as THREE.MeshStandardMaterial | undefined)?.color.set(season === 'winter' ? '#d8d4ce' : '#ffffff')
  }, [parts, season])
  return (
    <>
      {parts.tpost && <Instanced geometry={parts.tpost.geometry} material={parts.tpost.material} matrices={tposts} />}
      {parts.wood && <Instanced geometry={parts.wood.geometry} material={parts.wood.material} matrices={woodPosts} />}
      {parts.rail && <Instanced geometry={parts.rail.geometry} material={parts.rail.material} matrices={rails} />}
      {gaps.map((g, i) => (g.kind === 'gate' ? <PipeGate key={i} hm={hm} gap={g} model={parts.gate ?? undefined} /> : null))}
    </>
  )
}

/** Cattle guards, for the terrain marks and physics (the driveway one isn't on a fence). */
export const cattleGuards = () => [...fenceLayout().gaps.filter((g) => g.kind === 'cattleGuard'), DRIVEWAY_GUARD]
