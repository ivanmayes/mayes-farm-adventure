import * as THREE from 'three'
import type { Wearable } from './cosmetics'
import { windAt, windClock } from './wind'

/**
 * A cape or a scarf made of cloth, plus the ribbon of colour it leaves behind at speed.
 *
 * The cloth is a few strips of points simulated in world space (verlet): the top row is pinned to the
 * shoulders (cape) or the back of the neck (scarf tails), the rest hangs, lags, streams back when the
 * kid runs, leans with the wind the trees sway in, and flutters more the faster the air goes past.
 * It can't pass through the back: the same tilted plane the long hair uses.
 * Works on any character with the mannequin's bone names; without them create() returns a no-op.
 */
const MAX_DT = 1 / 30
const GRAVITY = 7
const DRAG = 3.2 // how hard the air pulls the cloth to its own speed (1/s)
const ITER = 4

interface Strip {
  cols: number
  rows: number
  /** Width at the top and at the hem (m, at scale 1). */
  top: number
  hem: number
  length: number
  /** Where the middle of the top edge sits: sideways and up from the anchor (m). */
  side: number
  up: number
  /** Extra distance off the back at the hem, so it hangs like a bell and not like a board. */
  bell: number
  base: number
  phase: number
}

/** How many capes and scarves exist right now (tests read it through window.__wearables). */
let live = 0
if (typeof window !== 'undefined') (window as unknown as { __wearables?: () => number }).__wearables = () => live

export interface WearableFx {
  update: (dt: number) => void
  dispose: () => void
}
const NOOP: WearableFx = { update: () => {}, dispose: () => {} }

interface Body { torso: number; shoulders: number; backLocal: THREE.Vector3; neckFrame: THREE.Matrix4 }
const bodies = new WeakMap<THREE.Object3D, Body>()

/**
 * The body's sizes, taken once per model. Call it (through prepareWearables) while the model is
 * still in its rest pose, before the first animation frame: later calls reuse the first answer.
 */
function measureBody(model: THREE.Object3D, spine: THREE.Object3D, pelvis: THREE.Object3D, neck: THREE.Object3D, armL: THREE.Object3D, armR: THREE.Object3D): Body {
  const had = bodies.get(model)
  if (had) return had
  model.updateWorldMatrix(true, true)
  const rootQ = new THREE.Quaternion(), rootS = new THREE.Vector3(), rootP = new THREE.Vector3()
  model.matrixWorld.decompose(rootP, rootQ, rootS)
  const wp = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3())
  const s0 = rootS.x || 1
  const backWorld0 = new THREE.Vector3(0, 0, -1).applyQuaternion(rootQ)
  const body: Body = {
    torso: wp(neck).distanceTo(wp(pelvis)) / s0,
    shoulders: wp(armL).distanceTo(wp(armR)) / s0,
    backLocal: backWorld0.applyQuaternion(spine.getWorldQuaternion(new THREE.Quaternion()).invert()),
    neckFrame: new THREE.Matrix4().copy(neck.matrixWorld).invert().multiply(new THREE.Matrix4().compose(wp(neck), rootQ, new THREE.Vector3(s0, s0, s0))),
  }
  bodies.set(model, body)
  return body
}

/** Take the body's sizes now (rest pose), so a cape put on later, mid-run, still fits. */
export function prepareWearables(model: THREE.Object3D) {
  const get = (n: string) => model.getObjectByName(n)
  const spine = get('spine_03'), pelvis = get('pelvis'), neck = get('neck_01') ?? get('Head')
  const armL = get('upperarm_l') ?? get('clavicle_l'), armR = get('upperarm_r') ?? get('clavicle_r')
  if (spine && pelvis && neck && armL && armR) measureBody(model, spine, pelvis, neck, armL, armR)
}

export function createWearable(model: THREE.Object3D, item: Wearable | null): WearableFx {
  if (!item) return NOOP
  const get = (n: string) => model.getObjectByName(n)
  const spine0 = get('spine_03'), pelvis0 = get('pelvis'), neck0 = get('neck_01') ?? get('Head')
  const armL0 = get('upperarm_l') ?? get('clavicle_l'), armR0 = get('upperarm_r') ?? get('clavicle_r')
  if (!spine0 || !pelvis0 || !neck0 || !armL0 || !armR0) return NOOP
  const spine: THREE.Object3D = spine0, pelvis: THREE.Object3D = pelvis0, neck: THREE.Object3D = neck0, armL: THREE.Object3D = armL0, armR: THREE.Object3D = armR0

  const { torso, shoulders, backLocal, neckFrame } = measureBody(model, spine, pelvis, neck, armL, armR)
  // How far behind the chest bone the surface of the back is.
  // Over long hair a scarf's tails lie on top of the hair, not under it.
  const longHair = !!model.getObjectByName('hair_01')
  const BACK = torso * 0.3 + 0.012 + (item.kind === 'scarf' && longHair ? 0.12 : 0)
  const cape = item.kind === 'cape'

  const strips: Strip[] = []
  let count = 0
  const add = (s: Omit<Strip, 'base'>) => { strips.push({ ...s, base: count }); count += s.cols * s.rows }
  if (cape) {
    add({ cols: 6, rows: 9, top: shoulders * 1.12, hem: shoulders * 2.0, length: torso * 1.45, side: 0, up: torso * 0.03, bell: 0.05, phase: 0 })
  } else {
    add({ cols: 3, rows: 7, top: 0.06, hem: 0.085, length: torso * 1.0, side: -0.03, up: -0.01, bell: 0.02, phase: 0 })
    add({ cols: 3, rows: 6, top: 0.06, hem: 0.08, length: torso * 0.78, side: 0.04, up: -0.012, bell: 0.035, phase: 2.1 })
  }

  const p = new Float32Array(count * 3)
  const prev = new Float32Array(count * 3)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3).setUsage(THREE.DynamicDrawUsage))
  const uv = new Float32Array(count * 2)
  const index: number[] = []
  for (const s of strips) {
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
      const i = s.base + r * s.cols + c
      uv[i * 2] = c / (s.cols - 1)
      uv[i * 2 + 1] = r / (s.rows - 1)
      if (r && c) {
        const a = i - s.cols - 1, b = i - s.cols, d = i - 1
        index.push(a, d, b, b, d, i)
      }
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setIndex(index)

  const color = new THREE.Color(item.color), accent = new THREE.Color(item.accent)
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: item.shiny ? 0.45 : 0.85, metalness: item.shiny ? 0.35 : 0, side: THREE.DoubleSide })
  mat.emissive = color.clone().multiplyScalar(item.shiny ? 0.22 : 0.12)
  // Outside in the main colour, inside (cape lining) or a stripe near the ends (scarf) in the accent.
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uA = { value: color }
    shader.uniforms.uB = { value: accent }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWearUv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWearUv = uv;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uA; uniform vec3 uB; varying vec2 vWearUv;')
      .replace(
        '#include <color_fragment>',
        cape
          ? `#include <color_fragment>
             diffuseColor.rgb *= gl_FrontFacing ? uA : uB;
             diffuseColor.rgb *= 1.0 - 0.25 * smoothstep(0.9, 1.0, vWearUv.y);`
          : `#include <color_fragment>
             diffuseColor.rgb *= mix(uA, uB, step(0.78, vWearUv.y) * step(vWearUv.y, 0.9));`,
      )
  }
  mat.customProgramCacheKey = () => `wear-${cape ? 'cape' : 'scarf'}`
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'Wearable'
  mesh.castShadow = true
  mesh.frustumCulled = false
  // The vertices are already in world space: never move with the parent.
  mesh.matrixAutoUpdate = false
  mesh.matrixWorldAutoUpdate = false
  mesh.matrixWorld.identity()
  model.add(mesh)
  live++

  // The part that doesn't flap: the scarf's loop round the neck, the cape's collar. They ride on the bones.
  const fixed: THREE.Mesh[] = []
  const solid = new THREE.MeshStandardMaterial({ color, roughness: mat.roughness, metalness: mat.metalness, emissive: mat.emissive })
  {
    // Built in a frame at the neck that is upright and faces forward (metres), then hung on the neck bone.
    const ring = new THREE.Mesh(new THREE.TorusGeometry((cape ? 0.2 : 0.21) * torso, (cape ? 0.035 : 0.075) * torso, 8, 18), solid)
    ring.scale.set(1, cape ? 1.05 : 0.95, 1)
    ring.position.set(0, (cape ? -0.02 : 0.01) * torso, -0.03 * torso)
    ring.rotation.set(Math.PI / 2 + (cape ? 0.25 : 0.12), 0, 0)
    ring.updateMatrix()
    ring.matrix.premultiply(neckFrame)
    ring.matrixAutoUpdate = false
    ring.castShadow = true
    neck.add(ring)
    fixed.push(ring)
  }

  // The ribbon behind: the last places the hem has been.
  const TRAIL = 22
  const tPos = new Float32Array(TRAIL * 2 * 3)
  const tCol = new Float32Array(TRAIL * 2 * 4)
  const tGeo = new THREE.BufferGeometry()
  tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3).setUsage(THREE.DynamicDrawUsage))
  tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 4).setUsage(THREE.DynamicDrawUsage))
  const tIdx: number[] = []
  for (let i = 1; i < TRAIL; i++) tIdx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1)
  tGeo.setIndex(tIdx)
  const trail = new THREE.Mesh(tGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }))
  trail.name = 'WearableTrail'
  trail.frustumCulled = false
  trail.matrixAutoUpdate = false
  trail.matrixWorldAutoUpdate = false
  trail.matrixWorld.identity()
  trail.visible = false
  model.add(trail)
  const trailColor = new THREE.Color(item.trail)
  const hist: { c: THREE.Vector3; e: THREE.Vector3; t: number }[] = []
  let trailAmount = 0

  const t = {
    q: new THREE.Quaternion(), s: new THREE.Vector3(), pos: new THREE.Vector3(), sq: new THREE.Quaternion(), sp: new THREE.Vector3(),
    back: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), o: new THREE.Vector3(), want: new THREE.Vector3(),
    l: new THREE.Vector3(), r: new THREE.Vector3(), wind: new THREE.Vector3(), vel: new THREE.Vector3(), lastO: new THREE.Vector3(), n: new THREE.Vector3(),
  }
  let ready = false
  let time = 0
  let speed = 0

  /** Where point (r, c) of a strip hangs with no motion at all. */
  function rest(s: Strip, r: number, c: number, scale: number, out: THREE.Vector3) {
    const v = r / (s.rows - 1), u = c / (s.cols - 1) - 0.5
    const w = THREE.MathUtils.lerp(s.top, s.hem, v) * scale
    // a cape wraps a little round the shoulders at the top
    const wrap = cape ? -Math.abs(u) * 2 * (1 - v) * 0.035 * scale : 0
    return out.copy(t.o).addScaledVector(t.right, s.side * scale + u * w).addScaledVector(t.up, s.up * scale - v * s.length * scale).addScaledVector(t.back, v * s.bell * scale + wrap)
  }
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3()

  function update(dtRaw: number) {
    const dt = Math.min(dtRaw, MAX_DT)
    spine.updateWorldMatrix(true, false)
    pelvis.updateWorldMatrix(true, false)
    neck.updateWorldMatrix(true, false)
    armL.updateWorldMatrix(true, false)
    armR.updateWorldMatrix(true, false)
    model.matrixWorld.decompose(t.pos, t.q, t.s)
    const scale = t.s.x
    spine.matrixWorld.decompose(t.sp, t.sq, t.s)
    t.back.copy(backLocal).applyQuaternion(t.sq)
    t.l.setFromMatrixPosition(armL.matrixWorld)
    t.r.setFromMatrixPosition(armR.matrixWorld)
    t.up.set(0, 1, 0).applyQuaternion(t.q)
    // Anchor: between the shoulders (cape) or the nape (scarf), on the surface of the back.
    if (cape) t.o.copy(t.l).add(t.r).multiplyScalar(0.5)
    else t.o.setFromMatrixPosition(neck.matrixWorld)
    // The back plane leans along the line from the anchor to the small of the back (see hairSpring).
    t.want.setFromMatrixPosition(pelvis.matrixWorld).sub(t.o).normalize()
    t.back.addScaledVector(t.want, -t.back.dot(t.want)).normalize()
    t.right.copy(t.r).sub(t.l)
    t.right.addScaledVector(t.back, -t.right.dot(t.back)).normalize()
    t.o.addScaledVector(t.back, BACK * scale)

    const jumped = !ready || t.lastO.distanceToSquared(t.o) > 1
    if (dt > 0 && !jumped) t.vel.copy(t.o).sub(t.lastO).divideScalar(dt)
    else t.vel.set(0, 0, 0)
    t.lastO.copy(t.o)
    // cloth this small only leans a little in a breeze
    windAt(t.o.x, t.o.z, t.wind).multiplyScalar(0.3)
    time = windClock.value
    // how fast the air goes past the kid
    const air = tmp.copy(t.wind).sub(t.vel).length()
    speed += (t.vel.length() - speed) * Math.min(1, dt * 6)

    for (const s of strips) {
      const seg = (s.length * scale) / (s.rows - 1)
      for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
        const i = (s.base + r * s.cols + c) * 3
        if (r === 0 || jumped) {
          rest(s, r, c, scale, tmp)
          p[i] = tmp.x; p[i + 1] = tmp.y; p[i + 2] = tmp.z
          if (jumped) { prev[i] = tmp.x; prev[i + 1] = tmp.y; prev[i + 2] = tmp.z }
          continue
        }
        if (dt <= 0) continue
        const vx = (p[i] - prev[i]) / dt, vy = (p[i + 1] - prev[i + 1]) / dt, vz = (p[i + 2] - prev[i + 2]) / dt
        const v = r / (s.rows - 1)
        // flutter: a wave running down the cloth, stronger with more air and towards the hem
        const fl = Math.sin(time * 15 + s.phase - r * 1.25 + c * 0.8) * Math.min(air, 12) * 1.5 * v + Math.sin(time * 2.3 + s.phase + c) * 0.6 * v
        const ax = DRAG * (t.wind.x - vx) + t.back.x * fl
        const ay = DRAG * 0.35 * (t.wind.y - vy) - GRAVITY + t.back.y * fl
        const az = DRAG * (t.wind.z - vz) + t.back.z * fl
        prev[i] = p[i]; prev[i + 1] = p[i + 1]; prev[i + 2] = p[i + 2]
        p[i] += vx * dt * 0.985 + ax * dt * dt
        p[i + 1] += vy * dt * 0.985 + ay * dt * dt
        p[i + 2] += vz * dt * 0.985 + az * dt * dt
      }
      if (dt <= 0 || jumped) continue
      for (let it = 0; it < ITER; it++) {
        for (let r = 1; r < s.rows; r++) {
          const wRow = (THREE.MathUtils.lerp(s.top, s.hem, r / (s.rows - 1)) * scale) / (s.cols - 1)
          for (let c = 0; c < s.cols; c++) {
            const i = (s.base + r * s.cols + c) * 3
            // hang from the point above (which only moves if it isn't pinned)
            const j = i - s.cols * 3
            link(i, j, seg, r === 1 ? 1 : 0.5)
            if (c) link(i, i - 3, wRow, 0.5)
            // stay behind the back
            const d = (p[i] - t.o.x) * t.back.x + (p[i + 1] - t.o.y) * t.back.y + (p[i + 2] - t.o.z) * t.back.z
            const min = 0.006 * scale
            if (d < min) { p[i] += t.back.x * (min - d); p[i + 1] += t.back.y * (min - d); p[i + 2] += t.back.z * (min - d) }
          }
        }
      }
    }
    ready = true
    geo.attributes.position.needsUpdate = true
    geo.computeVertexNormals()

    // Ribbon trail from the middle of the first strip's hem.
    const s = strips[0]
    const a = (s.base + (s.rows - 1) * s.cols) * 3, b = a + (s.cols - 1) * 3
    tmp.set((p[a] + p[b]) / 2, (p[a + 1] + p[b + 1]) / 2, (p[a + 2] + p[b + 2]) / 2)
    // a ribbon of a steady width, lying the way the hem lies
    tmp2.set(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]).normalize().multiplyScalar((cape ? 0.16 : 0.07) * scale)
    const want = THREE.MathUtils.smoothstep(speed, 4.2, 7.5)
    trailAmount += (want - trailAmount) * Math.min(1, dt * 4)
    if (jumped) hist.length = 0
    if (!hist.length || hist[0].c.distanceToSquared(tmp) > 0.0064) {
      const h = hist.length >= TRAIL ? hist.pop()! : { c: new THREE.Vector3(), e: new THREE.Vector3(), t: 0 }
      h.c.copy(tmp); h.e.copy(tmp2); h.t = performance.now() / 1000
      hist.unshift(h)
    }
    trail.visible = trailAmount > 0.02 && hist.length > 2
    if (trail.visible) {
      const now = performance.now() / 1000
      for (let i = 0; i < TRAIL; i++) {
        const h = hist[Math.min(i, hist.length - 1)]
        const k = i / (TRAIL - 1)
        // the newest sample rides on the hem itself so there is no gap
        const c = i === 0 ? tmp : h.c, e = i === 0 ? tmp2 : h.e
        const w = 1 - k * 0.8
        tPos.set([c.x - e.x * w, c.y - e.y * w, c.z - e.z * w, c.x + e.x * w, c.y + e.y * w, c.z + e.z * w], i * 6)
        const al = i >= hist.length ? 0 : Math.pow(1 - k, 1.6) * Math.max(0, 1 - (now - h.t) / 0.7) * trailAmount * 0.6
        for (let n = 0; n < 2; n++) tCol.set([trailColor.r, trailColor.g, trailColor.b, al], (i * 2 + n) * 4)
      }
      tGeo.attributes.position.needsUpdate = true
      tGeo.attributes.color.needsUpdate = true
    }
  }

  /** Pull point i towards being `len` from point j; `share` of the correction goes to i (1 = j is fixed). */
  function link(i: number, j: number, len: number, share: number) {
    const dx = p[i] - p[j], dy = p[i + 1] - p[j + 1], dz = p[i + 2] - p[j + 2]
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6
    const k = (d - len) / d
    p[i] -= dx * k * share; p[i + 1] -= dy * k * share; p[i + 2] -= dz * k * share
    if (share < 1) { p[j] += dx * k * (1 - share); p[j + 1] += dy * k * (1 - share); p[j + 2] += dz * k * (1 - share) }
  }

  function dispose() {
    live--
    mesh.removeFromParent()
    trail.removeFromParent()
    for (const f of fixed) { f.removeFromParent(); f.geometry.dispose() }
    geo.dispose(); mat.dispose(); solid.dispose(); tGeo.dispose(); (trail.material as THREE.Material).dispose()
  }
  return { update, dispose }
}
