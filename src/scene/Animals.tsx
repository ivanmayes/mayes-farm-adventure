import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../terrain/heightmap'
import { layout, type Vec2 } from '../world/layout'
import { fieldDistance, mulberry32 } from '../world/geometry'
import { registerGameState } from '../debug/testHooks'

/**
 * Livestock and wildlife (Quaternius Ultimate Animated Animal Pack, CC0):
 * a cattle herd and a bull in the pastures, horses and a donkey near the
 * farmstead, deer browsing at the woods' edge. Each animal grazes, idles and
 * ambles to a new spot inside its home range. Deer bolt when you get close.
 *
 * Animals far away stop animating, and very far ones aren't drawn.
 */

export const animalModelUrl = (name: string) => `${import.meta.env.BASE_URL}models/animals/${name}.glb`
const url = animalModelUrl
const KINDS = {
  Cow: { length: 2.3, walk: 1.1 },
  Bull: { length: 2.6, walk: 1.0 },
  Horse: { length: 2.4, walk: 1.5 },
  Horse_White: { length: 2.4, walk: 1.5 },
  Donkey: { length: 1.9, walk: 1.2 },
  Deer: { length: 1.6, walk: 1.3 },
} as const
type Kind = keyof typeof KINDS

const ANIMATE_DIST = 220
const DRAW_DIST = 650
const DEER_SPOOK = 35
const GALLOP_SPEED = 9

interface Herd {
  kind: Kind[]
  /** Home range: a field id, or a centre and radius. */
  field?: string
  center?: Vec2
  radius?: number
}

const HERDS: Herd[] = [
  { field: 'middle-pasture', kind: ['Cow', 'Cow', 'Cow', 'Cow', 'Cow', 'Cow', 'Cow', 'Bull', 'Cow', 'Cow'] },
  { field: 'southwest-pasture', kind: ['Cow', 'Cow', 'Cow', 'Cow', 'Cow', 'Cow', 'Cow', 'Cow'] },
  { field: 'north-hay', kind: ['Horse', 'Horse_White', 'Horse', 'Donkey'] },
  { center: [235, 360], radius: 45, kind: ['Deer', 'Deer', 'Deer'] },
  { center: [-330, 120], radius: 45, kind: ['Deer', 'Deer'] },
]

type State = 'graze' | 'idle' | 'walk' | 'flee'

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

interface Animal extends Rideable {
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

/** Is a point a reasonable place for this herd to stand? */
function inRange(hm: Heightmap, herd: Herd, p: Vec2) {
  const { sizeX, sizeZ } = hm.meta
  if (Math.abs(p[0]) > sizeX / 2 - 20 || Math.abs(p[1]) > sizeZ / 2 - 20) return false
  if (slopeDegrees(hm, p[0], p[1]) > 22) return false
  if (layout.ponds.some((pd) => Math.hypot((p[0] - pd.center[0]) / pd.radius[0], (p[1] - pd.center[1]) / pd.radius[1]) < 1.4)) return false
  if (layout.buildings.some((b) => Math.hypot(p[0] - b.position[0], p[1] - b.position[1]) < 18)) return false
  if (herd.field) {
    const f = layout.fields.find((x) => x.id === herd.field)!
    return fieldDistance(p, f) < -6
  }
  return Math.hypot(p[0] - herd.center![0], p[1] - herd.center![1]) < herd.radius!
}

function randomSpot(hm: Heightmap, herd: Herd, near: Vec2 | null, rand: () => number, reach: number): Vec2 {
  const f = herd.field ? layout.fields.find((x) => x.id === herd.field)! : null
  // Strayed outside (a deer after bolting): head back into the home range.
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
      })
      g.scene.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(g.scene, true)
      const size = box.getSize(new THREE.Vector3())
      const scale = KINDS[k].length / Math.max(size.x, size.z)
      out[k] = { scene: g.scene, clips: g.animations, scale, lift: -box.min.y * scale }
    })
    return out
  }, [gltfs])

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
        const root = new THREE.Group()
        root.add(model)
        const mixer = new THREE.AnimationMixer(model)
        const actions: Record<string, THREE.AnimationAction> = {}
        for (const clip of src.clips) actions[clip.name] = mixer.clipAction(clip)
        // Herd animals keep close together; deer spread a little more.
        const p = randomSpot(hm, herd, start, rand, kind === 'Deer' ? 20 : 25)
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

  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    for (const a of animals) {
      const pos = a.root.position
      if (a.claimed) {
        a.root.visible = false
        continue
      }
      const dCam = Math.hypot(camera.position.x - pos.x, camera.position.z - pos.z)
      a.root.visible = dCam < DRAW_DIST

      // Deer: bolt away from the player.
      if (a.kind === 'Deer' && a.state !== 'flee' && dCam < DEER_SPOOK) {
        const away = Math.atan2(pos.x - camera.position.x, pos.z - camera.position.z)
        const t: Vec2 = [pos.x + Math.sin(away) * 60, pos.z + Math.cos(away) * 60]
        a.target = t
        a.state = 'flee'
        a.timer = 8
        play(a, 'Gallop', 0.2)
      }

      a.timer -= dt
      if (a.state === 'walk' || a.state === 'flee') {
        const dx = a.target[0] - pos.x, dz = a.target[1] - pos.z
        const dist = Math.hypot(dx, dz)
        const speed = a.state === 'flee' ? GALLOP_SPEED : KINDS[a.kind].walk
        const want = Math.atan2(dx, dz)
        let turn = want - a.heading
        turn = Math.atan2(Math.sin(turn), Math.cos(turn))
        a.heading += turn * Math.min(1, dt * 2.5)
        const step = Math.min(dist, speed * dt * Math.max(0, Math.cos(turn)))
        const nx = pos.x + Math.sin(a.heading) * step, nz = pos.z + Math.cos(a.heading) * step
        if (a.state === 'flee' || inRange(hm, a.herd, [nx, nz])) {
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
      if (dCam < ANIMATE_DIST) a.mixer.update(dt)
    }
  })

  return (
    <group>
      {animals.map((a, i) => (
        <primitive key={i} object={a.root} />
      ))}
    </group>
  )
}

function play(a: Animal, name: string, fade: number) {
  const next = a.actions[name] ?? a.actions.Idle
  if (!next || next === a.current) return
  next.reset().play()
  if (a.current) a.current.crossFadeTo(next, fade, false)
  a.current = next
}

useGLTF.preload(Object.keys(KINDS).map(url))
