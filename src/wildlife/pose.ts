/**
 * Frozen poses for far animals: one frame of a skinned model baked into plain
 * static geometry, so a whole herd far away is one InstancedMesh draw call and
 * costs no skinning.
 */
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Bakes `clip` at `time` seconds (or the bind pose) into one non-indexed geometry
 * in the model's own space, with flat normals, vertex colours (the material colour where the
 * model has none) and UVs when every part has them.
 */
export function bakePose(scene: THREE.Object3D, clip?: THREE.AnimationClip, time = 0.4): THREE.BufferGeometry {
  const model = cloneSkinned(scene)
  if (clip) {
    const mixer = new THREE.AnimationMixer(model)
    mixer.clipAction(clip).play()
    mixer.setTime(time)
  }
  model.updateMatrixWorld(true)
  const parts: THREE.BufferGeometry[] = []
  const v = new THREE.Vector3()
  model.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const src = mesh.geometry
    const pos = src.getAttribute('position')
    const out = new Float32Array(pos.count * 3)
    const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh) : null
    skinned?.skeleton.update()
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i)
      if (skinned) skinned.applyBoneTransform(i, v)
      v.applyMatrix4(mesh.matrixWorld)
      v.toArray(out, i * 3)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(out, 3))
    const col = src.getAttribute('color')
    if (col) {
      const c = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) { c[i * 3] = col.getX(i); c[i * 3 + 1] = col.getY(i); c[i * 3 + 2] = col.getZ(i) }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    } else {
      // No vertex colours: use the material colour so all parts merge alike.
      const mc = ((Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1)
      const c = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) mc.toArray(c, i * 3)
      g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    }
    const uv = src.getAttribute('uv')
    if (uv) g.setAttribute('uv', uv.clone())
    if (src.index) g.setIndex(src.index.clone())
    parts.push(g.index ? g.toNonIndexed() : g)
  })
  // Textured models keep their UVs only when every part has them (merging needs matching attributes).
  if (!parts.every((p) => p.getAttribute('uv'))) for (const p of parts) p.deleteAttribute('uv')
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts)!
  merged.computeVertexNormals()
  merged.computeBoundingSphere()
  return merged
}
