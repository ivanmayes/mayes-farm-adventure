import * as THREE from 'three'

/** Built by scripts/build-env-models.ts from the Quaternius Stylized Nature MegaKit (CC0). */
export const NATURE_URL = `${import.meta.env.BASE_URL}models/env/nature.glb`

export interface ModelPart {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  leaf: boolean
}

export interface ModelLods {
  name: string
  near: ModelPart[]
  mid: ModelPart[]
  /** Model-space bounds of the near level. */
  box: THREE.Box3
}

/** Copy every attribute out to plain Float32 (the GLB is quantized), so it can be transformed and merged. */
function toFloat(geo: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry()
  for (const [name, attr] of Object.entries(geo.attributes)) {
    const a = attr as THREE.BufferAttribute | THREE.InterleavedBufferAttribute
    const arr = new Float32Array(a.count * a.itemSize)
    for (let i = 0; i < a.count; i++) {
      for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k)
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize))
  }
  if (geo.index) out.setIndex(new THREE.BufferAttribute(Uint32Array.from(geo.index.array as ArrayLike<number>), 1))
  return out
}

const materialCache = new Map<THREE.Material, THREE.Material>()

/** Game-ready copy of a model material: alpha-tested leaves, no transparency sorting. */
function prepMaterial(src: THREE.Material, leaf: boolean) {
  let m = materialCache.get(src)
  if (m) return m
  const s = src as THREE.MeshStandardMaterial
  const c = s.clone()
  c.side = THREE.DoubleSide
  c.metalness = 0
  c.roughness = 0.9
  if (leaf) {
    c.transparent = false
    c.alphaTest = 0.45
  }
  // Quaternius' dead-tree bark is near black; lift it to weathered grey-brown.
  if (/DeadTree/i.test(s.name)) c.color.setRGB(2.2, 1.9, 1.7)
  // Oak and hickory bark is greyer than the kit's red-brown.
  if (/Bark_NormalTree/i.test(s.name)) c.color.setRGB(0.78, 0.72, 0.7)
  m = c
  materialCache.set(src, m)
  return m
}

function partsOf(obj: THREE.Object3D): ModelPart[] {
  const parts: ModelPart[] = []
  obj.updateMatrixWorld(true)
  // Relative to the parent: the GLB is quantized, and each node's own transform undoes that.
  const inv = obj.parent ? new THREE.Matrix4().copy(obj.parent.matrixWorld).invert() : new THREE.Matrix4()
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const geo = toFloat(mesh.geometry)
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld))
    geo.computeBoundingSphere()
    geo.computeBoundingBox()
    const src = mesh.material as THREE.Material
    const leaf = /leaves|leaf|grass|flower/i.test(src.name)
    parts.push({ geometry: geo, material: prepMaterial(src, leaf), leaf })
  })
  return parts
}

const modelCache = new WeakMap<THREE.Object3D, Map<string, ModelLods>>()

/** Splits nature.glb into named models with near + mid detail levels (cached per loaded scene). */
export function extractModels(scene: THREE.Object3D): Map<string, ModelLods> {
  const cached = modelCache.get(scene)
  if (cached) return cached
  const out = new Map<string, ModelLods>()
  modelCache.set(scene, out)
  for (const child of scene.children) {
    if (child.name.endsWith('_LOD1')) continue
    const lod1 = scene.getObjectByName(`${child.name}_LOD1`)
    const near = partsOf(child)
    const box = new THREE.Box3()
    for (const p of near) box.union(p.geometry.boundingBox!)
    out.set(child.name, { name: child.name, near, mid: lod1 ? partsOf(lod1) : near, box })
  }
  return out
}
