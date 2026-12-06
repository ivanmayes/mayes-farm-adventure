/**
 * The snake, built in code: a tapered tube that follows the path its head took,
 * wiggling side to side as it slithers. Coiled, it curls up in a spiral.
 */
import * as THREE from 'three'

const SEGS = 48
const RADIAL = 8
export const SNAKE_LENGTH = 1.5

export interface SnakeModel {
  mesh: THREE.Mesh
  /** head: where the head is (world), facing: radians (atan2(x, z)), moving speed, coiled. */
  update(dt: number, head: THREE.Vector3, facing: number, speed: number, coiled: boolean): void
  /** Forget the trail (after a teleport). */
  reset(head: THREE.Vector3, facing: number): void
}

export function createSnake(): SnakeModel {
  const geo = new THREE.BufferGeometry()
  const pos = new Float32Array(SEGS * RADIAL * 3)
  const col = new Float32Array(SEGS * RADIAL * 3)
  const idx: number[] = []
  const green = new THREE.Color('#5d6b2a'), belly = new THREE.Color('#c8b36a'), band = new THREE.Color('#2f3615')
  for (let i = 0; i < SEGS; i++) {
    for (let j = 0; j < RADIAL; j++) {
      const c = j === RADIAL / 2 || j === RADIAL / 2 - 1 || j === RADIAL / 2 + 1 ? belly : i % 6 < 2 ? band : green
      c.toArray(col, (i * RADIAL + j) * 3)
      if (i < SEGS - 1) {
        const a = i * RADIAL + j, b = i * RADIAL + ((j + 1) % RADIAL), c2 = a + RADIAL, d = b + RADIAL
        idx.push(a, c2, b, b, c2, d)
      }
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setIndex(idx)
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, flatShading: true }))
  mesh.castShadow = true
  mesh.frustumCulled = false

  // The head's trail: newest first, a point every few centimetres.
  const trail: THREE.Vector3[] = []
  const STEP = 0.03
  let travelled = 0
  const pts = Array.from({ length: SEGS }, () => new THREE.Vector3())
  const tmp = { t: new THREE.Vector3(), n: new THREE.Vector3(), b: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) }

  const reset = (head: THREE.Vector3, facing: number) => {
    trail.length = 0
    for (let i = 0; i < SNAKE_LENGTH / STEP + 2; i++) trail.push(new THREE.Vector3(head.x - Math.sin(facing) * i * STEP, head.y, head.z - Math.cos(facing) * i * STEP))
  }

  return {
    mesh,
    reset,
    update(dt, head, facing, speed, coiled) {
      if (!trail.length) reset(head, facing)
      const last = trail[0]
      const d = last.distanceTo(head)
      if (d > 2) reset(head, facing)
      else if (d >= STEP) {
        const n = Math.floor(d / STEP)
        for (let i = 1; i <= n; i++) trail.unshift(last.clone().lerp(head, i / n))
        travelled += d
        trail.length = Math.min(trail.length, Math.ceil(SNAKE_LENGTH / STEP) + 2)
      } else trail[0].copy(head)
      while (trail.length < SNAKE_LENGTH / STEP + 2) trail.push(trail[trail.length - 1].clone())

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
        const ti = Math.min(trail.length - 1, (f * SNAKE_LENGTH) / STEP)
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
        const r = 0.06 * Math.min(1, (f + 0.12) * 3) * (1 - f * 0.85) + 0.006
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(SEGS - 1, i + 1)]
        tmp.t.subVectors(a, b)
        if (tmp.t.lengthSq() < 1e-8) tmp.t.set(Math.sin(facing), 0, Math.cos(facing))
        tmp.t.normalize()
        tmp.n.crossVectors(tmp.t, tmp.up)
        if (tmp.n.lengthSq() < 1e-6) tmp.n.set(1, 0, 0)
        tmp.n.normalize()
        tmp.b.crossVectors(tmp.n, tmp.t).normalize()
        for (let j = 0; j < RADIAL; j++) {
          const ang = (j / RADIAL) * Math.PI * 2
          const k = (i * RADIAL + j) * 3
          // Flat belly: squash the ring vertically a little.
          const cx = Math.cos(ang) * r, cy = Math.sin(ang) * r * 0.75
          pos[k] = pts[i].x + tmp.n.x * cx + tmp.b.x * cy
          pos[k + 1] = pts[i].y + r * 0.75 + tmp.n.y * cx + tmp.b.y * cy
          pos[k + 2] = pts[i].z + tmp.n.z * cx + tmp.b.z * cy
        }
      }
      geo.attributes.position.needsUpdate = true
      geo.computeVertexNormals()
      geo.computeBoundingSphere()
      void dt
    },
  }
}
