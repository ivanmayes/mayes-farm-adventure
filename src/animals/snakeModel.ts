/**
 * The snake: a tapered tube built in code that follows the path its head took,
 * wiggling side to side as it slithers. Coiled, it curls up in a spiral.
 * Its head (eyes, flicking tongue) and its scale texture are modelled in Blender
 * (scripts/blender/props/snake.py, public/models/props/snake.glb): a black rat snake.
 */
import * as THREE from 'three'

const SEGS = 48
const RADIAL = 12
/** One column more than RADIAL: the seam carries its own UVs. */
const RING = RADIAL + 1
export const SNAKE_LENGTH = 1.5
export const SNAKE_URL = '/models/props/snake.glb'
/** Metres of body per repeat of the skin texture (snake.py). */
const SKIN_TILE = 0.25

/**
 * A game can stretch the snake and give it lumps (Egg Raid: swallowed eggs).
 * `length` in metres; `bulges` are spots along the body, 0 at the head to 1 at the tail.
 */
export const snakeLook = {
  length: SNAKE_LENGTH,
  bulges: [] as number[],
  /** Size of each bulge (1 = normal; a game makes a new one pop in). */
  bulgeSize: [] as number[],
  /** Gulp squash and stretch on the head, 1 just after swallowing, back to 0. */
  gulp: 0,
}
/** How much fatter the body is at a lump (an egg about twice the neck's width). */
const BULGE = 0.95
const BULGE_W = 0.05

export interface SnakeModel {
  mesh: THREE.Mesh
  /** head: where the head is (world), facing: radians (atan2(x, z)), moving speed, coiled. */
  update(head: THREE.Vector3, facing: number, speed: number, coiled: boolean): void
}

/** model: the snake.glb scene (snake_head with its tongue, the snake_skin swatch). */
export function createSnake(model?: THREE.Object3D): SnakeModel {
  const geo = new THREE.BufferGeometry()
  const pos = new Float32Array(SEGS * RING * 3)
  const col = new Float32Array(SEGS * RING * 3)
  const uv = new Float32Array(SEGS * RING * 2)
  const idx: number[] = []
  const green = new THREE.Color('#5d6b2a'), belly = new THREE.Color('#c8b36a'), band = new THREE.Color('#2f3615')
  for (let i = 0; i < SEGS; i++) {
    for (let j = 0; j < RING; j++) {
      // Fallback colours: the belly is the ring's bottom (angle 3/4 of the way round).
      const jb = Math.abs(j - (RADIAL * 3) / 4)
      const c = jb <= 1 ? belly : i % 6 < 2 ? band : green
      c.toArray(col, (i * RING + j) * 3)
      uv[(i * RING + j) * 2] = j / RADIAL
      uv[(i * RING + j) * 2 + 1] = ((i / (SEGS - 1)) * SNAKE_LENGTH) / SKIN_TILE
      if (i < SEGS - 1 && j < RADIAL) {
        const a = i * RING + j, b = a + 1, c2 = a + RING, d = b + RING
        idx.push(a, c2, b, b, c2, d)
      }
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setIndex(idx)

  const swatch = model?.getObjectByName('snake_skin') as THREE.Mesh | undefined
  const skin = swatch?.isMesh ? (swatch.material as THREE.MeshStandardMaterial).clone() : null
  if (skin?.map) { skin.map.wrapS = skin.map.wrapT = THREE.RepeatWrapping; skin.map.needsUpdate = true }
  const mesh = new THREE.Mesh(geo, skin ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, flatShading: true }))
  mesh.castShadow = true
  mesh.frustumCulled = false

  // The head rides on the front of the tube (the mesh itself sits at the origin, in world space).
  const headSrc = model?.getObjectByName('snake_head')
  const headObj = headSrc ? headSrc.clone(true) : null
  const tongue = headObj?.getObjectByName('tongue') ?? null
  if (headObj) {
    headObj.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true })
    mesh.add(headObj)
  }
  const headAim = new THREE.Vector3()
  const headScale = headObj ? headObj.scale.clone() : new THREE.Vector3(1, 1, 1)
  let clock = 0

  // The head's trail: newest first, a point every few centimetres.
  const trail: THREE.Vector3[] = []
  const STEP = 0.03
  let uvLength = SNAKE_LENGTH
  let travelled = 0
  const pts = Array.from({ length: SEGS }, () => new THREE.Vector3())
  const tmp = { t: new THREE.Vector3(), n: new THREE.Vector3(), b: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) }

  const reset = (head: THREE.Vector3, facing: number) => {
    trail.length = 0
    for (let i = 0; i < snakeLook.length / STEP + 2; i++) trail.push(new THREE.Vector3(head.x - Math.sin(facing) * i * STEP, head.y, head.z - Math.cos(facing) * i * STEP))
  }

  return {
    mesh,
    update(head, facing, speed, coiled) {
      const L = snakeLook.length
      if (L !== uvLength) {
        // Longer snake: the skin pattern keeps its size, so stretch the UVs, not the texture.
        uvLength = L
        for (let i = 0; i < SEGS; i++) for (let j = 0; j < RING; j++) uv[(i * RING + j) * 2 + 1] = ((i / (SEGS - 1)) * L) / SKIN_TILE
        geo.attributes.uv.needsUpdate = true
      }
      const girth = 0.85 + 0.15 * (L / SNAKE_LENGTH)
      if (!trail.length) reset(head, facing)
      const last = trail[0]
      const d = last.distanceTo(head)
      if (d > 2) reset(head, facing)
      else if (d >= STEP) {
        const n = Math.floor(d / STEP)
        const from = tmp.t.copy(last)
        // Reuse the oldest points as the newest, so the trail allocates nothing as it slithers.
        for (let i = 1; i <= n; i++) trail.unshift((trail.pop() ?? new THREE.Vector3()).copy(from).lerp(head, i / n))
        travelled += d
      } else trail[0].copy(head)
      while (trail.length < L / STEP + 2) trail.push(trail[trail.length - 1].clone())

      // Spine points: along the trail, with a travelling side-to-side wave, or a coil.
      const wave = Math.min(1, speed / 1.5) * 0.09
      for (let i = 0; i < SEGS; i++) {
        const f = i / (SEGS - 1)
        if (coiled) {
          const a = facing + f * Math.PI * 4
          const r = 0.06 + (1 - f) * 0.14
          pts[i].set(head.x + Math.sin(a) * r - Math.sin(facing) * 0.14, head.y + f * 0.02 + (1 - f) * 0.05, head.z + Math.cos(a) * r - Math.cos(facing) * 0.14)
          continue
        }
        const ti = Math.min(trail.length - 1, (f * L) / STEP)
        const i0 = Math.floor(ti)
        const p = pts[i].copy(trail[i0]).lerp(trail[Math.min(trail.length - 1, i0 + 1)], ti - i0)
        const ahead = trail[Math.max(0, i0 - 1)], behind = trail[Math.min(trail.length - 1, i0 + 1)]
        tmp.t.subVectors(ahead, behind).setY(0)
        if (tmp.t.lengthSq() < 1e-6) tmp.t.set(Math.sin(facing), 0, Math.cos(facing))
        tmp.t.normalize()
        const side = Math.sin(travelled * 5 - f * 9) * wave * Math.sin(f * Math.PI)
        p.x += -tmp.t.z * side
        p.z += tmp.t.x * side
      }
      // Rings around each spine point; the tube is thickest a third of the way back.
      for (let i = 0; i < SEGS; i++) {
        const f = i / (SEGS - 1)
        let lump = 0
        snakeLook.bulges.forEach((b, bi) => { lump += (snakeLook.bulgeSize[bi] ?? 1) * Math.exp(-(((f - b) / BULGE_W) ** 2)) })
        const r = (0.06 * Math.min(1, (f + 0.12) * 3) * (1 - f * 0.85) + 0.006) * girth * (1 + BULGE * Math.min(1.3, lump))
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(SEGS - 1, i + 1)]
        tmp.t.subVectors(a, b)
        if (tmp.t.lengthSq() < 1e-8) tmp.t.set(Math.sin(facing), 0, Math.cos(facing))
        tmp.t.normalize()
        tmp.n.crossVectors(tmp.t, tmp.up)
        if (tmp.n.lengthSq() < 1e-6) tmp.n.set(1, 0, 0)
        tmp.n.normalize()
        tmp.b.crossVectors(tmp.n, tmp.t).normalize()
        for (let j = 0; j < RING; j++) {
          const ang = (j / RADIAL) * Math.PI * 2
          const k = (i * RING + j) * 3
          // Flat belly: squash the ring vertically a little.
          const cx = Math.cos(ang) * r, cy = Math.sin(ang) * r * 0.75
          pos[k] = pts[i].x + tmp.n.x * cx + tmp.b.x * cy
          pos[k + 1] = pts[i].y + r * 0.75 + tmp.n.y * cx + tmp.b.y * cy
          pos[k + 2] = pts[i].z + tmp.n.z * cx + tmp.b.z * cy
        }
      }
      geo.attributes.position.needsUpdate = true
      geo.computeVertexNormals()
      if (headObj) {
        // On the centre line of the front ring, looking along the neck; the tongue flicks now and then.
        const r0 = 0.06 * Math.min(1, 0.12 * 3) + 0.006
        headObj.position.copy(pts[0]).y += r0 * 0.75
        headAim.subVectors(pts[0], pts[3])
        if (headAim.lengthSq() < 1e-6) headAim.set(Math.sin(facing), 0, Math.cos(facing))
        if (coiled) headAim.y = Math.max(headAim.y, 0.3 * headAim.length())  // coiled: head up, watching
        headObj.lookAt(headAim.normalize().add(headObj.position))
        if (coiled) headObj.position.y += 0.05
        // A gulp: the jaw stretches wide and long, then snaps back with a wobble.
        const g = snakeLook.gulp
        if (g > 0) {
          const w = Math.sin((1 - g) * Math.PI * 2.5) * g
          headObj.scale.set(headScale.x * (1 + 0.45 * w), headScale.y * (1 + 0.3 * w), headScale.z * (1 - 0.2 * w))
        } else headObj.scale.copy(headScale)
        clock += 1 / 60
        const ph = clock % 1.7
        if (tongue) tongue.scale.z = ph < 0.35 ? 0.3 + 0.7 * Math.sin((ph / 0.35) * Math.PI) : 0.05
      }
    },
  }
}
