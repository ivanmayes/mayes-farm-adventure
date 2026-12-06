/**
 * Quaternius glTF animals: each primitive's flat material colour is baked into a
 * COLOR_0 attribute and the primitives are joined into one, so an animal is one
 * draw call. Shared by build-animals.ts and build-wildlife.ts.
 */
import type { Document, Primitive } from '@gltf-transform/core'

export interface JoinOptions {
  /** Replace a material's colour by material name (e.g. the Wolf's grey for a brown bear). */
  recolour?: Record<string, number[]>
  /** Runs on each joined primitive (the bear reshapes the Wolf here). */
  after?: (doc: Document, joined: Primitive) => void
}

export function joinQuaternius(doc: Document, name: string, opts: JoinOptions = {}) {
  const root = doc.getRoot()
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
      const c = opts.recolour?.[p.getMaterial()?.getName() ?? ''] ?? p.getMaterial()?.getBaseColorFactor() ?? [1, 1, 1, 1]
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
    opts.after?.(doc, joined)
    console.log(`${name}: ${prims.length} parts -> 1, ${total} vertices, ${indices.length / 3} triangles`)
  }
}
