/**
 * Builds the playable family characters, public/models/characters/<id>.glb, from the
 * Quaternius mannequin (public/models/mannequin.glb, CC0) so every character shares its
 * 65-bone rig and animations. Nothing is downloaded and no paid tool is used.
 *
 * For each character in src/player/characters/specs.ts this script:
 *   - paints the mannequin body per triangle (skin, shirt, shorts, socks, shoes...) into
 *     vertex colours, so it reads as a flat-coloured stylized model
 *   - grows the head a little for a child's proportions
 *   - adds a face, hair (cap, braid, ponytail or buns) and accessories (headband),
 *     each built from simple shapes fitted to the head and skinned to the head / neck / spine
 *   - drops the animations (the game plays the mannequin's clips on every character)
 *
 *   npm run models:characters
 */
import { mkdirSync } from 'node:fs'
import { NodeIO, type Document, type Primitive, type Node as GNode } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dequantize, prune, quantize, weld, meshopt as meshoptCompress } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import { PNG } from 'pngjs'
import * as THREE from 'three'
import { CHARACTER_SPECS, type CharacterSpec, type Rgb } from '../src/player/characters/specs'

const SRC = 'public/models/mannequin.glb'
const OUT = 'public/models/characters'

await MeshoptDecoder.ready
await MeshoptEncoder.ready
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })

async function main() {
mkdirSync(OUT, { recursive: true })
const only = process.argv[2]
for (const spec of CHARACTER_SPECS) {
  if (only && spec.id !== only) continue
  const doc = await io.read(SRC)
  await doc.transform(dequantize())
  build(doc, spec)
  await doc.transform(prune(), weld(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeColor: 8 }), meshoptCompress({ encoder: MeshoptEncoder }))
  const file = `${OUT}/${spec.id}.glb`
  await io.write(file, doc)
  console.log('wrote', file)
}
}

// ---------------------------------------------------------------------------

/** One growing triangle soup in mesh (bind) space, skinned with up to 2 bones per vertex. */
class Soup {
  pos: number[] = []
  nrm: number[] = []
  col: number[] = []
  uv: number[] = []
  joints: number[] = []
  weights: number[] = []
  get count() {
    return this.pos.length / 3
  }
  push(p: THREE.Vector3, n: THREE.Vector3, c: Rgb, j: [number, number], w: [number, number], uv: [number, number] = [0, 0]) {
    this.pos.push(p.x, p.y, p.z)
    this.nrm.push(n.x, n.y, n.z)
    this.col.push(c[0], c[1], c[2], 1)
    this.uv.push(uv[0], uv[1])
    this.joints.push(j[0], j[1], 0, 0)
    this.weights.push(w[0], w[1], 0, 0)
  }
}

type Skinner = (p: THREE.Vector3) => { j: [number, number]; w: [number, number] }

function build(doc: Document, spec: CharacterSpec) {
  const root = doc.getRoot()
  for (const a of root.listAnimations()) a.dispose()
  const skin = root.listSkins()[0]
  const joints = skin.listJoints()
  const names = joints.map((j) => j.getName())
  const J = (name: string) => {
    const i = names.indexOf(name)
    if (i < 0) throw new Error(`no bone ${name}`)
    return i
  }
  const ibm = skin.getInverseBindMatrices()!
  const bonePos = (name: string) => {
    const m = new THREE.Matrix4().fromArray(ibm.getElement(J(name), new Array(16).fill(0))).invert()
    return new THREE.Vector3().setFromMatrixPosition(m)
  }

  const meshNode = root.listNodes().find((n) => n.getMesh())! as GNode
  const mesh = meshNode.getMesh()!
  const prims = mesh.listPrimitives()
  const baseMat = prims[0].getMaterial()!

  // ---- Body: un-index, grow the head, paint each triangle ----
  const headPivot = bonePos('neck_01').lerp(bonePos('Head'), 0.6)
  const headIdx = J('Head')
  // Slimmer build: limbs thinner around their bones, torso narrower and shallower.
  const LIMB_CHILD: Record<string, string> = { upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r', thigh_l: 'calf_l', calf_l: 'foot_l', thigh_r: 'calf_r', calf_r: 'foot_r', neck_01: 'Head' }
  const limbAxis = new Map<number, [THREE.Vector3, THREE.Vector3]>()
  for (const [b, c] of Object.entries(LIMB_CHILD)) limbAxis.set(J(b), [bonePos(b), bonePos(c)])
  const torso = new Set(['pelvis', 'spine_01', 'spine_02', 'spine_03'].map(J))
  const spineZ = bonePos('spine_02').z
  const seg = new THREE.Vector3()
  const slim = (v: THREE.Vector3, j: number[], w: number[]) => {
    const b = spec.build
    if (!b) return
    const d = new THREE.Vector3()
    for (let k = 0; k < 4; k++) {
      if (!w[k]) continue
      const ax = limbAxis.get(j[k])
      if (ax) {
        seg.subVectors(ax[1], ax[0])
        const t = THREE.MathUtils.clamp(seg.dot(new THREE.Vector3().subVectors(v, ax[0])) / seg.lengthSq(), 0, 1)
        const onAxis = ax[0].clone().addScaledVector(seg, t)
        const f = names[j[k]] === 'neck_01' ? b.neck : b.limbs
        d.addScaledVector(new THREE.Vector3().subVectors(onAxis, v).multiplyScalar(1 - f), w[k])
      } else if (torso.has(j[k])) {
        d.x += w[k] * -v.x * (1 - b.torsoX)
        d.z += w[k] * -(v.z - spineZ) * (1 - b.torsoZ)
      }
    }
    v.add(d)
  }

  const o = spec.outfit
  const cuts: Plane[] = [o.neckline, o.shirtHem, o.shortsHem + 0.022, o.shortsHem, o.sockTop, -0.84, -0.915].map((k) => ({ n: new THREE.Vector3(0, 1, 0), k }))
  for (const k of [o.sleeveEnd, o.collarX]) cuts.push({ n: new THREE.Vector3(1, 0, 0), k }, { n: new THREE.Vector3(-1, 0, 0), k })
  const body = new Soup()
  const headPts: THREE.Vector3[] = []
  for (const p of prims) {
    const pos = p.getAttribute('POSITION')!
    const nor = p.getAttribute('NORMAL')!
    const jo = p.getAttribute('JOINTS_0')!
    const we = p.getAttribute('WEIGHTS_0')!
    const idx = p.getIndices()!.getArray()!
    const isJointBalls = p.getMaterial()?.getName() === 'M_Joints'
    const vj: number[][] = []
    const vw: number[][] = []
    const vp: THREE.Vector3[] = []
    const vn: THREE.Vector3[] = []
    for (let i = 0; i < pos.getCount(); i++) {
      const v = new THREE.Vector3().fromArray(pos.getElement(i, [0, 0, 0]))
      const j = jo.getElement(i, [0, 0, 0, 0])
      const w = we.getElement(i, [0, 0, 0, 0])
      const hw = j.reduce((s, b, k) => s + (b === headIdx ? w[k] : 0), 0)
      slim(v, j, w)
      if (hw > 0) {
        v.sub(headPivot)
        v.set(v.x * (1 + (spec.headScale - 1) * hw), v.y * (1 + (spec.headScale * spec.headRound - 1) * hw), v.z * (1 + (spec.headScale - 1) * hw))
        // Shorter chin: pull the lower face up a little.
        if (v.y < 0) v.y *= 1 - 0.25 * (1 - spec.headRound) * hw * 4
        v.add(headPivot)
      }
      if (hw > 0.5 && !isJointBalls) headPts.push(v.clone())
      vp.push(v)
      vn.push(new THREE.Vector3().fromArray(nor.getElement(i, [0, 0, 0])))
      vj.push(j)
      vw.push(w)
    }
    for (let t = 0; t < idx.length; t += 3) {
      // Dominant bone of the triangle.
      const score = new Map<number, number>()
      const tv: BodyVert[] = []
      for (let k = 0; k < 3; k++) {
        const i = idx[t + k]
        const jw = new Map<number, number>()
        for (let q = 0; q < 4; q++) if (vw[i][q] > 0) {
          score.set(vj[i][q], (score.get(vj[i][q]) ?? 0) + vw[i][q])
          jw.set(vj[i][q], (jw.get(vj[i][q]) ?? 0) + vw[i][q])
        }
        tv.push({ p: vp[i], n: vn[i], jw })
      }
      let best = 0
      let bestW = -1
      for (const [b, w] of score) if (w > bestW) { best = b; bestW = w }
      // Cut along the outfit's edges (necklines, hems, sleeves) so colour borders are straight.
      let pieces: BodyVert[][] = [tv]
      for (const cut of cuts) pieces = pieces.flatMap((tr) => clipTri(tr, cut))
      for (const pc of pieces) {
        const c = new THREE.Vector3().add(pc[0].p).add(pc[1].p).add(pc[2].p).divideScalar(3)
        const color = paintBody(spec, names[best], c)
        for (const v of pc) {
          const top = [...v.jw].sort((a, b) => b[1] - a[1]).slice(0, 4)
          const sum = top.reduce((a, e) => a + e[1], 0)
          while (top.length < 4) top.push([0, 0])
          body.pos.push(v.p.x, v.p.y, v.p.z)
          body.nrm.push(v.n.x, v.n.y, v.n.z)
          body.col.push(color[0], color[1], color[2], 1)
          body.uv.push(0, 0)
          body.joints.push(...top.map((e) => e[0]))
          body.weights.push(...top.map((e) => e[1] / sum))
        }
      }
    }
  }
  for (const p of prims) p.dispose()

  // ---- Head surface, for fitting the hair, face and headband ----
  const hb = new THREE.Box3().setFromPoints(headPts)
  const C = hb.getCenter(new THREE.Vector3())
  C.y -= (hb.max.y - hb.min.y) * 0.04
  const dirs = headPts.map((p) => p.clone().sub(C))
  /** Distance from C to the head surface in direction d (unit). */
  const headR = (d: THREE.Vector3) => {
    let r = 0
    let wsum = 0
    let rmax = 0
    for (const v of dirs) {
      const len = v.length()
      const cos = v.dot(d) / len
      if (cos < 0.9) continue
      const w = (cos - 0.9) ** 2
      r += len * cos * w
      wsum += w
      rmax = Math.max(rmax, len * cos)
    }
    return wsum > 0 ? Math.max(r / wsum, rmax * 0.94) : (hb.max.x - hb.min.x) / 2
  }
  const surf = (d: THREE.Vector3, off: number) => C.clone().addScaledVector(d, headR(d) + off)

  // Skinning helpers: rigid to the head, or blended down the neck and spine by height.
  const neck = bonePos('neck_01')
  const spine3 = bonePos('spine_03')
  const headOnly: Skinner = () => ({ j: [J('Head'), 0], w: [1, 0] })
  const hanging: Skinner = (p) => {
    const yHead = neck.y + (C.y - neck.y) * 0.35
    if (p.y >= yHead) return { j: [J('Head'), 0], w: [1, 0] }
    if (p.y >= neck.y) {
      const t = (p.y - neck.y) / (yHead - neck.y)
      return { j: [J('Head'), J('neck_01')], w: [t, 1 - t] }
    }
    if (p.y >= spine3.y + 0.05) {
      const t = (p.y - spine3.y - 0.05) / (neck.y - spine3.y - 0.05)
      return { j: [J('neck_01'), J('spine_03')], w: [t, 1 - t] }
    }
    return { j: [J('spine_03'), 0], w: [1, 0] }
  }

  const extras = new Soup()
  const band = new Soup()
  const headSize = hb.max.x - hb.min.x
  buildFace(extras, spec, C, surf, headOnly, headSize)
  buildHair(extras, spec, C, surf, headR, hanging, headSize, bonePos)
  if (spec.headband) buildHeadband(band, spec, C, surf, headOnly)

  // ---- Write primitives ----
  const buf = root.listBuffers()[0]
  const mkPrim = (s: Soup, material: ReturnType<Document['createMaterial']>, withUv: boolean): Primitive => {
    const acc = (type: 'VEC2' | 'VEC3' | 'VEC4', arr: Float32Array | Uint16Array) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf)
    const p = doc
      .createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(s.pos)))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(s.nrm)))
      .setAttribute('COLOR_0', acc('VEC4', new Float32Array(s.col)))
      .setAttribute('JOINTS_0', acc('VEC4', new Uint16Array(s.joints)))
      .setAttribute('WEIGHTS_0', acc('VEC4', new Float32Array(s.weights)))
      .setMaterial(material)
    if (withUv) p.setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(s.uv)))
    return p
  }
  const flat = doc.createMaterial('M_Character').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.85).setMetallicFactor(0).setDoubleSided(false)
  baseMat.dispose()
  mesh.addPrimitive(mkPrim(body, flat, false))
  mesh.addPrimitive(mkPrim(extras, flat, false))
  if (band.count) {
    const tex = doc.createTexture('leopard').setMimeType('image/png').setImage(leopardPng(spec)).setURI('leopard.png')
    const m = doc.createMaterial('M_Headband').setBaseColorTexture(tex).setRoughnessFactor(0.8).setMetallicFactor(0)
    m.getBaseColorTextureInfo()!.setWrapS(10497).setWrapT(33071)
    mesh.addPrimitive(mkPrim(band, m, true))
  }
  mesh.setName(spec.id)
  meshNode.setName(spec.id)
  console.log(spec.id, 'body tris', body.count / 3, 'extras tris', extras.count / 3, 'band tris', band.count / 3)
}

interface BodyVert { p: THREE.Vector3; n: THREE.Vector3; jw: Map<number, number> }
interface Plane { n: THREE.Vector3; k: number }

function lerpVert(a: BodyVert, b: BodyVert, t: number): BodyVert {
  const jw = new Map<number, number>()
  for (const [j, w] of a.jw) jw.set(j, w * (1 - t))
  for (const [j, w] of b.jw) jw.set(j, (jw.get(j) ?? 0) + w * t)
  return { p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), jw }
}

/** Splits a triangle by the plane n·p = k into pieces lying wholly on one side. */
function clipTri(tr: BodyVert[], pl: Plane): BodyVert[][] {
  const d = tr.map((v) => v.p.dot(pl.n) - pl.k)
  const front = d.map((x) => x > 1e-6)
  const nf = front.filter(Boolean).length
  if (nf === 0 || nf === 3) return [tr]
  const poly = (side: boolean) => {
    const out: BodyVert[] = []
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3
      if (front[i] === side) out.push(tr[i])
      if (front[i] !== front[j]) out.push(lerpVert(tr[i], tr[j], d[i] / (d[i] - d[j])))
    }
    const tris: BodyVert[][] = []
    for (let i = 1; i + 1 < out.length; i++) tris.push([out[0], out[i], out[i + 1]])
    return tris
  }
  return [...poly(true), ...poly(false)]
}

// ---------------------------------------------------------------------------
// Body paint. Positions are in mesh (bind) space: y up, the character faces +z,
// its left is +x, arms straight out along x (T-pose), feet at y ≈ -0.94.

function paintBody(spec: CharacterSpec, bone: string, c: THREE.Vector3): Rgb {
  const o = spec.outfit
  const ax = Math.abs(c.x)
  if (/Head/.test(bone)) return spec.skin
  if (/hand|index|middle|ring|pinky|thumb|lowerarm/.test(bone)) return spec.skin
  if (/upperarm/.test(bone)) return ax < o.sleeveEnd ? o.shirt : spec.skin
  if (/ball|foot/.test(bone)) {
    if (c.y < -0.915) return o.sole
    if (c.y > -0.84) return o.socks
    return o.shoes
  }
  if (/calf/.test(bone)) return c.y < o.sockTop ? o.socks : spec.skin
  // Neck, shoulders, torso, hips, thighs.
  if (c.y > o.neckline && ax < o.collarX) return spec.skin
  if (c.y > o.shirtHem) return o.shirt
  if (c.y > o.shortsHem + 0.022) return o.shorts
  if (c.y > o.shortsHem) return o.shortsFringe ?? o.shorts
  return spec.skin
}

// ---------------------------------------------------------------------------
// Shapes

const tmpM = new THREE.Matrix4()

/** Adds a three.js geometry, transformed by m, with one colour and per-vertex skinning. */
function addGeo(s: Soup, g: THREE.BufferGeometry, m: THREE.Matrix4, color: Rgb | ((p: THREE.Vector3, i: number) => Rgb), skin: Skinner) {
  const geo = (g.index ? g.toNonIndexed() : g).applyMatrix4(m)
  geo.computeVertexNormals()
  const P = geo.getAttribute('position')
  const N = geo.getAttribute('normal')
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  for (let i = 0; i < P.count; i++) {
    p.fromBufferAttribute(P, i)
    n.fromBufferAttribute(N, i)
    const { j, w } = skin(p)
    s.push(p, n, typeof color === 'function' ? color(p, i) : color, j, w)
  }
}

/** Matrix placing a shape at `at`, with its +z axis along `normal`, its +y as near `up` as possible. */
function frame(at: THREE.Vector3, normal: THREE.Vector3, up = new THREE.Vector3(0, 1, 0), scale = new THREE.Vector3(1, 1, 1)) {
  const z = normal.clone().normalize()
  const x = new THREE.Vector3().crossVectors(up, z).normalize()
  const y = new THREE.Vector3().crossVectors(z, x)
  return new THREE.Matrix4().makeBasis(x, y, z).scale(scale).setPosition(at)
}

const dirFrom = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize()

function buildFace(s: Soup, spec: CharacterSpec, C: THREE.Vector3, surf: (d: THREE.Vector3, off: number) => THREE.Vector3, skin: Skinner, size: number) {
  const f = spec.face
  const u = size // the head is ~0.18 wide; sizes below are fractions of it
  for (const side of [-1, 1]) {
    // Eyes: a dark oval with a small white glint, sitting on the face.
    const d = dirFrom(side * 0.36, f.eyeY, 1)
    const at = surf(d, -0.004 * u)
    const n = d.clone().lerp(new THREE.Vector3(0, 0, 1), 0.5).normalize()
    addGeo(s, new THREE.SphereGeometry(1, 12, 8), frame(at, n, undefined, new THREE.Vector3(0.075 * u, 0.1 * u, 0.04 * u)), spec.eyes, skin)
    const glint = at.clone().addScaledVector(n, 0.032 * u).add(new THREE.Vector3(0.025 * u, 0.035 * u, 0))
    addGeo(s, new THREE.SphereGeometry(1, 6, 4), frame(glint, n, undefined, new THREE.Vector3(0.022 * u, 0.022 * u, 0.012 * u)), [1, 1, 1], skin)
    // Eyebrows: short flat bars, tilted a little.
    const bd = dirFrom(side * 0.36, f.eyeY + 0.26, 1)
    const bat = surf(bd, 0.002 * u)
    const bm = frame(bat, bd, new THREE.Vector3(-side * 0.12, 1, 0), new THREE.Vector3(0.11 * u, 0.018 * u, 0.02 * u))
    addGeo(s, new THREE.BoxGeometry(1, 1, 1), bm, spec.brows, skin)
    // Cheeks.
    if (f.blush) {
      const cd = dirFrom(side * 0.62, f.eyeY - 0.26, 1)
      addGeo(s, new THREE.SphereGeometry(1, 10, 6), frame(surf(cd, -0.006 * u), cd, undefined, new THREE.Vector3(0.09 * u, 0.06 * u, 0.02 * u)), f.blush, skin)
    }
    // Ears.
    const ed = dirFrom(side, f.eyeY - 0.1, -0.05)
    addGeo(s, new THREE.SphereGeometry(1, 8, 6), frame(surf(ed, -0.02 * u), ed, undefined, new THREE.Vector3(0.07 * u, 0.12 * u, 0.06 * u)), spec.skin, skin)
  }
  // Nose.
  const nd = dirFrom(0, f.eyeY - 0.22, 1)
  addGeo(s, new THREE.SphereGeometry(1, 8, 6), frame(surf(nd, -0.005 * u), nd, undefined, new THREE.Vector3(0.045 * u, 0.05 * u, 0.06 * u)), spec.skinShade, skin)
  // Smile: a thin curved tube.
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= 8; i++) {
    const t = i / 8 - 0.5
    const d = dirFrom(t * 0.5, f.eyeY - 0.48 + 0.12 * (t * 2) ** 2, 1)
    pts.push(surf(d, 0.004 * u))
  }
  addGeo(s, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.012 * u, 5, false), new THREE.Matrix4(), f.mouth, skin)
  // Freckles.
  if (f.freckles) {
    const rnd = mulberry(7)
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1
      const d = dirFrom(side * (0.12 + rnd() * 0.5), f.eyeY - 0.12 - rnd() * 0.22, 1)
      addGeo(s, new THREE.SphereGeometry(1, 4, 3), frame(surf(d, -0.001 * u), d, undefined, new THREE.Vector3(0.012 * u, 0.012 * u, 0.006 * u)), f.freckles, skin)
    }
  }
}

function buildHair(
  s: Soup,
  spec: CharacterSpec,
  C: THREE.Vector3,
  surf: (d: THREE.Vector3, off: number) => THREE.Vector3,
  headR: (d: THREE.Vector3) => number,
  hanging: Skinner,
  size: number,
  bonePos: (n: string) => THREE.Vector3,
) {
  const h = spec.hair
  const u = size
  const rnd = mulberry(11)
  const strand = (p: THREE.Vector3): Rgb => {
    // Streaks running front to back, plus a darker parting line down the middle.
    const k = Math.sin(p.x * 160 + Math.sin(p.z * 40) * 2) * 0.5 + 0.5
    const part = Math.abs(p.x) < 0.006 && p.z > C.z ? 0.7 : 1
    return mix(h.color, h.shade, k * 0.55).map((v) => v * part) as Rgb
  }

  // Cap: a grid over the head from the hairline up to the crown, fitted to the head.
  // phi = 0 faces forward (+z); the lowest elevation of hair depends on phi.
  const lowest = (phi: number) => {
    const c = Math.cos(phi)
    const y = c >= 0 ? h.temple + (h.hairline - h.temple) * c ** 1.6 : h.temple + (h.napeY - h.temple) * (-c) ** 0.7
    return Math.asin(THREE.MathUtils.clamp(y, -0.99, 0.99))
  }
  const NP = 96
  const NE = 28
  const capPts: number[] = []
  const grid: THREE.Vector3[][] = []
  for (let i = 0; i <= NP; i++) {
    const phi = -Math.PI + (2 * Math.PI * i) / NP
    const e0 = lowest(phi)
    const col: THREE.Vector3[] = []
    for (let r = 0; r <= NE; r++) {
      const e = e0 + (Math.PI / 2 - e0) * (r / NE) ** 0.9
      const d = new THREE.Vector3(Math.sin(phi) * Math.cos(e), Math.sin(e), Math.cos(phi) * Math.cos(e))
      // Pulled-back hair is a little fuller at the crown and back; thin at the hairline.
      const edge = Math.min(1, r / 3)
      const puff = (0.035 * u * Math.max(0, d.y) + 0.03 * u * Math.max(0, -d.z)) * edge
      col.push(surf(d, (0.012 + 0.03 * edge) * u + puff))
    }
    grid.push(col)
  }
  for (let i = 0; i < NP; i++)
    for (let r = 0; r < NE; r++) {
      const a = grid[i][r], b = grid[i + 1][r], c = grid[i + 1][r + 1], d = grid[i][r + 1]
      capPts.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z)
    }
  const cap = new THREE.BufferGeometry()
  cap.setAttribute('position', new THREE.Float32BufferAttribute(capPts, 3))
  addGeo(s, cap, new THREE.Matrix4(), strand, () => ({ j: [hanging(C).j[0], 0], w: [1, 0] }))
  void headR

  if (h.style === 'braid-left' || h.style === 'braid-right') {
    // One braid gathered behind an ear and brought forward over that shoulder.
    const side = h.style === 'braid-left' ? 1 : -1
    const sh = bonePos(side > 0 ? 'clavicle_l' : 'clavicle_r')
    const chestZ = bonePos('spine_03').z
    const start = surf(dirFrom(side * 0.75, -0.55, -0.45), 0.02 * u)
    const pts = [
      start,
      new THREE.Vector3(side * 0.62 * u, C.y - 0.95 * u, C.z + 0.05 * u),
      new THREE.Vector3(side * 0.78 * u, sh.y + 0.03, chestZ + 0.14),
      new THREE.Vector3(side * 0.72 * u, sh.y - 0.07, chestZ + 0.165),
      new THREE.Vector3(side * 0.62 * u, sh.y - 0.07 - h.braidLength, chestZ + 0.15),
    ]
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
    const L = curve.getLength()
    const lobe = 0.24 * u
    const n = Math.round(L / (lobe * 0.62))
    const up = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n
      const p = curve.getPointAt(t)
      const tan = curve.getTangentAt(t)
      const taper = 1 - 0.4 * t
      const alt = i % 2 ? 1 : -1
      // Lobes lean alternately left and right of the braid's line.
      const sideV = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 0, 1)).normalize()
      const at = p.clone().addScaledVector(sideV, alt * 0.035 * u * taper)
      up.copy(tan).applyAxisAngle(new THREE.Vector3(0, 0, 1).cross(tan).normalize(), 0)
      const m = frame(at, new THREE.Vector3(0, 0, 1).lerp(sideV.clone().multiplyScalar(alt), 0.1), tan.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), alt * 0.45), new THREE.Vector3(0.14 * u * taper, lobe * 0.55, 0.11 * u * taper))
      addGeo(s, new THREE.SphereGeometry(1, 10, 8), m, strand, hanging)
    }
    // Hair tie and the loose end.
    const endP = curve.getPointAt(1)
    const endT = curve.getTangentAt(1)
    const tie = new THREE.TorusGeometry(0.075 * u, 0.025 * u, 6, 12).rotateX(Math.PI / 2)
    addGeo(s, tie, frame(endP, new THREE.Vector3(0, 0, 1), endT), h.tie, hanging)
    const tuft = new THREE.SphereGeometry(1, 8, 6).scale(0.1 * u, 0.2 * u, 0.07 * u)
    const tm = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0).cross(endT).normalize().cross(endT).negate(), endT.clone().negate(), new THREE.Vector3(1, 0, 0).cross(endT).normalize())
    tm.setPosition(endP.clone().addScaledVector(endT, 0.2 * u))
    addGeo(s, tuft, tm, strand, hanging)
  }
  void rnd
}

function buildHeadband(s: Soup, spec: CharacterSpec, C: THREE.Vector3, surf: (d: THREE.Vector3, off: number) => THREE.Vector3, skin: Skinner) {
  // The band follows a great circle over the head, from behind one ear to the other.
  const A = dirFrom(0, 0.78, 0.62) // top of the forehead
  const B = dirFrom(1, -0.45, -0.3) // behind the left ear
  const nrm = new THREE.Vector3().crossVectors(A, B).normalize()
  const seg = 48
  const width = 0.24 // radians across the band
  const arc = 1.15 // radians each side of the forehead
  const rows = 3
  const grid: THREE.Vector3[][] = []
  const uvs: [number, number][][] = []
  for (let i = 0; i <= seg; i++) {
    const th = -arc + (2 * arc * i) / seg
    const along = A.clone().applyAxisAngle(nrm, th)
    const end = Math.min(1, (arc - Math.abs(th)) / 0.25)
    const row: THREE.Vector3[] = []
    const urow: [number, number][] = []
    for (let r = 0; r <= rows; r++) {
      const v = r / rows - 0.5
      const d = along.clone().applyAxisAngle(new THREE.Vector3().crossVectors(along, nrm).normalize(), v * width * (0.75 + 0.25 * end)).normalize()
      // Raised in the middle and tucked into the hair at the ends.
      const off = 0.009 + 0.0075 * end * (1 - (2 * v) ** 2 * 0.5)
      row.push(surf(d, off))
      urow.push([(i / seg) * 5, r / rows])
    }
    grid.push(row)
    uvs.push(urow)
  }
  const n = new THREE.Vector3()
  for (let i = 0; i < seg; i++)
    for (let r = 0; r < rows; r++) {
      const q = [grid[i][r], grid[i + 1][r], grid[i + 1][r + 1], grid[i][r + 1]]
      const qu = [uvs[i][r], uvs[i + 1][r], uvs[i + 1][r + 1], uvs[i][r + 1]]
      for (const [x, y, z] of [[0, 1, 2], [0, 2, 3]]) {
        n.crossVectors(q[y].clone().sub(q[x]), q[z].clone().sub(q[x])).normalize()
        if (n.dot(q[x].clone().sub(C)) < 0) n.negate()
        const order = n.dot(new THREE.Vector3().crossVectors(q[y].clone().sub(q[x]), q[z].clone().sub(q[x]))) > 0 ? [x, y, z] : [x, z, y]
        for (const k of order) {
          const { j, w } = skin(q[k])
          s.push(q[k], n, [1, 1, 1], j, w, qu[k])
        }
      }
    }
  void spec
}

function leopardPng(spec: CharacterSpec): Uint8Array {
  const W = 128
  const H = 64
  const png = new PNG({ width: W, height: H })
  const base = spec.headband!.base
  const spot = spec.headband!.spot
  const ring = spec.headband!.ring
  const rnd = mulberry(3)
  const spots = Array.from({ length: 14 }, () => ({ x: rnd() * W, y: rnd() * H, r: 7 + rnd() * 5, sx: 0.8 + rnd() * 0.5 }))
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let col = base
      for (const s of spots) {
        let dx = x - s.x
        if (dx > W / 2) dx -= W
        if (dx < -W / 2) dx += W
        const dy = y - s.y
        const dd = Math.hypot(dx / s.sx, dy) + Math.sin(Math.atan2(dy, dx) * 5) * 1.2
        if (dd < s.r * 0.55) col = spot
        else if (dd < s.r) col = ring
      }
      const i = (y * W + x) * 4
      png.data[i] = Math.round(col[0] ** (1 / 2.2) * 255)
      png.data[i + 1] = Math.round(col[1] ** (1 / 2.2) * 255)
      png.data[i + 2] = Math.round(col[2] ** (1 / 2.2) * 255)
      png.data[i + 3] = 255
    }
  return new Uint8Array(PNG.sync.write(png))
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

function mulberry(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
void tmpM

await main()
