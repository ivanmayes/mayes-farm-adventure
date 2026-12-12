import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../terrain/heightmap'
import { layout, type Vec2 } from '../world/layout'
import { fieldDistance, mulberry32, pointInPolygon } from '../world/geometry'
import { COW_PENS } from '../world/farmsteadFences'
import { registerGameState } from '../debug/testHooks'

/**
 * Livestock (Quaternius Ultimate Animated Animal Pack, CC0):
 * a black Angus herd (about 75 head with two bulls) in the pastures, horses and a donkey near the
 * farmstead. Each animal grazes, idles and ambles to a new spot inside its home range.
 * Deer and other wild animals live in src/wildlife/.
 *
 * Close up each animal is a skinned, animated model. Past LOD_DIST it swaps to a
 * frozen grazing pose drawn with one instanced mesh per kind (a herd of 75 costs
 * a handful of draw calls), and very far ones aren't drawn at all.
 */

export const animalModelUrl = (name: string) => `${import.meta.env.BASE_URL}models/animals/${name}.glb`
const url = animalModelUrl
const KINDS = {
  Cow: { length: 2.3, walk: 1.1 },
  Bull: { length: 2.6, walk: 1.0 },
  Horse: { length: 2.4, walk: 1.5 },
  Horse_White: { length: 2.4, walk: 1.5 },
  Donkey: { length: 1.9, walk: 1.2 },
} as const
type Kind = keyof typeof KINDS

/** Within this distance an animal is its animated, skinned self; further out a static instanced copy. */
const LOD_DIST = 75
const DRAW_DIST = 650

interface Herd {
  kind: Kind[]
  /** Home range: a field id, or a centre and radius. */
  field?: string
  center?: Vec2
  radius?: number
  /** A fenced pen: they stay inside its outline, this far (m) off the fence. */
  pen?: Vec2[]
}

/** The farm runs about 75 head of black Angus, split between the two pastures. */
const cows = (n: number): Kind[] => Array.from({ length: n }, () => 'Cow')
const HERDS: Herd[] = [
  { field: 'middle-pasture', kind: [...cows(17), 'Bull', ...cows(17)] },
  { field: 'southwest-pasture', kind: [...cows(20), 'Bull', ...cows(19)] },
  // The west field, round the barrel race (places.ts 'horse-herd'; Ivan moved them off the north hay field 2026-12-07).
  { center: [-425, -540], radius: 45, kind: ['Horse', 'Horse_White', 'Horse', 'Donkey'] },
  // The two pens by the big barn, down the west drive (Ivan, 2026-12-06; world/farmsteadFences.ts).
  ...COW_PENS.map((p, i): Herd => ({ pen: p.outline, center: centroid(p.outline), radius: 30, kind: cows(i === 0 ? 4 : 3) })),
]

type State = 'graze' | 'idle' | 'walk'

/**
 * A herd animal you can ride (src/animals/state.ts). While it's claimed the herd copy
 * is hidden and stands still; releasing it puts it where you got off.
 */
export interface Rideable {
  kind: string
  root: THREE.Group
  heading: number
  claimed: boolean
}
/**
 * Where you stand on foot (the player writes it): herd animals within HERD_WAIT m stop walking
 * off and stand for you, so you can climb on (src/animals/state.ts FREE_RIDE).
 */
export const herdWait = { on: false, x: 0, z: 0 }
const HERD_WAIT = 7
/** The live herd animals, for riding. Filled when <Animals/> mounts. */
export const herdAnimals: Rideable[] = []

/** The closest unclaimed herd animal of these kinds within reach, or null. */
export function nearestRideable(kinds: readonly string[], x: number, z: number, within = Infinity): Rideable | null {
  let best: Rideable | null = null, bd = within
  for (const a of herdAnimals) {
    if (a.claimed || !kinds.includes(a.kind)) continue
    const d = Math.hypot(a.root.position.x - x, a.root.position.z - z)
    if (d < bd) { bd = d; best = a }
  }
  return best
}

/**
 * A whinny answered: herd animals of these kinds within `within` m stop grazing and
 * walk over (staying in their own field). Returns how many come.
 */
export function callHerd(kinds: readonly string[], x: number, z: number, within: number): number {
  let n = 0
  for (const r of herdAnimals) {
    const a = r as Animal
    if (a.claimed || !kinds.includes(a.kind) || !a.mixer) continue
    const d = Math.hypot(a.root.position.x - x, a.root.position.z - z)
    if (d > within || d < 4) continue
    const k = 3 / d
    a.target = [x + (a.root.position.x - x) * k, z + (a.root.position.z - z) * k]
    a.state = 'walk'
    a.timer = 25
    a.callT = 1
    n++
  }
  return n
}

interface Animal extends Rideable {
  /** Set by callHerd: the walk over starts at once (Animals' frame picks up the clip). */
  callT?: number
  kind: Kind
  herd: Herd
  root: THREE.Group
  mixer: THREE.AnimationMixer
  actions: Record<string, THREE.AnimationAction>
  current?: THREE.AnimationAction
  state: State
  timer: number
  target: Vec2
  speed: number
  heading: number
}

const PEN_MARGIN = 1.8
function centroid(pts: Vec2[]): Vec2 {
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]
}
function distToOutline(p: Vec2, pts: Vec2[]) {
  let best = Infinity
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    const vx = b[0] - a[0], vz = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / (vx * vx + vz * vz || 1)))
    best = Math.min(best, Math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vz * t))
  }
  return best
}

/** Is a point a reasonable place for this herd to stand? */
function inRange(hm: Heightmap, herd: Herd, p: Vec2) {
  const { sizeX, sizeZ } = hm.meta
  if (Math.abs(p[0]) > sizeX / 2 - 20 || Math.abs(p[1]) > sizeZ / 2 - 20) return false
  if (slopeDegrees(hm, p[0], p[1]) > 22) return false
  if (layout.ponds.some((pd) => Math.hypot((p[0] - pd.center[0]) / pd.radius[0], (p[1] - pd.center[1]) / pd.radius[1]) < 1.4)) return false
  if (herd.pen) return pointInPolygon(p, herd.pen) && distToOutline(p, herd.pen) > PEN_MARGIN
  if (layout.buildings.some((b) => Math.hypot(p[0] - b.position[0], p[1] - b.position[1]) < 18)) return false
  if (herd.field) {
    const f = layout.fields.find((x) => x.id === herd.field)!
    return fieldDistance(p, f) < -6
  }
  return Math.hypot(p[0] - herd.center![0], p[1] - herd.center![1]) < herd.radius!
}

function randomSpot(hm: Heightmap, herd: Herd, near: Vec2 | null, rand: () => number, reach: number): Vec2 {
  const f = herd.field ? layout.fields.find((x) => x.id === herd.field)! : null
  // Strayed outside: head back into the home range.
  if (near && !inRange(hm, herd, near)) near = null
  const c: Vec2 = near ?? (f ? f.center : herd.center!)
  const r = near ? reach : f ? Math.max(f.size[0], f.size[1]) / 2 : herd.radius!
  for (let i = 0; i < 30; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r
    const p: Vec2 = [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d]
    if (inRange(hm, herd, p)) return p
  }
  return near ?? c
}

export function Animals({ hm }: { hm: Heightmap }) {
  const gltfs = useGLTF(Object.keys(KINDS).map(url))
  const sources = useMemo(() => {
    const out = {} as Record<Kind, { scene: THREE.Object3D; clips: THREE.AnimationClip[]; scale: number; lift: number }>
    ;(Object.keys(KINDS) as Kind[]).forEach((k, i) => {
      const g = gltfs[i]
      g.scene.traverse((o) => {
        const m = o as THREE.SkinnedMesh
        if (!m.isSkinnedMesh) return
        m.castShadow = true
        m.receiveShadow = true
        const mat = m.material as THREE.MeshStandardMaterial
        mat.vertexColors = true
        mat.roughness = 0.85
        if (k === 'Cow' || k === 'Bull') angus(m.geometry, mat)
      })
      g.scene.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(g.scene, true)
      const size = box.getSize(new THREE.Vector3())
      const scale = KINDS[k].length / Math.max(size.x, size.z)
      out[k] = { scene: g.scene, clips: g.animations, scale, lift: -box.min.y * scale }
    })
    return out
  }, [gltfs])

  // Far copies: each kind baked once in a grazing pose, drawn instanced.
  const far = useMemo(() => {
    const out = {} as Record<Kind, THREE.InstancedMesh>
    ;(Object.keys(KINDS) as Kind[]).forEach((k) => {
      const count = HERDS.reduce((n, h) => n + h.kind.filter((x) => x === k).length, 0)
      const geo = bakePose(sources[k].scene, sources[k].clips)
      const src = sources[k].scene.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh
      const mesh = new THREE.InstancedMesh(geo, src.material as THREE.Material, Math.max(1, count))
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      mesh.count = 0
      out[k] = mesh
    })
    return out
  }, [sources])
  useEffect(() => () => Object.values(far).forEach((m) => { m.geometry.dispose(); m.dispose() }), [far])

  const animals = useMemo(() => {
    const rand = mulberry32(77)
    const list: Animal[] = []
    for (const herd of HERDS) {
      const start = randomSpot(hm, herd, null, rand, 0)
      for (const kind of herd.kind) {
        const src = sources[kind]
        const model = cloneSkinned(src.scene)
        model.scale.setScalar(src.scale)
        model.position.y = src.lift
        model.updateMatrix()
        const root = new THREE.Group()
        root.add(model)
        const mixer = new THREE.AnimationMixer(model)
        const actions: Record<string, THREE.AnimationAction> = {}
        for (const clip of src.clips) actions[clip.name] = mixer.clipAction(clip)
        // Herd animals keep close together.
        const p = randomSpot(hm, herd, start, rand, 25)
        const a: Animal = { kind, herd, root, mixer, actions, claimed: false, state: 'graze', timer: rand() * 10, target: p, speed: 0, heading: rand() * Math.PI * 2 }
        root.position.set(p[0], sampleHeight(hm, p[0], p[1]), p[1])
        root.rotation.y = a.heading
        play(a, 'Eating', 0)
        mixer.setTime(rand() * 3)
        list.push(a)
      }
    }
    return list
  }, [hm, sources])

  useEffect(() => {
    herdAnimals.push(...animals)
    return () => {
      animals.forEach((a) => a.mixer.stopAllAction())
      herdAnimals.length = 0
    }
  }, [animals])
  useEffect(
    () =>
      registerGameState('animals', () =>
        animals.map((a) => ({ kind: a.kind, state: a.state, x: Math.round(a.root.position.x), z: Math.round(a.root.position.z) })),
      ),
    [animals],
  )

  const rand = useMemo(() => mulberry32(1234), [])

  const tmpM = useMemo(() => new THREE.Matrix4(), [])
  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    for (const m of Object.values(far)) m.count = 0
    for (const a of animals) {
      const pos = a.root.position
      if (a.claimed) {
        a.root.visible = false
        continue
      }
      const dCam = Math.hypot(camera.position.x - pos.x, camera.position.z - pos.z, camera.position.y - pos.y)
      a.root.visible = dCam < LOD_DIST

      a.timer -= dt
      if (a.callT) { a.callT = 0; play(a, 'Walk', 0.3) }
      if (herdWait.on && a.state === 'walk' && Math.hypot(herdWait.x - pos.x, herdWait.z - pos.z) < HERD_WAIT) {
        // Someone's walking up to it: stand still and look at them.
        a.state = 'idle'
        a.timer = 4 + rand() * 4
        play(a, 'Idle', 0.4)
      }
      if (a.state === 'walk') {
        const dx = a.target[0] - pos.x, dz = a.target[1] - pos.z
        const dist = Math.hypot(dx, dz)
        const speed = KINDS[a.kind].walk
        const want = Math.atan2(dx, dz)
        let turn = want - a.heading
        turn = Math.atan2(Math.sin(turn), Math.cos(turn))
        a.heading += turn * Math.min(1, dt * 2.5)
        const step = Math.min(dist, speed * dt * Math.max(0, Math.cos(turn)))
        const nx = pos.x + Math.sin(a.heading) * step, nz = pos.z + Math.cos(a.heading) * step
        if (inRange(hm, a.herd, [nx, nz])) {
          pos.x = nx
          pos.z = nz
        } else a.timer = 0
        if (dist < 0.8 || a.timer <= 0) {
          a.state = rand() < 0.75 ? 'graze' : 'idle'
          a.timer = a.state === 'graze' ? 8 + rand() * 18 : 3 + rand() * 6
          play(a, a.state === 'graze' ? 'Eating' : rand() < 0.5 ? 'Idle' : 'Idle_Headlow', 0.5)
        }
      } else if (a.timer <= 0) {
        // Done grazing or idling: amble somewhere nearby.
        a.target = randomSpot(hm, a.herd, [pos.x, pos.z], rand, 18)
        a.state = 'walk'
        a.timer = 25
        play(a, 'Walk', 0.5)
      }
      pos.y = sampleHeight(hm, pos.x, pos.z)
      a.root.rotation.y = a.heading
      if (dCam < LOD_DIST) a.mixer.update(dt)
      else if (dCam < DRAW_DIST) {
        const m = far[a.kind]
        a.root.updateMatrix()
        m.setMatrixAt(m.count++, tmpM.multiplyMatrices(a.root.matrix, a.root.children[0].matrix))
      }
    }
    for (const m of Object.values(far)) m.instanceMatrix.needsUpdate = true
  })

  return (
    <group>
      {animals.map((a, i) => (
        <primitive key={i} object={a.root} />
      ))}
      {Object.entries(far).map(([k, m]) => (
        <primitive key={k} object={m} />
      ))}
    </group>
  )
}

/** The model frozen part-way through its grazing clip, as plain (unskinned) geometry in model space. */
function bakePose(scene: THREE.Object3D, clips: THREE.AnimationClip[]) {
  const model = cloneSkinned(scene)
  const mixer = new THREE.AnimationMixer(model)
  const clip = clips.find((c) => c.name === 'Eating') ?? clips.find((c) => c.name === 'Idle') ?? clips[0]
  if (clip) mixer.clipAction(clip).play()
  mixer.setTime(clip ? clip.duration * 0.4 : 0)
  model.updateMatrixWorld(true)
  const parts: THREE.BufferGeometry[] = []
  model.traverse((o) => {
    const sm = o as THREE.SkinnedMesh
    if (!sm.isSkinnedMesh) return
    sm.skeleton.update()
    const src = sm.geometry
    const n = src.attributes.position.count
    const pos = new Float32Array(n * 3)
    const v = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(src.attributes.position as THREE.BufferAttribute, i)
      sm.applyBoneTransform(i, v)
      v.applyMatrix4(sm.matrixWorld)
      pos.set([v.x, v.y, v.z], i * 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    if (src.attributes.color) g.setAttribute('color', src.attributes.color)
    if (src.index) g.setIndex(src.index)
    g.computeVertexNormals()
    parts.push(g)
  })
  mixer.stopAllAction()
  return parts[0]
}

/**
 * Black Angus: the pack's brown cow (and its bull) recoloured to a solid black
 * coat with a slight sheen, black polled-looking horns and a dark muzzle. Eyes stay.
 */
export function angus(geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial) {
  if (geo.userData.angus) return
  geo.userData.angus = true
  const c = geo.getAttribute('color') as THREE.BufferAttribute
  // Angus are polled (hornless): pull each horn vertex (the pack's pale horn colour) almost
  // all the way back onto the nearest head vertex, leaving a small poll.
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const isHorn = (i: number) => Math.abs(c.getX(i) - 0.41) < 0.03 && Math.abs(c.getY(i) - 0.36) < 0.03 && Math.abs(c.getZ(i) - 0.18) < 0.03
  const horn: number[] = [], rest: number[] = []
  for (let i = 0; i < c.count; i++) (isHorn(i) ? horn : rest).push(i)
  const v = new THREE.Vector3(), w = new THREE.Vector3(), best = new THREE.Vector3()
  for (const i of horn) {
    v.fromBufferAttribute(pos, i)
    let bd = Infinity
    for (const j of rest) {
      const d = w.fromBufferAttribute(pos, j).distanceToSquared(v)
      if (d < bd) { bd = d; best.copy(w) }
    }
    v.lerp(best, 0.85)
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  pos.needsUpdate = true
  geo.computeBoundingSphere()
  for (let i = 0; i < c.count; i++) {
    const r = c.getX(i), g = c.getY(i), b = c.getZ(i)
    if (r > 0.9 && g > 0.9) continue // eye highlight
    // Muzzle (reddish) a touch lighter; coat, patches and horns all near-black.
    const muzzle = r > 0.38 && g < 0.25
    const v = muzzle ? 0.035 : r < 0.02 ? 0.006 : 0.016 + (r + g + b) * 0.004
    c.setXYZ(i, v * 1.05, v, v * 0.95)
  }
  c.needsUpdate = true
  mat.roughness = 0.55
}

function play(a: Animal, name: string, fade: number) {
  const next = a.actions[name] ?? a.actions.Idle
  if (!next || next === a.current) return
  next.reset().play()
  if (a.current) a.current.crossFadeTo(next, fade, false)
  a.current = next
}

useGLTF.preload(Object.keys(KINDS).map(url))
