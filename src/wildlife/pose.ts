/**
 * Frozen poses for far animals: one frame of a skinned model baked into plain
 * static geometry, so a whole herd far away is one InstancedMesh draw call and
 * costs no skinning.
 */
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** A baked pose: one geometry with a group per texture, and that texture (or null) per group. */
export interface BakedPose {
  geometry: THREE.BufferGeometry
  maps: (THREE.Texture | null)[]
}

/**
 * Bakes `clip` at `time` seconds (or the bind pose) into one non-indexed geometry
 * in the model's own space, with flat normals and vertex colours (the material colour where the
 * model has none). Parts are grouped by their texture, so a model with several textures (elk body,
 * antlers, eyes) keeps each one: the InstancedMesh gets one material per group.
 */
export function bakePose(scene: THREE.Object3D, clip?: THREE.AnimationClip, time = 0.4): BakedPose {
  const model = cloneSkinned(scene)
  if (clip) {
    const mixer = new THREE.AnimationMixer(model)
    mixer.clipAction(clip).play()
    mixer.setTime(time)
  }
  model.updateMatrixWorld(true)
  const byMap = new Map<THREE.Texture | null, THREE.BufferGeometry[]>()
  const v = new THREE.Vector3()
  model.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const src = mesh.geometry
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial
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
    const mc = mat.color ?? new THREE.Color(1, 1, 1)
    const c = new Float32Array(pos.count * 3)
    // Vertex colours times the material colour (what the skinned model shows); the material colour alone without them.
    for (let i = 0; i < pos.count; i++) {
      if (col) { c[i * 3] = col.getX(i) * mc.r; c[i * 3 + 1] = col.getY(i) * mc.g; c[i * 3 + 2] = col.getZ(i) * mc.b }
      else mc.toArray(c, i * 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    const uv = src.getAttribute('uv')
    const map = uv ? mat.map ?? null : null
    // Every part carries UVs so all groups merge with the same attributes; untextured parts get zeros.
    g.setAttribute('uv', uv ? uv.clone() : new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2))
    if (src.index) g.setIndex(src.index.clone())
    const list = byMap.get(map) ?? []
    list.push(g.index ? g.toNonIndexed() : g)
    byMap.set(map, list)
  })
  const maps = [...byMap.keys()]
  const groups = maps.map((m) => { const l = byMap.get(m)!; return l.length === 1 ? l[0] : mergeGeometries(l)! })
  const geometry = groups.length === 1 ? groups[0] : mergeGeometries(groups, true)!
  if (groups.length === 1) geometry.addGroup(0, geometry.getAttribute('position').count, 0)
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return { geometry, maps }
}
