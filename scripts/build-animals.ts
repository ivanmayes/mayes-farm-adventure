/**
 * Builds public/models/animals/<Name>.glb from the Quaternius Ultimate Animated
 * Animal Pack (CC0, https://quaternius.com). For each animal:
 *
 *   - every primitive's flat material colour is baked into a COLOR_0 attribute
 *     and the primitives are joined into one, so an animal is one draw call
 *   - only the clips the game uses are kept
 *   - meshopt-compressed
 *
 *   npm run models:animals -- --src "/path/to/Ultimate Animated Animals/glTF" [--only Fox,Bear]
 *
 * The pack's files can be .gltf or .glb. Animals the player can be (src/animals) keep a few more clips.
 *
 * The bear is ours: the pack has no bear, so Bear.glb is the pack's Wolf made bulky
 * (thicker body, neck and legs, a stub tail, small round ears, a shorter snout) and
 * recoloured brown. Only the mesh moves, perpendicular to each bone, so the Wolf's
 * skeleton and clips still fit it.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { NodeIO, type Document, type Node, type Primitive } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, resample } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import { Matrix4 } from 'three'

const ANIMALS = ['Cow', 'Bull', 'Horse', 'Horse_White', 'Donkey', 'Deer', 'Stag', 'Fox', 'Bear']
const CLIPS = new Set(['Eating', 'Walk', 'Idle', 'Idle_2', 'Idle_Headlow', 'Gallop'])
/** The fox and bear are played, so they keep the pounce, the jump and the head-down sniff. */
const PLAYER_CLIPS = new Set(['Eating', 'Walk', 'Idle', 'Idle_2_HeadLow', 'Gallop', 'Gallop_Jump', 'Jump_ToIdle', 'Attack'])
/** Built from another animal in the pack. */
const SOURCE: Record<string, string> = { Bear: 'Wolf' }
/** Material colours to use instead of the pack's (linear RGB). */
const RECOLOUR: Record<string, Record<string, [number, number, number]>> = {
  Bear: { Main: [0.13, 0.065, 0.03], Main_Light: [0.32, 0.2, 0.1], Nose: [0.02, 0.02, 0.02], Eyes_Black: [0.01, 0.01, 0.01] },
}

const args = process.argv.slice(2)
const arg = (name: string, def?: string) => {
  const i = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return def
  return args[i].includes('=') ? args[i].split('=')[1] : args[i + 1]
}
const src = arg('src')
if (!src) throw new Error('--src <folder with the pack’s .gltf files> is required')
const outDir = resolve(arg('out', 'public/models/animals')!)
const only = arg('only')?.split(',')
mkdirSync(outDir, { recursive: true })

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })

for (const name of ANIMALS) {
  if (only && !only.includes(name)) continue
  const base = join(src, SOURCE[name] ?? name)
  const doc = await io.read(existsSync(`${base}.gltf`) ? `${base}.gltf` : `${base}.glb`)
  const root = doc.getRoot()
  const keep = name === 'Fox' || name === 'Bear' ? PLAYER_CLIPS : CLIPS
  for (const a of root.listAnimations()) if (!keep.has(a.getName())) a.dispose()

  for (const mesh of root.listMeshes()) {
    const prims = mesh.listPrimitives()
    const attrs = (['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0'] as const).filter((a) => prims.every((p) => p.getAttribute(a)))
    const total = prims.reduce((s, p) => s + p.getAttribute('POSITION')!.getCount(), 0)
    const out: Record<string, { data: number[]; size: number; type: string; norm: boolean }> = {}
    for (const a of attrs) {
      const ref = prims[0].getAttribute(a)!
      out[a] = { data: [], size: ref.getElementSize(), type: ref.getType(), norm: ref.getNormalized() }
    }
    const colors: number[] = []
    const indices: number[] = []
    let base = 0
    for (const p of prims as Primitive[]) {
      const n = p.getAttribute('POSITION')!.getCount()
      for (const a of attrs) {
        const acc = p.getAttribute(a)!
        const el = new Array<number>(acc.getElementSize()).fill(0)
        for (let i = 0; i < n; i++) out[a].data.push(...acc.getElement(i, el))
      }
      const c = RECOLOUR[name]?.[p.getMaterial()?.getName() ?? ''] ?? p.getMaterial()?.getBaseColorFactor() ?? [1, 1, 1, 1]
      for (let i = 0; i < n; i++) colors.push(c[0], c[1], c[2])
      const idx = p.getIndices()!.getArray()!
      for (const i of idx) indices.push(i + base)
      base += n
    }
    const buffer = root.listBuffers()[0]
    const joined = doc.createPrimitive()
    const arrayFor = (a: string, data: number[]) =>
      a === 'JOINTS_0' ? new Uint16Array(data) : new Float32Array(data)
    for (const a of attrs) {
      joined.setAttribute(a, doc.createAccessor().setType(out[a].type as 'VEC3').setArray(arrayFor(a, out[a].data)).setBuffer(buffer))
    }
    joined.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(new Float32Array(colors)).setBuffer(buffer))
    joined.setIndices(doc.createAccessor().setType('SCALAR').setArray(total > 65535 ? new Uint32Array(indices) : new Uint16Array(indices)).setBuffer(buffer))
    const mat = doc.createMaterial(`${name}_Body`).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.85).setMetallicFactor(0)
    joined.setMaterial(mat)
    for (const p of prims) p.dispose()
    mesh.addPrimitive(joined)
    if (name === 'Bear') bulkUp(doc, joined)
    console.log(`${name}: ${prims.length} parts -> 1, ${total} vertices, ${indices.length / 3} triangles`)
  }

  // No meshopt quantization: it moves positions into the node transform, which skinning ignores.
  await doc.transform(resample(), prune(), dedup())
  await io.write(join(outDir, `${name}.glb`), doc)
}
console.log(`wrote ${outDir}`)

/** Bind-pose position of each joint in mesh space. */
function jointPositions(doc: Document): Map<Node, [number, number, number]> {
  const skin = doc.getRoot().listSkins()[0]
  const ibm = skin.getInverseBindMatrices()!
  const out = new Map<Node, [number, number, number]>()
  skin.listJoints().forEach((j, i) => {
    // The joint's bind-pose matrix is the inverse of its inverse bind matrix.
    const m = new Matrix4().fromArray(ibm.getElement(i, new Array<number>(16).fill(0))).invert()
    out.set(j, [m.elements[12], m.elements[13], m.elements[14]])
  })
  return out
}

/** Wolf -> bear: push each vertex away from its main bone, collapse the tail, shrink the ears, shorten the snout. */
function bulkUp(doc: Document, prim: Primitive) {
  const skin = doc.getRoot().listSkins()[0]
  const joints = skin.listJoints()
  const at = jointPositions(doc)
  const parentOf = new Map<Node, Node>()
  for (const j of joints) for (const c of j.listChildren()) parentOf.set(c, j)
  const pos = prim.getAttribute('POSITION')!
  const J = prim.getAttribute('JOINTS_0')!
  const W = prim.getAttribute('WEIGHTS_0')!
  const head = joints.find((j) => j.getName() === 'Head')!
  const neck = joints.find((j) => j.getName() === 'Neck3')!
  const tail = joints.find((j) => j.getName() === 'Tail1')!
  const hp = at.get(head)!, np = at.get(neck)!
  const snoutDir = norm(sub(hp, np))
  const v = [0, 0, 0], jj = [0, 0, 0, 0], ww = [0, 0, 0, 0]
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, v)
    J.getElement(i, jj)
    W.getElement(i, ww)
    const k = ww.indexOf(Math.max(...ww))
    const joint = joints[jj[k]]
    const n = joint.getName()
    const p = at.get(joint)!
    let out: number[]
    if (n.startsWith('Tail')) {
      out = add(at.get(tail)!, scale(sub(v, at.get(tail)!), 0.3))
    } else if (n.startsWith('Ear')) {
      const base = at.get(joints.find((j) => j.getName() === `Ear1${n.slice(-2)}`)!)!
      out = add(base, scale(sub(v, base), 0.7))
    } else {
      // Bone axis: towards the first child, or on from the parent for a leaf.
      const child = joint.listChildren().find((c) => at.has(c))
      const parent = parentOf.get(joint)
      const dir = child ? norm(sub(at.get(child)!, p)) : parent ? norm(sub(p, at.get(parent)!)) : [0, 1, 0]
      const rel = sub(v, p)
      const along = dot(rel, dir)
      const perp = sub(rel, scale(dir, along))
      const f = n === 'Head' ? 1.25 : n.startsWith('Neck') ? 1.5 : /Leg|Shoulder/.test(n) ? 1.5 : 1.42
      out = add(add(p, scale(dir, along)), scale(perp, f))
      // A bear's face is short: pull the snout back towards the head.
      if (n === 'Head') {
        const ahead = dot(sub(out, hp), snoutDir)
        if (ahead > 0) out = sub(out, scale(snoutDir, ahead * 0.3))
      }
    }
    pos.setElement(i, out)
  }
  // Normals are recomputed by the game's flat shading anyway; keep the old ones.
}
function sub(a: number[], b: number[]) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
function add(a: number[], b: number[]) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
function scale(a: number[], s: number) { return [a[0] * s, a[1] * s, a[2] * s] }
function dot(a: number[], b: number[]) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
function norm(a: number[]) { return scale(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1)) }
