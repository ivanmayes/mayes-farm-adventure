import * as THREE from 'three'
import { loadModel } from '../../scene/useModel'
import { bodyOf, type Body } from './body'

/**
 * Things for the head: bows, headbands, ears, hats, helmets. Each is a few simple shapes built to the size
 * of this kid's head (body.ts measures it, hair included) and hung on the Head bone, so it nods and turns
 * with them. The Blender thread can swap any of these for a modelled piece later: same id, same place.
 */
export interface Headwear {
  id: string
  name: string
  /** What to build. */
  kind: keyof typeof BUILDERS
  color: string
  accent: string
}

export const HEADWEAR: Headwear[] = [
  { id: 'head-bow', name: 'Pink bow', kind: 'bow', color: '#f0609a', accent: '#c93c78' },
  { id: 'head-band', name: 'Blue headband', kind: 'band', color: '#3b7be0', accent: '#3b7be0' },
  { id: 'head-leopard', name: 'Leopard headband', kind: 'leopard', color: '#d9a65a', accent: '#3a2a1a' },
  { id: 'head-flowers', name: 'Flower crown', kind: 'flowers', color: '#4f9a4a', accent: '#f6c62e' },
  { id: 'head-clips', name: 'Star clips', kind: 'clips', color: '#ffd92e', accent: '#ff7ab0' },
  { id: 'head-cat', name: 'Cat ears', kind: 'cat', color: '#2b2630', accent: '#f29ab8' },
  { id: 'head-bunny', name: 'Bunny ears', kind: 'bunny', color: '#f7f3ee', accent: '#f4a9c2' },
  { id: 'head-cap', name: 'Ball cap', kind: 'cap', color: '#d7372f', accent: '#f4f1e8' },
  { id: 'head-cowboy', name: 'Cowboy hat', kind: 'cowboy', color: '#9a6a3a', accent: '#3b2710' },
  { id: 'head-beanie', name: 'Bobble hat', kind: 'beanie', color: '#2f9a8f', accent: '#f4f1e8' },
  { id: 'head-shades', name: 'Sunglasses', kind: 'shades', color: '#15161c', accent: '#e23b3b' },
  { id: 'head-party', name: 'Party hat', kind: 'party', color: '#7a4fc0', accent: '#ffd92e' },
  { id: 'head-propeller', name: 'Propeller cap', kind: 'propeller', color: '#3b7be0', accent: '#ffd92e' },
  { id: 'head-tiara', name: 'Tiara', kind: 'tiara', color: '#f2c230', accent: '#e23b6b' },
  { id: 'head-wizard', name: 'Wizard hat', kind: 'wizard', color: '#4a2f9a', accent: '#ffd92e' },
  { id: 'head-halo', name: 'Halo', kind: 'halo', color: '#ffe680', accent: '#ffe680' },
  { id: 'head-helmet', name: 'Riding helmet', kind: 'helmet', color: '#e23b3b', accent: '#f4f1e8' },
]
/** Head pieces that only come with a costume (costumes.ts). */
export const COSTUME_HEADS: Headwear[] = [
  { id: 'head-space', name: 'Space helmet', kind: 'space', color: '#f4f6fa', accent: '#ff7a2e' },
  { id: 'head-knight', name: 'Knight helmet', kind: 'knight', color: '#9aa3ad', accent: '#c9262c' },
  { id: 'head-cow', name: 'Cow hood', kind: 'cow', color: '#f7f3ee', accent: '#1d1b1b' },
  { id: 'head-chicken', name: 'Chicken hood', kind: 'chicken', color: '#fbf7ea', accent: '#e23b2e' },
  { id: 'head-mask', name: 'Hero mask', kind: 'mask', color: '#1d2a6b', accent: '#ffd92e' },
]
export const headwearById = (id: string | null | undefined) => [...HEADWEAR, ...COSTUME_HEADS].find((h) => h.id === id) ?? null

interface Dim { w: number; h: number; d: number; s: number }
type Parts = { group: THREE.Group; spin?: THREE.Object3D; /** Rides on the chest bone, in the model's frame at the chest (backpacks). */ chest?: THREE.Group }

const mat = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
  const c = new THREE.Color(color)
  return new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, metalness: 0, emissive: c.clone().multiplyScalar(0.12), ...o })
}
function add(g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] | number = 1) {
  const mesh = new THREE.Mesh(geo, m)
  mesh.position.set(...pos)
  mesh.rotation.set(...rot)
  if (typeof scale === 'number') mesh.scale.setScalar(scale)
  else mesh.scale.set(...scale)
  mesh.castShadow = true
  g.add(mesh)
  return mesh
}
/** A dome that sits over the top of the head: `cover` is how far down it comes (0.5 = to the middle). */
const dome = (cover = 0.5) => new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * cover)

function spots(base: string, spot: string, ring: string) {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = base
  g.fillRect(0, 0, 256, 64)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 46; i++) {
    const x = rnd() * 256, y = rnd() * 64, r = 4 + rnd() * 5
    g.fillStyle = ring
    g.beginPath(); g.ellipse(x, y, r, r * 0.8, rnd() * 3, 0, Math.PI * 2); g.fill()
    g.fillStyle = spot
    g.beginPath(); g.ellipse(x + 1, y, r * 0.5, r * 0.4, 0, 0, Math.PI * 2); g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(3, 1)
  return t
}

function band(g: THREE.Group, D: Dim, m: THREE.Material, tube: number) {
  // over the top of the head from ear to ear, a little forward of the middle
  const t = add(g, new THREE.TorusGeometry(1, tube / D.w, 8, 28, Math.PI), m, [0, -D.h * 0.05, D.d * 0.12], [-0.12, 0, 0], [D.w * 1.03, D.h * 1.04, D.w * 1.03])
  return t
}
function cap(g: THREE.Group, D: Dim, m: THREE.Material, brim: THREE.Material) {
  add(g, dome(0.5), m, [0, D.h * 0.05, 0], [0, 0, 0], [D.w * 1.12, D.h * 1.08, D.d * 1.12])
  add(g, new THREE.CylinderGeometry(1, 1, 0.02, 24, 1, false, -Math.PI / 2, Math.PI), brim, [0, D.h * 0.34, D.d * 0.98], [0.05, 0, 0], [D.w * 0.85, 1, D.d * 0.7])
  add(g, new THREE.SphereGeometry(0.018 * D.s, 8, 6), brim, [0, D.h * 1.13, 0])
}

const BUILDERS = {
  bow(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group(), k = new THREE.Group()
    const wing = new THREE.ConeGeometry(0.05 * D.s, 0.085 * D.s, 10)
    add(k, wing, a, [-0.045 * D.s, 0, 0], [0, 0, -Math.PI / 2], [1, 1, 0.5])
    add(k, wing, a, [0.045 * D.s, 0, 0], [0, 0, Math.PI / 2], [1, 1, 0.5])
    add(k, new THREE.SphereGeometry(0.02 * D.s, 8, 6), b, [0, 0, 0])
    k.position.set(D.w * 0.55, D.h * 0.9, D.d * 0.25)
    k.rotation.set(-0.3, 0, -0.45)
    group.add(k)
    return { group }
  },
  band(D: Dim, a: THREE.Material): Parts {
    const group = new THREE.Group()
    band(group, D, a, 0.014 * D.s)
    return { group }
  },
  leopard(D: Dim, a: THREE.Material): Parts {
    const group = new THREE.Group()
    const m = a as THREE.MeshStandardMaterial
    const tex = spots('#d9a65a', '#3a2a1a', '#8a5a2a')
    if (tex) { m.map = tex; m.color.set('#ffffff'); m.emissive.set('#1c1408') }
    band(group, D, m, 0.024 * D.s)
    return { group }
  },
  flowers(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group(), y = D.h * 0.62
    add(group, new THREE.TorusGeometry(1, 0.012, 6, 28), a, [0, y, 0], [Math.PI / 2, 0, 0], [D.w * 0.9, D.d * 0.9, D.s])
    const petals = ['#f0609a', '#ffffff', '#f6c62e', '#b47be8', '#ff8a4a']
    for (let i = 0; i < 10; i++) {
      const t = (i / 10) * Math.PI * 2
      const p: [number, number, number] = [Math.sin(t) * D.w * 0.92, y + 0.008 * D.s, Math.cos(t) * D.d * 0.92]
      add(group, new THREE.SphereGeometry(0.026 * D.s, 8, 6), mat(petals[i % petals.length]), p, [0, 0, 0], [1, 0.6, 1])
      add(group, new THREE.SphereGeometry(0.011 * D.s, 6, 5), b, [p[0] * 1.03, p[1] + 0.012 * D.s, p[2] * 1.03])
    }
    return { group }
  },
  clips(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    const star = new THREE.Shape()
    for (let i = 0; i < 10; i++) {
      const r = (i % 2 ? 0.45 : 1) * 0.03 * D.s, t = (i / 10) * Math.PI * 2
      if (i) star.lineTo(Math.sin(t) * r, Math.cos(t) * r); else star.moveTo(Math.sin(t) * r, Math.cos(t) * r)
    }
    const geo = new THREE.ExtrudeGeometry(star, { depth: 0.008 * D.s, bevelEnabled: false })
    add(group, geo, a, [D.w * 0.72, D.h * 0.45, D.d * 0.62], [0, 0.75, 0.2])
    add(group, geo, b, [D.w * 0.86, D.h * 0.2, D.d * 0.45], [0, 1.0, -0.3], 0.8)
    add(group, geo, a, [-D.w * 0.74, D.h * 0.42, D.d * 0.6], [0, -0.75, -0.2])
    return { group }
  },
  cat(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    band(group, D, a, 0.01 * D.s)
    for (const sx of [-1, 1]) {
      add(group, new THREE.ConeGeometry(0.045 * D.s, 0.08 * D.s, 4), a, [sx * D.w * 0.52, D.h * 0.98, D.d * 0.1], [0, Math.PI / 4, -sx * 0.3], [1, 1, 0.6])
      add(group, new THREE.ConeGeometry(0.026 * D.s, 0.05 * D.s, 4), b, [sx * D.w * 0.52, D.h * 0.97, D.d * 0.1 + 0.012 * D.s], [0, Math.PI / 4, -sx * 0.3], [1, 1, 0.5])
    }
    return { group }
  },
  bunny(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    band(group, D, a, 0.01 * D.s)
    for (const sx of [-1, 1]) {
      add(group, new THREE.CapsuleGeometry(0.026 * D.s, 0.13 * D.s, 4, 10), a, [sx * D.w * 0.36, D.h * 1.0 + 0.08 * D.s, D.d * 0.1], [sx > 0 ? -0.12 : 0.1, 0, -sx * 0.22], [1, 1, 0.55])
      add(group, new THREE.CapsuleGeometry(0.014 * D.s, 0.1 * D.s, 4, 8), b, [sx * D.w * 0.36, D.h * 1.0 + 0.08 * D.s, D.d * 0.1 + 0.012 * D.s], [sx > 0 ? -0.12 : 0.1, 0, -sx * 0.22], [1, 1, 0.4])
    }
    return { group }
  },
  cap(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    cap(group, D, a, b)
    return { group }
  },
  cowboy(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    // crown with a dent, and a wide brim that curls up at the sides
    const pts = [[0, 0.86], [0.45, 0.98], [0.9, 0.9], [1.04, 0.1], [1.08, 0.0], [1.4, -0.03], [1.7, 0.03], [1.85, 0.16], [1.82, 0.19], [1.65, 0.07], [1.08, 0.03]].map(([r, y]) => new THREE.Vector2(r, y))
    const hat = add(group, new THREE.LatheGeometry(pts, 28), a, [0, D.h * 0.25, 0], [0, 0, 0], [D.w, D.h, D.d])
    ;(hat.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide
    add(group, new THREE.TorusGeometry(1.06, 0.035, 6, 24), b, [0, D.h * 0.32, 0], [Math.PI / 2, 0, 0], [D.w, D.d, D.h * 1.4])
    return { group }
  },
  beanie(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    add(group, dome(0.5), a, [0, D.h * 0.0, 0], [0, 0, 0], [D.w * 1.13, D.h * 1.14, D.d * 1.13])
    add(group, new THREE.TorusGeometry(1, 0.06, 8, 26), b, [0, D.h * 0.02, 0], [Math.PI / 2, 0, 0], [D.w * 1.11, D.d * 1.11, D.h * 1.6])
    add(group, new THREE.SphereGeometry(0.04 * D.s, 10, 8), b, [0, D.h * 1.17, 0])
    return { group }
  },
  shades(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    const lens = mat('#15161c', { roughness: 0.2, metalness: 0.4 })
    const z = D.faceZ, y = D.eyeY
    for (const sx of [-1, 1]) {
      add(group, new THREE.CylinderGeometry(0.036 * D.s, 0.036 * D.s, 0.008 * D.s, 16), lens, [sx * 0.042 * D.s, y, z], [Math.PI / 2, 0, 0], [1.15, 1, 0.9])
      add(group, new THREE.TorusGeometry(0.037 * D.s, 0.005 * D.s, 5, 16), b, [sx * 0.042 * D.s, y, z], [0, 0, 0], [1.15, 0.9, 1])
      add(group, new THREE.BoxGeometry(0.006 * D.s, 0.006 * D.s, D.d * 0.9), b, [sx * 0.085 * D.s, y, z - D.d * 0.45])
    }
    add(group, new THREE.BoxGeometry(0.02 * D.s, 0.006 * D.s, 0.006 * D.s), b, [0, y + 0.006 * D.s, z])
    void a
    return { group }
  },
  party(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group(), k = new THREE.Group()
    add(k, new THREE.ConeGeometry(0.06 * D.s, 0.17 * D.s, 14), a, [0, 0.085 * D.s, 0])
    for (let i = 0; i < 3; i++) add(k, new THREE.TorusGeometry((0.047 - i * 0.016) * D.s, 0.006 * D.s, 5, 14), b, [0, (0.035 + i * 0.045) * D.s, 0], [Math.PI / 2, 0, 0])
    add(k, new THREE.SphereGeometry(0.02 * D.s, 8, 6), b, [0, 0.175 * D.s, 0])
    k.position.set(D.w * 0.25, D.h * 0.86, 0)
    k.rotation.z = -0.3
    group.add(k)
    return { group }
  },
  propeller(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    cap(group, D, a, mat('#e23b3b'))
    add(group, new THREE.CylinderGeometry(0.006 * D.s, 0.006 * D.s, 0.05 * D.s, 6), b, [0, D.h * 1.13 + 0.025 * D.s, 0])
    const spin = new THREE.Group()
    add(spin, new THREE.BoxGeometry(0.15 * D.s, 0.004 * D.s, 0.03 * D.s), b, [0, 0, 0], [0.25, 0, 0])
    add(spin, new THREE.BoxGeometry(0.03 * D.s, 0.004 * D.s, 0.15 * D.s), mat('#3fbf5a'), [0, 0, 0], [0, 0, 0.25])
    spin.position.set(0, D.h * 1.13 + 0.052 * D.s, 0)
    group.add(spin)
    return { group, spin }
  },
  tiara(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    const gold = a as THREE.MeshStandardMaterial
    gold.metalness = 0.6; gold.roughness = 0.35
    const y = D.h * 0.8, r = 0.75
    add(group, new THREE.TorusGeometry(1, 0.016, 6, 22, Math.PI), gold, [0, y, 0], [Math.PI / 2, 0, 0], [D.w * r, D.d * r, D.s])
    for (let i = -2; i <= 2; i++) {
      const t = i * 0.42, hgt = (0.055 - Math.abs(i) * 0.012) * D.s
      const p: [number, number, number] = [Math.sin(t) * D.w * r, y + hgt / 2, Math.cos(t) * D.d * r]
      add(group, new THREE.ConeGeometry(0.014 * D.s, hgt, 6), gold, p)
      add(group, new THREE.SphereGeometry(0.008 * D.s, 6, 5), b, [p[0], y + hgt, p[2]])
    }
    return { group }
  },
  wizard(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group(), k = new THREE.Group()
    add(k, new THREE.ConeGeometry(1, 1, 20, 1, true), a, [0, D.h * 0.45 + 0.17 * D.s, 0], [0, 0, 0], [D.w * 0.92, 0.34 * D.s, D.d * 0.92])
    add(k, new THREE.CylinderGeometry(1, 1, 0.012 * D.s, 26), a, [0, D.h * 0.45, 0], [0, 0, 0], [D.w * 1.55, 1, D.d * 1.55])
    add(k, new THREE.TorusGeometry(1, 0.03, 6, 22), b, [0, D.h * 0.47, 0], [Math.PI / 2, 0, 0], [D.w * 0.9, D.d * 0.9, D.s * 0.5])
    for (let i = 0; i < 5; i++) add(k, new THREE.OctahedronGeometry(0.012 * D.s), b, [Math.sin(i * 2.4) * D.w * 0.5 * (1 - i * 0.13), D.h * 0.55 + i * 0.055 * D.s, Math.cos(i * 2.4) * D.d * 0.5 * (1 - i * 0.13)])
    k.rotation.x = -0.12
    group.add(k)
    return { group }
  },
  halo(D: Dim, a: THREE.Material): Parts {
    const group = new THREE.Group()
    const m = a as THREE.MeshStandardMaterial
    m.emissive.set('#ffd84a'); m.emissiveIntensity = 1.6
    const ring = add(group, new THREE.TorusGeometry(1, 0.07, 8, 28), m, [0, D.h * 1.0 + 0.045 * D.s, 0], [Math.PI / 2 - 0.2, 0, 0], [D.w * 0.62, D.d * 0.62, D.w * 0.62])
    ring.castShadow = false
    return { group }
  },
  helmet(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    const shell = a as THREE.MeshStandardMaterial
    shell.roughness = 0.35
    add(group, dome(0.56), shell, [0, D.h * 0.06, -D.d * 0.03], [0, 0, 0], [D.w * 1.16, D.h * 1.12, D.d * 1.16])
    // stripe over the top, ear guards, a peak and a chin strap
    add(group, new THREE.TorusGeometry(1, 0.05, 6, 20, Math.PI), b, [0, D.h * 0.06, -D.d * 0.03], [0, Math.PI / 2, 0], [D.d * 1.15, D.h * 1.11, D.w])
    for (const sx of [-1, 1]) add(group, new THREE.SphereGeometry(1, 12, 10), shell, [sx * D.w * 1.02, -D.h * 0.18, -D.d * 0.05], [0, 0, 0], [D.w * 0.16, D.h * 0.34, D.d * 0.42])
    add(group, new THREE.CylinderGeometry(1, 1, 0.014 * D.s, 20, 1, false, -Math.PI / 2, Math.PI), b, [0, D.h * 0.3, D.d * 0.95], [0.2, 0, 0], [D.w * 0.85, 1, D.d * 0.55])
    add(group, new THREE.TorusGeometry(1, 0.012, 5, 20, Math.PI), mat('#2b2b30'), [0, -D.h * 0.25, D.d * 0.05], [0, 0, Math.PI], [D.w * 1.0, D.h * 0.86, D.w])
    return { group }
  },
  space(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    const r = Math.max(D.w, D.h, D.d) * 1.22
    const glass = new THREE.MeshStandardMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, emissive: new THREE.Color('#6fb4ff'), emissiveIntensity: 0.12, depthWrite: false })
    const bubble = add(group, new THREE.SphereGeometry(r, 28, 18), glass, [0, D.h * 0.05, 0])
    bubble.castShadow = false
    bubble.renderOrder = 3
    // a bright glint so the glass reads
    const glint = add(group, new THREE.SphereGeometry(r * 1.005, 16, 10, 0.5, 0.5, 0.75, 0.55), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }), [0, D.h * 0.05, 0])
    glint.castShadow = false
    glint.renderOrder = 4
    add(group, new THREE.TorusGeometry(r * 0.72, 0.022 * D.s, 8, 26), a, [0, -D.h * 1.02, 0], [Math.PI / 2, 0, 0])
    add(group, new THREE.TorusGeometry(r * 0.72, 0.009 * D.s, 6, 26), b, [0, -D.h * 1.02 + 0.02 * D.s, 0], [Math.PI / 2, 0, 0])
    add(group, new THREE.CylinderGeometry(0.004 * D.s, 0.004 * D.s, 0.1 * D.s, 5), a, [r * 0.55, D.h * 0.05 + r * 0.95, -r * 0.2])
    add(group, new THREE.SphereGeometry(0.014 * D.s, 8, 6), b, [r * 0.55, D.h * 0.05 + r * 0.95 + 0.055 * D.s, -r * 0.2])
    // life-support pack on the back
    const chest = new THREE.Group()
    add(chest, new THREE.BoxGeometry(D.t * 0.62, D.t * 0.72, D.t * 0.3), a, [0, -D.t * 0.05, -D.t * 0.42])
    add(chest, new THREE.BoxGeometry(D.t * 0.4, D.t * 0.12, D.t * 0.32), b, [0, D.t * 0.12, -D.t * 0.42])
    for (const sx of [-1, 1]) add(chest, new THREE.CylinderGeometry(D.t * 0.07, D.t * 0.07, D.t * 0.6, 10), mat('#aeb6c2'), [sx * D.t * 0.2, -D.t * 0.08, -D.t * 0.6])
    return { group, chest }
  },
  knight(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    const steel = a as THREE.MeshStandardMaterial
    steel.metalness = 0.75; steel.roughness = 0.35
    add(group, dome(0.5), steel, [0, D.h * 0.1, 0], [0, 0, 0], [D.w * 1.16, D.h * 1.08, D.d * 1.16])
    // open-faced: cheek plates and a raised visor, so you can still see who it is
    const guard = steel.clone()
    guard.side = THREE.DoubleSide
    add(group, new THREE.CylinderGeometry(1, 1, 1, 22, 1, true, Math.PI * 0.3, Math.PI * 1.4), guard, [0, -D.h * 0.3, 0], [0, 0, 0], [D.w * 1.16, D.h * 0.85, D.d * 1.16])
    add(group, new THREE.TorusGeometry(1, 0.03, 6, 24), mat('#6f7780', { metalness: 0.75, roughness: 0.35 }), [0, D.h * 0.12, 0], [Math.PI / 2, 0, 0], [D.w * 1.17, D.d * 1.17, D.h])
    add(group, new THREE.ConeGeometry(0.03 * D.s, 0.16 * D.s, 8), b, [0, D.h * 1.12 + 0.05 * D.s, -D.d * 0.25], [-0.6, 0, 0], [0.5, 1, 1.4])
    return { group }
  },
  mask(D: Dim, a: THREE.Material): Parts {
    // a band across the eyes, tied at the back
    const group = new THREE.Group()
    add(group, new THREE.CylinderGeometry(1, 1, 0.05 * D.s, 26, 1, true), Object.assign(a, { side: THREE.DoubleSide }), [0, D.eyeY, -D.d * 0.04], [0, 0, 0], [D.w * 0.86, 1, D.faceZ * 1.04])
    return { group }
  },
  cow(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    add(group, dome(0.52), a, [0, D.h * 0.1, -D.d * 0.04], [0, 0, 0], [D.w * 1.12, D.h * 1.06, D.d * 1.12])
    add(group, new THREE.SphereGeometry(1, 12, 8), b, [D.w * 0.55, D.h * 0.8, D.d * 0.5], [0, 0, 0], [D.w * 0.36, D.h * 0.22, D.d * 0.36])
    add(group, new THREE.SphereGeometry(1, 12, 8), b, [-D.w * 0.3, D.h * 0.95, -D.d * 0.5], [0, 0, 0], [D.w * 0.4, D.h * 0.2, D.d * 0.4])
    for (const sx of [-1, 1]) {
      add(group, new THREE.ConeGeometry(0.02 * D.s, 0.07 * D.s, 8), mat('#efe6cf'), [sx * D.w * 0.55, D.h * 1.1, 0], [0, 0, -sx * 0.5])
      add(group, new THREE.SphereGeometry(1, 10, 8), a, [sx * D.w * 1.08, D.h * 0.62, 0], [0, 0, -sx * 0.4], [0.055 * D.s, 0.03 * D.s, 0.035 * D.s])
      add(group, new THREE.SphereGeometry(1, 10, 8), mat('#f4a9c2'), [sx * D.w * 1.09, D.h * 0.61, 0.008 * D.s], [0, 0, -sx * 0.4], [0.035 * D.s, 0.018 * D.s, 0.03 * D.s])
    }
    return { group }
  },
  chicken(D: Dim, a: THREE.Material, b: THREE.Material): Parts {
    const group = new THREE.Group()
    add(group, dome(0.52), a, [0, D.h * 0.1, -D.d * 0.04], [0, 0, 0], [D.w * 1.12, D.h * 1.06, D.d * 1.12])
    for (let i = 0; i < 3; i++) add(group, new THREE.SphereGeometry((0.032 - Math.abs(i - 1) * 0.006) * D.s, 10, 8), b, [0, D.h * 1.14 + (i === 1 ? 0.012 : 0) * D.s, (0.3 - i * 0.3) * D.d], [0, 0, 0], [0.5, 1, 1])
    add(group, new THREE.ConeGeometry(0.03 * D.s, 0.06 * D.s, 8), mat('#f6a21e'), [0, D.h * 0.42, D.d * 1.12], [Math.PI / 2 + 0.2, 0, 0], [1, 1, 0.7])
    for (const sx of [-1, 1]) add(group, new THREE.SphereGeometry(0.012 * D.s, 8, 6), mat('#15161c'), [sx * D.w * 0.3, D.h * 0.6, D.d * 1.0])
    return { group }
  },
}

/** Blender-made hats and helmets: one root per headwear id, origin at the head centre, +z forward, for a 0.16 x 0.19 x 0.17 head. */
const MODELS_URL = '/models/props/headwear.glb'

export interface HeadwearFx { update: (dt: number) => void; dispose: () => void }
const NOOP: HeadwearFx = { update: () => {}, dispose: () => {} }

/** How many head things exist right now (tests read it through window.__headwear). */
let live = 0
if (typeof window !== 'undefined') (window as unknown as { __headwear?: () => number }).__headwear = () => live

/** Where the face is, per character: eye height and how far forward the face sits, as fractions of the head box. */
const FACE: Record<string, { eyeY: number; faceZ: number }> = { amirah: { eyeY: -0.5, faceZ: 0.8 } }
const DEFAULT_FACE = { eyeY: -0.34, faceZ: 0.86 }

interface Dim { eyeY: number; faceZ: number; /** Torso length. */ t: number }

/** Put a head thing on a model (null takes nothing). Call after bodyOf() has measured it in the rest pose. */
export function createHeadwear(model: THREE.Object3D, character: string, item: Headwear | null): HeadwearFx {
  const body: Body | null = bodyOf(model)
  const head = model.getObjectByName('Head')
  if (!item || !body || !head) return NOOP
  const { rx, ry, rz } = body.head
  const face = FACE[character] ?? DEFAULT_FACE
  const D: Dim = { w: rx, h: ry, d: rz, s: rx / 0.16, eyeY: ry * face.eyeY, faceZ: rz * face.faceZ, t: body.torso }
  const built = BUILDERS[item.kind](D, mat(item.color), mat(item.accent)) as Parts
  const { spin } = built
  let { group, chest } = built
  const spine = model.getObjectByName('spine_03')
  const hang = () => {
    if (chest && spine) {
      chest.name = 'Backpack'
      chest.matrix.copy(body.chestFrame)
      chest.matrixAutoUpdate = false
      chest.traverse((o) => { o.frustumCulled = false })
      spine.add(chest)
    }
    group.name = 'Headwear'
    group.matrix.copy(body.headFrame)
    group.matrixAutoUpdate = false
    group.traverse((o) => { o.frustumCulled = false })
    head.add(group)
  }
  const drop = () => {
    group.removeFromParent()
    chest?.removeFromParent()
    if (group.userData.shared) return
    for (const root of chest ? [group, chest] : [group]) root.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.geometry.dispose()
      ;(m.material as THREE.Material).dispose()
    })
  }
  hang()
  // The Blender thread's models (scripts/blender/props/headwear.py) take over from the code shapes once loaded.
  let gone = false
  if (typeof window !== 'undefined') loadModel(MODELS_URL).then((scene) => {
    const node = scene?.getObjectByName(item.id)
    if (gone || !node) return
    drop()
    const fitted = node.clone()
    fitted.position.set(0, 0, 0)
    fitted.scale.set(rx / 0.16, ry / 0.19, rz / 0.17)
    group = new THREE.Group().add(fitted)
    group.userData.shared = true
    chest = undefined
    hang()
  })
  live++
  return {
    update(dt) {
      if (spin) spin.rotation.y += dt * 9
    },
    dispose() {
      if (gone) return
      gone = true
      live--
      drop()
    },
  }
}
