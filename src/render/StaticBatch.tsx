import { useRef, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Merges the static meshes under it into a few big meshes, one per material kind, so a building
 * made of 60 boxes and cylinders costs a handful of draw calls instead of 60 (and the same again
 * in the shadow pass).
 *
 * Plain-colour materials that differ only in colour merge together: the colour moves into the
 * vertices and one shared material draws them all. Textured materials merge with other meshes
 * that use the very same material. Transparent, skinned, instanced and multi-material meshes are
 * left as they are.
 *
 * Every candidate is watched every frame (placement, material, geometry, and whether the game shows
 * or hides it or a parent). Only meshes unchanged for a second merge. If a merged one changes, the
 * merge is undone that frame and redone without it, and it can rejoin once it rests again. So it is
 * safe around game props and parked vehicles too; things that keep moving simply stay unmerged.
 * New or removed meshes (async model loads, seasons) are picked up every half second.
 * ?batch=0 turns merging off.
 */

const ENABLED = typeof location === 'undefined' || new URLSearchParams(location.search).get('batch') !== '0'

type Source = { mesh: THREE.Mesh; key: string }

const plainKinds = new Set(['MeshStandardMaterial', 'MeshLambertMaterial', 'MeshPhongMaterial', 'MeshBasicMaterial'])
const texSlots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap', 'lightMap', 'envMap', 'displacementMap'] as const

function isPlain(m: THREE.Material) {
  if (!plainKinds.has(m.type) || m.vertexColors) return false
  const r = m as unknown as Record<string, unknown>
  if (texSlots.some((k) => r[k])) return false
  // A material someone patched (wind, see-through) keeps its own identity.
  return m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile
}

function plainKey(m: THREE.Material) {
  const s = m as THREE.MeshStandardMaterial
  const e = s.emissive ? s.emissive.getHexString() + (s.emissiveIntensity ?? 1) : ''
  return [m.type, s.roughness, s.metalness, e, m.side, s.flatShading, s.fog, m.alphaTest, m.depthWrite, m.polygonOffset, m.polygonOffsetFactor, s.envMapIntensity].join('|')
}

/** Which merged mesh a source mesh goes into, or null to leave it alone. */
function keyOf(mesh: THREE.Mesh): string | null {
  if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return null
  if ((mesh as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) return null
  const m = mesh.material
  if (Array.isArray(m) || !m || m.transparent || !mesh.geometry?.attributes.position) return null
  if (mesh.geometry.morphAttributes.position || mesh.morphTargetInfluences) return null
  if (mesh.userData.noBatch) return null
  // Hiding a mesh hides its children too, so only leaf meshes merge.
  if (mesh.children.length) return null
  const shadow = `${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}${mesh.renderOrder}`
  return (isPlain(m) ? 'p:' + plainKey(m) : 'm:' + m.uuid) + '|' + shadow
}

function collect(root: THREE.Object3D, out: Source[]) {
  for (const c of root.children) {
    if (c.userData.batched) continue // our own merged meshes
    // Our own hidden originals still count as visible here.
    if (!((c as Hidden).__appVisible ?? c.visible)) continue
    const key = keyOf(c as THREE.Mesh)
    if (key) out.push({ mesh: c as THREE.Mesh, key })
    collect(c, out)
  }
}

const tmp = new THREE.Matrix4()

/** One source geometry in the group's frame, with colour baked in when the material is plain. */
/**
 * Plain float copy of an attribute. glTF models may store positions, normals, uvs and colours
 * as normalized integers (quantized); merging needs one layout, and transforming a quantized
 * position in place would clip it to the integer range.
 */
function toFloat(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, itemSize = a.itemSize) {
  const out = new Float32Array(a.count * itemSize)
  const get = [a.getX, a.getY, a.getZ, a.getW]
  for (let i = 0; i < a.count; i++) {
    for (let k = 0; k < itemSize; k++) out[i * itemSize + k] = k < a.itemSize ? get[k].call(a, i) : 1
  }
  return new THREE.BufferAttribute(out, itemSize)
}

function prepare(src: Source, rootInv: THREE.Matrix4, attrs: string[], withColor: boolean) {
  let g = src.mesh.geometry.index ? src.mesh.geometry.toNonIndexed() : src.mesh.geometry.clone()
  for (const name of Object.keys(g.attributes)) {
    if (!attrs.includes(name)) { g.deleteAttribute(name); continue }
    // Colours become rgb (a few models carry rgba); everything else keeps its size.
    g.setAttribute(name, toFloat(g.attributes[name], name === 'color' ? 3 : undefined))
  }
  tmp.multiplyMatrices(rootInv, src.mesh.matrixWorld)
  g.applyMatrix4(tmp)
  if (!g.attributes.normal) g.computeVertexNormals()
  // Mirrored transforms flip the triangle winding; put it back.
  if (tmp.determinant() < 0) {
    for (const name of Object.keys(g.attributes)) {
      const a = g.attributes[name]
      for (let i = 0; i < a.count; i += 3) {
        for (let k = 0; k < a.itemSize; k++) {
          const t = a.array[(i + 1) * a.itemSize + k]
          ;(a.array as Float32Array)[(i + 1) * a.itemSize + k] = a.array[(i + 2) * a.itemSize + k]
          ;(a.array as Float32Array)[(i + 2) * a.itemSize + k] = t
        }
      }
    }
  }
  for (const name of attrs) {
    if (g.attributes[name] || (name === 'color' && withColor)) continue
    // A member without a vertex colour draws as white; other missing attributes as zeros.
    const size = name === 'color' ? 3 : name === 'uv' || name === 'uv1' || name === 'uv2' ? 2 : 4
    const arr = new Float32Array(g.attributes.position.count * size)
    if (name === 'color') arr.fill(1)
    g.setAttribute(name, new THREE.BufferAttribute(arr, size))
  }
  if (withColor) {
    const c = (src.mesh.material as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1)
    // Vertex colours are in linear space like material.color.
    const arr = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  }
  g.morphAttributes = {}
  g.clearGroups()
  return g
}

function merge(root: THREE.Group, sources: Source[]) {
  root.updateWorldMatrix(true, true)
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const groups = new Map<string, Source[]>()
  for (const s of sources) {
    const list = groups.get(s.key)
    if (list) list.push(s)
    else groups.set(s.key, [s])
  }
  const made: THREE.Mesh[] = []
  for (const [key, list] of groups) {
    if (list.length < 2) continue
    const plain = key.startsWith('p:')
    // Attributes every member must have: the textured ones need what their material samples.
    const attrs = ['position', 'normal']
    if (!plain) {
      for (const name of ['uv', 'uv1', 'tangent']) if (list.every((s) => s.mesh.geometry.attributes[name])) attrs.push(name)
      // The material reads vertex colours: keep them (members without get white).
      if ((list[0].mesh.material as THREE.Material).vertexColors) attrs.push('color')
    } else attrs.push('color')
    const geos = list.map((s) => prepare(s, rootInv, attrs, plain))
    const g = mergeGeometries(geos, false)
    geos.forEach((x) => x.dispose())
    if (!g) continue
    g.computeBoundingSphere()
    g.computeBoundingBox()
    const first = list[0].mesh
    let material = first.material as THREE.Material
    if (plain) {
      material = material.clone()
      ;(material as THREE.MeshStandardMaterial).color?.set(1, 1, 1)
      material.vertexColors = true
    }
    const mesh = new THREE.Mesh(g, material)
    mesh.castShadow = first.castShadow
    mesh.receiveShadow = first.receiveShadow
    mesh.renderOrder = first.renderOrder
    mesh.userData.batched = true
    mesh.userData.ownMaterial = plain
    mesh.name = `batch:${list.length}`
    root.add(mesh)
    made.push(mesh)
    for (const s of list) hide(s.mesh)
  }
  return made
}

/**
 * Hides a merged original from the renderer while the game still sees its own `visible` value:
 * reads return false, writes are kept and mark the mesh as changed.
 */
type Hidden = THREE.Object3D & { __appVisible?: boolean; __touched?: boolean }
function hide(o: Hidden) {
  o.__appVisible = o.visible
  Object.defineProperty(o, 'visible', {
    configurable: true,
    get: () => false,
    set(v: boolean) {
      if (v !== o.__appVisible) o.__touched = true
      o.__appVisible = v
    },
  })
}
function show(o: Hidden) {
  const v = o.__appVisible ?? true
  delete (o as { visible?: boolean }).visible // drops the override; the prototype field is gone, so set it again
  o.visible = v
  delete o.__appVisible
  delete o.__touched
}

function unmerge(root: THREE.Group, made: THREE.Mesh[], sources: Source[]) {
  for (const m of made) {
    root.remove(m)
    m.geometry.dispose()
    if (m.userData.ownMaterial) (m.material as THREE.Material).dispose()
  }
  for (const s of sources) if (Object.prototype.hasOwnProperty.call(s.mesh, '__appVisible')) show(s.mesh)
}

/** What must not change about a merged original: placement, look, and visibility up the tree. */
function stamp(m: THREE.Mesh, root: THREE.Object3D) {
  const e = m.matrixWorld.elements
  let h = e[0] * 3 + e[1] * 5 + e[2] * 7 + e[5] * 11 + e[6] * 13 + e[10] * 17 + e[12] * 19 + e[13] * 23 + e[14] * 29
  h += (m.material as THREE.Material).id * 31 + m.geometry.id * 37
  for (let p = m.parent; p && p !== root; p = p.parent) if (!p.visible) h += 1e9
  return h
}

export const batchStats = { merges: 0, sources: 0, meshes: 0, undone: 0 }
if (typeof window !== 'undefined') (window as unknown as { batchStats: typeof batchStats }).batchStats = batchStats

/** Frames a mesh must stay unchanged before it merges. */
const REST_FRAMES = 60

export function StaticBatch({ children }: { children: ReactNode }) {
  const root = useRef<THREE.Group>(null)
  const st = useRef({
    frame: 0,
    candidates: [] as Source[],
    seen: new Map<THREE.Object3D, { stamp: number; since: number }>(),
    made: [] as THREE.Mesh[],
    merged: [] as Source[],
    sig: '',
    pending: '',
    wait: 0,
  })
  useFrame(() => {
    const g = root.current
    if (!g || !ENABLED) return
    const s = st.current
    const f = ++s.frame
    if (s.wait-- <= 0) {
      s.wait = 30
      s.candidates = []
      collect(g, s.candidates)
      const live = new Set(s.candidates.map((c) => c.mesh as THREE.Object3D))
      for (const k of s.seen.keys()) if (!live.has(k)) s.seen.delete(k)
      // A merged mesh that is gone, or whose parent the game hid, must show the change now.
      if (s.merged.some((x) => !live.has(x.mesh))) s.merged.forEach((x) => ((x.mesh as Hidden).__touched = true))
    }
    // Watch every candidate; undo the merge the moment a merged one changes.
    let undo = false
    for (const c of s.candidates) {
      const m = c.mesh as Hidden & THREE.Mesh
      const k = stamp(m, g)
      const e = s.seen.get(m)
      if (!e) s.seen.set(m, { stamp: k, since: f })
      else if (e.stamp !== k || m.__touched) {
        e.stamp = k
        e.since = f
        m.__touched = false
        if (m.__appVisible !== undefined) undo = true
      }
    }
    if (undo || s.merged.some((x) => (x.mesh as Hidden).__touched)) {
      batchStats.meshes -= s.made.length
      batchStats.undone++
      unmerge(g, s.made, s.merged)
      s.made = []
      s.merged = []
      s.sig = ''
      s.pending = ''
    }
    if (s.wait !== 30) return // merge decisions only right after a fresh collect
    const ready = s.candidates.filter((c) => f - (s.seen.get(c.mesh)?.since ?? f) >= REST_FRAMES)
    let h = ready.length
    for (const x of ready) h = (Math.imul(h, 31) + x.mesh.id * 7 + x.mesh.geometry.id * 13 + (x.mesh.material as THREE.Material).id) | 0
    const sig = `${ready.length}:${h}`
    if (sig === s.sig) return
    // Merge once the set has looked the same for two checks in a row (models done loading).
    if (sig !== s.pending) { s.pending = sig; return }
    if (s.made.length) { batchStats.meshes -= s.made.length; unmerge(g, s.made, s.merged) }
    s.made = merge(g, ready)
    s.merged = ready.filter((x) => Object.prototype.hasOwnProperty.call(x.mesh, '__appVisible'))
    for (const x of s.merged) s.seen.get(x.mesh)!.stamp = stamp(x.mesh, g) // hiding changes nothing the stamp sees, but be exact
    s.sig = sig
    batchStats.merges++
    batchStats.sources += s.merged.length
    batchStats.meshes += s.made.length
  })
  return <group ref={root}>{children}</group>
}
