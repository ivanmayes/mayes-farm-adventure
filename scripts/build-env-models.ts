/**
 * Builds public/models/env/nature.glb from the Quaternius Stylized Nature
 * MegaKit (CC0, https://quaternius.com). Every model gets two levels:
 *
 *   <Name>       near: bark simplified, every leaf card kept
 *   <Name>_LOD1  mid:  bark collapsed to a few hundred triangles, one leaf card
 *                in four kept and enlarged so the crown stays just as full
 *
 * Both levels live in one file so they share the (shrunk, WebP) textures.
 *
 *   npm run models:env -- --src /path/to/Stylized\ Nature\ MegaKit/glTF
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Document, NodeIO, Primitive } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'

const MODELS = [
  'CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5',
  'Pine_1', 'Pine_2', 'Pine_3',
  'DeadTree_1', 'DeadTree_2', 'DeadTree_3',
  'Bush_Common', 'Bush_Common_Flowers', 'Fern_1',
  'Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3',
  'Grass_Common_Tall', 'Grass_Wispy_Tall',
  // Forest floor, meadows, creek gravel.
  'Mushroom_Common', 'Mushroom_Laetiporus', 'Clover_1', 'Plant_1', 'Plant_7',
  'Flower_3_Group', 'Flower_4_Group',
  'Pebble_Round_1', 'Pebble_Round_2', 'Pebble_Round_3', 'Pebble_Square_1', 'Pebble_Square_2',
]

const args = process.argv.slice(2)
const arg = (name: string, def?: string) => {
  const i = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return def
  return args[i].includes('=') ? args[i].split('=')[1] : args[i + 1]
}
const src = arg('src')
if (!src) throw new Error('--src <folder with the MegaKit .gltf files> is required')
const out = resolve(arg('out', 'public/models/env/nature.glb')!)

const cli = resolve('node_modules/.bin/gltf-transform')
const tmp = mkdtempSync(join(tmpdir(), 'env-'))
const step = (name: string, ...a: string[]) => {
  console.log(`gltf-transform ${name}`)
  execFileSync(cli, [name, ...a], { stdio: ['ignore', 'ignore', 'inherit'] })
}
step('merge', ...MODELS.map((m) => join(src, `${m}.gltf`)), join(tmp, 'a.glb'), '--merge-scenes')
step('dedup', join(tmp, 'a.glb'), join(tmp, 'b.glb'))
step('resize', join(tmp, 'b.glb'), join(tmp, 'c.glb'), '--width', '512', '--height', '512')
step('webp', join(tmp, 'c.glb'), join(tmp, 'd.glb'))

await MeshoptSimplifier.ready
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(join(tmp, 'd.glb'))
await doc.transform(weld())

const isLeaf = (p: Primitive) => /leaves|leaf|grass|flower/i.test(p.getMaterial()?.getName() ?? '')

/** Clone a primitive with its own copies of every accessor. */
function clonePrim(d: Document, p: Primitive) {
  const q = d.createPrimitive().setMode(p.getMode()).setMaterial(p.getMaterial())
  for (const sem of p.listSemantics()) q.setAttribute(sem, p.getAttribute(sem)!.clone())
  q.setIndices(p.getIndices()!.clone())
  return q
}

/** Keep `keep` of every leaf card (connected triangle group), scaled up around its centre. */
function thinCards(p: Primitive, keep: number, grow: number) {
  const pos = p.getAttribute('POSITION')!
  const idx = p.getIndices()!
  const n = pos.getCount()
  const parent = Int32Array.from({ length: n }, (_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const tri = idx.getArray()!
  for (let t = 0; t < tri.length; t += 3) {
    const a = find(tri[t]), b = find(tri[t + 1]), c = find(tri[t + 2])
    parent[b] = a
    parent[c] = a
  }
  const roots = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const r = find(i)
    if (!roots.has(r)) roots.set(r, roots.size)
  }
  // Stable pseudo-random choice per card.
  const kept = new Set<number>()
  for (const [r, k] of roots) if (((k * 2654435761) >>> 0) / 2 ** 32 < keep) kept.add(r)
  // Card centres.
  const sum = new Map<number, [number, number, number, number]>()
  const v = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const r = find(i)
    if (!kept.has(r)) continue
    pos.getElement(i, v)
    const s = sum.get(r) ?? [0, 0, 0, 0]
    s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; s[3]++
    sum.set(r, s)
  }
  for (let i = 0; i < n; i++) {
    const s = sum.get(find(i))
    if (!s) continue
    pos.getElement(i, v)
    const cx = s[0] / s[3], cy = s[1] / s[3], cz = s[2] / s[3]
    pos.setElement(i, [cx + (v[0] - cx) * grow, cy + (v[1] - cy) * grow, cz + (v[2] - cz) * grow])
  }
  const next: number[] = []
  for (let t = 0; t < tri.length; t += 3) if (kept.has(find(tri[t]))) next.push(tri[t], tri[t + 1], tri[t + 2])
  idx.setArray(new Uint32Array(next))
}

/** Sloppy (topology-ignoring) simplification to about `target` triangles. */
function sloppy(p: Primitive, target: number) {
  const pos = p.getAttribute('POSITION')!.getArray() as Float32Array
  const idx = Uint32Array.from(p.getIndices()!.getArray()!)
  if (idx.length / 3 <= target) return
  const [res] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, Math.floor(target) * 3, 0.2)
  p.getIndices()!.setArray(res)
}

const scene = doc.getRoot().listScenes()[0]
const root = doc.getRoot()
for (const node of root.listNodes()) {
  const mesh = node.getMesh()
  if (!mesh || node.getName().endsWith('_LOD1')) continue
  const name = node.getName()
  const lod1 = doc.createMesh(`${name}_LOD1`)
  for (const p of mesh.listPrimitives()) {
    const q = clonePrim(doc, p)
    const tris = p.getIndices()!.getCount() / 3
    if (isLeaf(p)) {
      if (/grass/i.test(name)) sloppy(q, Math.max(24, tris * 0.25))
      else if (/Pine/.test(name)) thinCards(q, 0.5, 1.3)
      else thinCards(q, 0.35, 1.6)
    } else {
      // Keep the trunk and main limbs; small disconnected twigs are pruned.
      // Bare trees keep their limbs at mid range (they stand in for every hardwood in winter).
      const dead = /DeadTree/.test(name)
      const target = /Rock/.test(name) ? 60 : dead ? 1300 : 250
      const idx = Uint32Array.from(q.getIndices()!.getArray()!)
      const posArr = q.getAttribute('POSITION')!.getArray() as Float32Array
      if (idx.length / 3 > target) {
        const [res] = MeshoptSimplifier.simplify(idx, posArr, 3, target * 3, dead ? 1 : 0.4, dead ? ['Permissive'] : ['Prune'])
        q.getIndices()!.setArray(res)
      }
    }
    lod1.addPrimitive(q)
  }
  scene.addChild(doc.createNode(`${name}_LOD1`).setMesh(lod1))
}

// Near level: trim the bark (branches hidden inside the crown are most of it).
for (const node of root.listNodes()) {
  if (node.getName().endsWith('_LOD1')) continue
  for (const p of node.getMesh()?.listPrimitives() ?? []) {
    if (isLeaf(p)) continue
    const before = p.getIndices()!.getCount() / 3
    const idx = Uint32Array.from(p.getIndices()!.getArray()!)
    const posArr = p.getAttribute('POSITION')!.getArray() as Float32Array
    const dead = /DeadTree/.test(node.getName())
    const target = Math.max(60, Math.floor(before * (/Rock/.test(node.getName()) ? 1 : dead ? 0.5 : 0.35)))
    // Bare trees: allow collapsing across UV seams, or the limbs' seams block any reduction.
    const [res] = MeshoptSimplifier.simplify(idx, posArr, 3, target * 3, dead ? 0.3 : 0.05, dead ? ['Permissive'] : ['Prune'])
    p.getIndices()!.setArray(res)
  }
}

await doc.transform(prune(), dedup(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
mkdirSync(resolve(out, '..'), { recursive: true })
await io.write(out, doc)

for (const node of root.listNodes()) {
  const tris = (node.getMesh()?.listPrimitives() ?? []).reduce((s, p) => s + (p.getIndices()?.getCount() ?? 0) / 3, 0)
  console.log(node.getName().padEnd(24), tris)
}
// Trunk radius near the ground, for physics colliders.
for (const node of root.listNodes()) {
  if (!/Tree|Pine/.test(node.getName()) || node.getName().endsWith('_LOD1')) continue
  let r = 0
  const v = [0, 0, 0]
  for (const p of node.getMesh()!.listPrimitives()) {
    if (isLeaf(p)) continue
    const pos = p.getAttribute('POSITION')!
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v)
      if (v[1] > 0.3 && v[1] < 1.2) r = Math.max(r, Math.hypot(v[0], v[2]))
    }
  }
  console.log(`trunk radius ${node.getName()}: ${r.toFixed(2)} m`)
}
console.log(`wrote ${out}`)
