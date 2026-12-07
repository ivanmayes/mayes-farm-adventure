import * as THREE from 'three'

/**
 * The first mesh under a named part of a loaded model, with its geometry in the part's own
 * space. Models optimised with meshopt store quantised Int16 positions and move the real
 * offset and scale onto the mesh's node, so code that draws the geometry alone (instancing,
 * shared target geometry) must bake that node transform back in, in float attributes.
 */
export function modelPart(scene: THREE.Object3D, name: string): { geometry: THREE.BufferGeometry; material: THREE.Material } | null {
  const root = scene.getObjectByName(name)
  let mesh: THREE.Mesh | undefined
  root?.traverse((o) => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh })
  if (!root || !mesh) return null
  scene.updateMatrixWorld(true)
  const src = mesh.geometry
  const geometry = new THREE.BufferGeometry()
  for (const [key, attr] of Object.entries(src.attributes)) {
    const a = attr as THREE.BufferAttribute
    const out = new Float32Array(a.count * a.itemSize)
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c)
    geometry.setAttribute(key, new THREE.BufferAttribute(out, a.itemSize))
  }
  if (src.index) geometry.setIndex(src.index.clone())
  geometry.applyMatrix4(root.matrixWorld.clone().invert().multiply(mesh.matrixWorld))
  geometry.computeBoundingSphere()
  return { geometry, material: mesh.material as THREE.Material }
}
