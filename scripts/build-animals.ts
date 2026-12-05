/**
 * Builds public/models/animals/<Name>.glb from the Quaternius Ultimate Animated
 * Animal Pack (CC0, https://quaternius.com). For each animal:
 *
 *   - every primitive's flat material colour is baked into a COLOR_0 attribute
 *     and the primitives are joined into one, so an animal is one draw call
 *   - only the clips the game uses are kept
 *   - meshopt-compressed
 *
 *   npm run models:animals -- --src "/path/to/Ultimate Animated Animals/glTF"
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { NodeIO, type Primitive } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, resample } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

const ANIMALS = ['Cow', 'Bull', 'Horse', 'Horse_White', 'Donkey', 'Deer', 'Stag']
const CLIPS = new Set(['Eating', 'Walk', 'Idle', 'Idle_2', 'Idle_Headlow', 'Gallop'])

const args = process.argv.slice(2)
const arg = (name: string, def?: string) => {
  const i = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return def
  return args[i].includes('=') ? args[i].split('=')[1] : args[i + 1]
}
const src = arg('src')
if (!src) throw new Error('--src <folder with the pack’s .gltf files> is required')
const outDir = resolve(arg('out', 'public/models/animals')!)
mkdirSync(outDir, { recursive: true })

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })

for (const name of ANIMALS) {
  const doc = await io.read(join(src, `${name}.gltf`))
  const root = doc.getRoot()
  for (const a of root.listAnimations()) if (!CLIPS.has(a.getName())) a.dispose()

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
      const c = p.getMaterial()?.getBaseColorFactor() ?? [1, 1, 1, 1]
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
    console.log(`${name}: ${prims.length} parts -> 1, ${total} vertices, ${indices.length / 3} triangles`)
  }

  // No meshopt quantization: it moves positions into the node transform, which skinning ignores.
  await doc.transform(resample(), prune(), dedup())
  await io.write(join(outDir, `${name}.glb`), doc)
}
console.log(`wrote ${outDir}`)
