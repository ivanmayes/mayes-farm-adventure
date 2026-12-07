/**
 * Catches. The real models are built in Blender (scripts/blender/props/fish.py ->
 * public/models/props/fish.glb, one root per species id, 1 unit long, nose +z) and
 * cloned from here once loaded. Until then (or if the file is missing) the old
 * procedural fish below stands in: sunfish
 * are deep and round, bass long with a big mouth, catfish flat-headed with
 * whiskers, plus a snapping turtle and an old boot. Nose along +z, length in
 * metres from the inches caught.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { Species } from './species'

export const FISH_URL = '/models/props/fish.glb'
let models: Map<string, THREE.Object3D> | null = null
let loading: Promise<void> | null = null

/** Starts loading the Blender catches (once); makeFish uses them as soon as they are in. */
export function loadFishModels(): Promise<void> {
  if (!loading) {
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    loading = loader.loadAsync(FISH_URL).then((gltf) => {
      const m = new Map<string, THREE.Object3D>()
      for (const root of gltf.scene.children) {
        root.traverse((o) => {
          o.userData.shared = true
          if ((o as THREE.Mesh).isMesh) o.castShadow = true
        })
        m.set(root.name, root)
      }
      models = m
    }).catch((e) => { console.warn('fish models not loaded, using procedural fish', e) })
  }
  return loading
}

/** True once the Blender models are loaded (tests use it). */
export const fishModelsReady = () => !!models

const mat = (color: string, roughness = 0.55) => new THREE.MeshStandardMaterial({ color, roughness })
const black = mat('#111', 0.3)
const belly = mat('#e8dcae', 0.6)
const IN = 0.0254

/** Frees a fish's geometries and its own materials (the shared ones stay). */
export function disposeFish(fish: THREE.Object3D) {
  fish.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || m.userData.shared) return
    m.geometry.dispose()
    const mat = m.material as THREE.Material
    if (mat !== black && mat !== belly) mat.dispose()
  })
}

/** Body depth over length for each fish shape. */
const DEPTH: Record<string, number> = { bluegill: 0.55, redear: 0.5, bass: 0.3, catfish: 0.2, whiskers: 0.22 }

export function makeFish(s: Species, lengthIn: number): THREE.Group {
  const g = new THREE.Group()
  const L = lengthIn * IN
  const model = models?.get(s.id)
  if (model) {
    const m = model.clone()
    m.position.set(0, 0, 0)
    m.scale.setScalar(L)
    g.add(m)
    return g
  }
  const body = mat(s.colour)
  if (s.id === 'boot') {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.1), body)
    leg.position.set(0, 0.11, -0.06)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, L), body)
    foot.position.set(0, 0.035, 0.02)
    g.add(leg, foot)
    return g
  }
  if (s.id === 'turtle') {
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), body)
    shell.scale.set(L * 0.8, L * 0.35, L)
    const under = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16), belly)
    under.rotation.x = Math.PI / 2
    under.scale.set(L * 0.75, L * 0.95, 1)
    const head = new THREE.Mesh(new THREE.SphereGeometry(L * 0.13, 10, 8), mat('#5b5838'))
    head.position.set(0, L * 0.04, L * 0.58)
    g.add(shell, under, head)
    for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const leg = new THREE.Mesh(new THREE.SphereGeometry(L * 0.08, 8, 6), mat('#5b5838'))
      leg.position.set(x * L * 0.38, 0, z * L * 0.3)
      g.add(leg)
    }
    return g
  }
  const d = DEPTH[s.id] ?? 0.3
  const fish = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 12), body)
  fish.scale.set(L * (d < 0.3 ? 0.18 : 0.14), L * d, L * 0.82)
  const under = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), belly)
  under.scale.set(L * 0.12, L * d * 0.6, L * 0.6)
  under.position.y = -L * d * 0.18
  const tail = new THREE.Mesh(new THREE.ConeGeometry(L * d * 0.45, L * 0.22, 4), body)
  tail.rotation.x = -Math.PI / 2
  tail.scale.x = 0.25
  tail.position.z = -L * 0.48
  const fin = new THREE.Mesh(new THREE.ConeGeometry(L * 0.12, L * d * 0.45, 3), body)
  fin.scale.z = 2.2
  fin.position.set(0, L * d * 0.5, -L * 0.04)
  g.add(fish, under, tail, fin)
  for (const x of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.006, L * 0.035), 8, 6), black)
    eye.position.set(x * L * 0.07, L * d * 0.12, L * 0.3)
    g.add(eye)
  }
  if (s.id === 'bluegill' || s.id === 'redear') {
    // The dark "ear" flap behind the eye (red-edged on a redear).
    for (const x of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CircleGeometry(L * 0.05, 10), mat(s.id === 'redear' ? '#b8402c' : '#1d2a3a'))
      ear.position.set(x * L * 0.072, L * d * 0.05, L * 0.2)
      ear.rotation.y = x * Math.PI / 2
      g.add(ear)
    }
  }
  if (s.id === 'catfish' || s.id === 'whiskers') {
    for (const x of [-1, 1]) for (const k of [0, 1]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.002, L * (k ? 0.2 : 0.3), 4), black)
      w.rotation.set(Math.PI / 2 - 0.3 - k * 0.5, 0, x * 0.6)
      w.position.set(x * L * 0.06, -L * 0.02, L * 0.45)
      g.add(w)
    }
  }
  g.traverse((o) => { o.castShadow = true })
  return g
}
