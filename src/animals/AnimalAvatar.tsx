/**
 * What you look like as an animal. The player (src/player/Player.tsx) drives it
 * once a frame through `animalView.update`, after the motor has moved, so the
 * model never lags the camera.
 *
 * Fox and bear are skinned models (Quaternius pack, CC0). The bear keeps the Wolf's
 * rig and clips under a black bear body modelled in Blender (scripts/blender/props/bear.py,
 * run on the Bear.glb that scripts/build-animals.ts makes). The horse and bull are copies of the herd models.
 * The eagle and the snake's head and skin are modelled in Blender (scripts/blender/props).
 */
import { useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { AnimalId } from './animals'
import { createEagle, EAGLE_URL } from './eagleModel'
import { createSnake, SNAKE_URL } from './snakeModel'
import { animalFootsteps } from './sounds'
import { angus, animalModelUrl as url } from '../scene/Animals'

/** Skinned models: length nose to tail (m), and the speeds their walk and gallop clips were made for. */
const SKINNED = {
  Fox: { length: 0.95, walk: 1.1, run: 5.5 },
  Bear: { length: 1.9, walk: 1.2, run: 6 },
  Horse: { length: 2.4, walk: 1.5, run: 9 },
  Horse_White: { length: 2.4, walk: 1.5, run: 9 },
  Bull: { length: 2.6, walk: 1.0, run: 7 },
} as const
type SkinnedName = keyof typeof SKINNED
const NAMES = Object.keys(SKINNED) as SkinnedName[]
for (const n of NAMES) useGLTF.preload(url(n))
useGLTF.preload(EAGLE_URL)
useGLTF.preload(SNAKE_URL)

export interface AvatarFrame {
  id: AnimalId
  /** Which herd model the ride shows (Horse, Horse_White, Bull). */
  rideKind: string
  pos: THREE.Vector3
  facing: number
  /** Horizontal speed, m/s. */
  speed: number
  grounded: boolean
  swimming: boolean
  /** The low verb is on (fox stalk, bear standing, snake coiled). */
  low: boolean
  sensing: boolean
  /** Seconds since the jump verb. */
  sinceJump: number
  /** Eagle: wings. */
  wings: 'ground' | 'glide' | 'flap' | 'dive'
  bank: number
  /** Extra body pitch (bull buck, horse jump), radians, nose up positive. */
  pitch: number
}

interface Skinned {
  root: THREE.Group
  pivot: THREE.Group
  mixer: THREE.AnimationMixer
  actions: Map<string, THREE.AnimationAction>
  current: string
}

/** Set while <AnimalAvatar/> is mounted. */
export const animalView: { update: ((dt: number, f: AvatarFrame | null) => void) | null; clip: string } = { update: null, clip: '' }

function skinnedFor(f: AvatarFrame): SkinnedName {
  if (f.id === 'fox') return 'Fox'
  if (f.id === 'bear') return 'Bear'
  return f.rideKind in SKINNED ? (f.rideKind as SkinnedName) : 'Horse'
}

export function AnimalAvatar() {
  const gltfs = useGLTF(NAMES.map(url))
  const eagleGltf = useGLTF(EAGLE_URL)
  const snakeGltf = useGLTF(SNAKE_URL)
  const skinned = useMemo(() => {
    const out = {} as Record<SkinnedName, Skinned>
    NAMES.forEach((n, i) => {
      const g = gltfs[i]
      const model = cloneSkinned(g.scene)
      model.traverse((o) => {
        const m = o as THREE.SkinnedMesh
        if (!m.isSkinnedMesh) return
        m.castShadow = true
        m.frustumCulled = false
        const mat = (m.material as THREE.MeshStandardMaterial).clone()
        mat.vertexColors = true
        mat.roughness = 0.85
        // The farm's bulls are black Angus, like the herd copy you climbed off.
        if (n === 'Bull') angus(m.geometry, mat)
        m.material = mat
      })
      model.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(model, true)
      const size = box.getSize(new THREE.Vector3())
      const scale = SKINNED[n].length / Math.max(size.x, size.z)
      model.scale.setScalar(scale)
      model.position.y = -box.min.y * scale
      // Pivot at the hips so the body can rear (bear standing, bull bucking).
      const pivot = new THREE.Group()
      pivot.add(model)
      const root = new THREE.Group()
      root.add(pivot)
      root.visible = false
      const mixer = new THREE.AnimationMixer(model)
      const actions = new Map<string, THREE.AnimationAction>()
      for (const clip of g.animations) actions.set(clip.name, mixer.clipAction(clip))
      for (const once of ['Gallop_Jump', 'Jump_ToIdle', 'Attack']) {
        const a = actions.get(once)
        if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true }
      }
      out[n] = { root, pivot, mixer, actions, current: '' }
    })
    return out
  }, [gltfs])
  const eagle = useMemo(() => {
    const e = createEagle(eagleGltf.scene)
    e.root.visible = false
    // A bald eagle's wings span about two metres.
    e.root.scale.setScalar(1.7)
    return e
  }, [eagleGltf])
  const snake = useMemo(() => {
    const s = createSnake(snakeGltf.scene)
    s.mesh.visible = false
    return s
  }, [snakeGltf])

  useEffect(() => {
    let shown: THREE.Object3D | null = null
    const show = (o: THREE.Object3D | null) => {
      if (shown === o) return
      if (shown) shown.visible = false
      if (o) o.visible = true
      shown = o
    }
    const play = (s: Skinned, name: string, rate: number, fade = 0.2) => {
      const next = s.actions.get(name) ?? s.actions.get('Idle')
      if (!next) return
      next.timeScale = rate
      animalView.clip = next.getClip().name
      if (s.current === next.getClip().name) return
      next.reset().setEffectiveWeight(1).fadeIn(fade).play()
      s.actions.get(s.current)?.fadeOut(fade)
      s.current = next.getClip().name
    }
    animalView.update = (dt, f) => {
      if (!f) { show(null); return }
      animalFootsteps(dt, f)
      if (f.id === 'eagle') {
        show(eagle.root)
        eagle.root.position.copy(f.pos)
        eagle.root.rotation.y = f.facing
        eagle.update(dt, { mode: f.wings, bank: f.bank, pitch: f.pitch, speed: f.speed })
        animalView.clip = f.wings
        return
      }
      if (f.id === 'snake') {
        show(snake.mesh)
        snake.update(f.pos, f.facing, f.speed, f.low && f.speed < 0.2)
        animalView.clip = f.low ? 'coil' : f.speed > 0.2 ? 'slither' : 'rest'
        return
      }
      const name = skinnedFor(f)
      const s = skinned[name]
      const spec = SKINNED[name]
      show(s.root)
      s.root.position.copy(f.pos)
      s.root.rotation.y = f.facing
      // Body pitch about the back hips: rear up (bear standing), buck, leap.
      const rear = f.id === 'bear' && f.low ? -1.15 : 0
      const want = rear - f.pitch
      s.pivot.position.z = -spec.length * 0.32
      s.pivot.children[0].position.z = spec.length * 0.32
      s.pivot.rotation.x = THREE.MathUtils.lerp(s.pivot.rotation.x, want, 1 - Math.exp(-10 * dt))
      if (!f.grounded && !f.swimming && f.sinceJump < 1.2 && s.actions.has('Gallop_Jump')) play(s, 'Gallop_Jump', 1.2, 0.08)
      else if (!f.grounded && !f.swimming) play(s, 'Gallop', 0.6)
      else if (f.speed < 0.25) {
        const headDown = s.actions.has('Idle_2_HeadLow') ? 'Idle_2_HeadLow' : 'Idle_Headlow'
        play(s, f.sensing || (f.id === 'fox' && f.low) ? headDown : 'Idle', 1, 0.3)
      }
      else if (f.speed < spec.walk * 2.2) play(s, 'Walk', THREE.MathUtils.clamp(f.speed / spec.walk, 0.5, 2))
      else play(s, 'Gallop', THREE.MathUtils.clamp(f.speed / spec.run, 0.6, 1.8))
      s.mixer.update(dt)
    }
    return () => { animalView.update = null }
  }, [skinned, eagle, snake])

  return (
    <group>
      {NAMES.map((n) => <primitive key={n} object={skinned[n].root} />)}
      <primitive object={eagle.root} />
      <primitive object={snake.mesh} />
    </group>
  )
}
