import * as THREE from 'three'
import { windAt, windClock } from './wind'

/**
 * Long hair that swings. Characters whose GLB has the bones hair_01, hair_02, hair_03, hair_end
 * (a chain under Head, see scripts/blender/kids/hairbones.mjs) get a small rope simulation: three
 * points that want to hang where the hair hangs in the rest pose, lag behind the head, and can
 * swing away from the back but never through it. Characters without those bones: update() is a no-op.
 * Call update(dt) after the animation mixer and after the model has been placed in the world.
 */
const STIFF = [90, 60, 45] // pull back to the hanging shape (1/s^2), softer towards the tips
const DAMP = 4.5 // 1/s
const MAX_DT = 1 / 30
const WIND_PULL = 0.9 // how much the wind's speed (m/s) pushes each point (1/s), times the point's number
const FLUTTER = 0.5
const MARGIN = 0.012 // keep the hair this far (m) behind the back plane

export function createHairSpring(model: THREE.Object3D) {
  const names = ['hair_01', 'hair_02', 'hair_03', 'hair_end']
  const bones = names.map((n) => model.getObjectByName(n))
  const spine0 = model.getObjectByName('spine_03')
  const pelvis0 = model.getObjectByName('pelvis')
  if (bones.some((b) => !b) || !spine0 || !pelvis0) return { update: (_dt: number) => {}, reset: () => {} }
  const b = bones as THREE.Object3D[]
  const spine: THREE.Object3D = spine0
  const pelvis: THREE.Object3D = pelvis0

  model.updateWorldMatrix(true, true)
  const rootInv = new THREE.Matrix4().copy(model.matrixWorld).invert()
  const rootQ = new THREE.Quaternion()
  const rootS = new THREE.Vector3()
  model.matrixWorld.decompose(new THREE.Vector3(), rootQ, rootS)
  // Rest shape in the model's own frame.
  const restLocalQ = b.slice(0, 3).map((x) => x.quaternion.clone())
  const restP = b.map((x) => x.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv))
  const restOff = restP.map((p) => p.clone().sub(restP[0]))
  const len = restOff.map((_, k) => (k === 0 ? 0 : restP[k].distanceTo(restP[k - 1])))
  // The back: a plane through the nape that tilts with the chest. No point may go in front of it.
  const spineQ0 = spine.getWorldQuaternion(new THREE.Quaternion())
  const spineP0 = spine.getWorldPosition(new THREE.Vector3())
  const backWorld0 = new THREE.Vector3(0, 0, -1).applyQuaternion(rootQ)
  const backLocal = backWorld0.clone().applyQuaternion(spineQ0.clone().invert())
  const depth = b.map((x) => x.getWorldPosition(new THREE.Vector3()).sub(spineP0).dot(backWorld0) / rootS.x)

  const p = restP.map(() => new THREE.Vector3())
  const v = restP.map(() => new THREE.Vector3())
  let ready = false
  const headV = new THREE.Vector3(), wind = new THREE.Vector3()
  const t = {
    a: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), pos: new THREE.Vector3(), target: new THREE.Vector3(), pred: new THREE.Vector3(),
    back: new THREE.Vector3(), sp: new THREE.Vector3(), sq: new THREE.Quaternion(), cur: new THREE.Vector3(), want: new THREE.Vector3(),
    qd: new THREE.Quaternion(), bw: new THREE.Quaternion(), pw: new THREE.Quaternion(), child: new THREE.Vector3(),
  }

  function update(dtRaw: number) {
    const dt = Math.min(dtRaw, MAX_DT)
    for (let k = 0; k < 3; k++) b[k].quaternion.copy(restLocalQ[k])
    b[0].parent!.updateWorldMatrix(true, false)
    spine.updateWorldMatrix(true, false)
    for (const x of b) x.updateWorldMatrix(false, false)
    model.matrixWorld.decompose(t.pos, t.q, t.s)
    const scale = t.s.x
    t.a.setFromMatrixPosition(b[0].matrixWorld)
    spine.matrixWorld.decompose(t.sp, t.sq, t.s)
    t.back.copy(backLocal).applyQuaternion(t.sq)
    // Tilt the plane to the line from the nape down to the small of the back, which is what the
    // back really does; the chest bone alone bows much further in a sprint.
    pelvis.updateWorldMatrix(true, false)
    t.want.setFromMatrixPosition(pelvis.matrixWorld).addScaledVector(t.back, depth[0] * scale).sub(t.a).normalize()
    t.back.addScaledVector(t.want, -t.back.dot(t.want)).normalize()

    const jumped = !ready || p[0].distanceToSquared(t.a) > 1
    // The air: the farm's wind, and how fast the head moves through it (for flutter).
    if (!jumped && dt > 0) headV.copy(t.a).sub(p[0]).divideScalar(dt)
    else headV.set(0, 0, 0)
    windAt(t.a.x, t.a.z, wind)
    const air = Math.min(t.cur.copy(wind).sub(headV).length(), 12)
    const clock = windClock.value
    p[0].copy(t.a)
    for (let k = 1; k < 4; k++) {
      t.target.copy(restOff[k]).multiplyScalar(scale).applyQuaternion(t.q).add(t.a)
      if (jumped || dt <= 0) {
        if (jumped) { p[k].copy(t.target); v[k].set(0, 0, 0) }
        continue
      }
      // spring to the hanging shape, with damping
      v[k].addScaledVector(t.pred.copy(t.target).sub(p[k]), STIFF[k - 1] * dt)
      // lean with the wind, and ripple more the faster the air goes past (most at the tips)
      v[k].addScaledVector(wind, WIND_PULL * k * dt)
      v[k].addScaledVector(t.back, Math.sin(clock * 13 - k * 1.3) * air * FLUTTER * k * dt)
      v[k].multiplyScalar(Math.exp(-DAMP * dt))
      t.pred.copy(p[k]).addScaledVector(v[k], dt)
      // keep the lock's length
      t.cur.copy(t.pred).sub(p[k - 1])
      const l = t.cur.length() || 1
      t.pred.copy(p[k - 1]).addScaledVector(t.cur, (len[k] * scale) / l)
      // stay behind the back
      // (measured from the nape, so a bowed head does not shove the hair out behind)
      const d = t.cur.copy(t.pred).sub(t.a).dot(t.back)
      const min = (depth[k] - depth[0] + MARGIN) * scale
      if (d < min) {
        t.pred.addScaledVector(t.back, min - d)
        t.cur.copy(t.pred).sub(p[k - 1])
        const l2 = t.cur.length() || 1
        t.pred.copy(p[k - 1]).addScaledVector(t.cur, (len[k] * scale) / l2)
      }
      v[k].copy(t.pred).sub(p[k]).divideScalar(dt)
      p[k].copy(t.pred)
    }
    ready = true

    // Aim each bone at the next point.
    for (let k = 0; k < 3; k++) {
      const bone = b[k]
      bone.updateWorldMatrix(false, false)
      t.child.copy(b[k + 1].position).applyMatrix4(bone.matrixWorld)
      t.cur.copy(t.child).sub(p[k]).normalize()
      t.want.copy(p[k + 1]).sub(p[k]).normalize()
      t.qd.setFromUnitVectors(t.cur, t.want)
      bone.matrixWorld.decompose(t.pos, t.bw, t.s)
      bone.parent!.matrixWorld.decompose(t.pos, t.pw, t.s)
      bone.quaternion.copy(t.pw.invert()).multiply(t.qd).multiply(t.bw)
      bone.updateMatrix()
      bone.updateWorldMatrix(false, false)
    }
  }
  return { update, reset: () => { ready = false } }
}

/**
 * A dress skirt that swings like a bell. Characters whose GLB has the bone skirt_sway (under pelvis, carrying
 * part of the hem; see scripts/blender/kids/amirah.mjs) get one lagging point below the hips: the bone hangs
 * towards it, so the hem trails behind when she runs, swings on when she stops, and stays level when the
 * hips tilt. Without the bone: update() is a no-op.
 */
export function createSkirtSway(model: THREE.Object3D) {
  const bone = model.getObjectByName('skirt_sway')
  if (!bone) return { update: (_dt: number) => {} }
  const b: THREE.Object3D = bone
  const LEN = 0.3, K = 70, C = 5, MAX = 0.5
  const p = new THREE.Vector3(), v = new THREE.Vector3()
  const a = new THREE.Vector3(), rq = new THREE.Quaternion(), s = new THREE.Vector3(), down = new THREE.Vector3(), dir = new THREE.Vector3()
  const wnd = new THREE.Vector3(), lastA = new THREE.Vector3()
  const target = new THREE.Vector3(), qd = new THREE.Quaternion(), pq = new THREE.Quaternion(), tp = new THREE.Vector3()
  let ready = false
  return {
    update(dtRaw: number) {
      const dt = Math.min(dtRaw, MAX_DT)
      b.parent!.updateWorldMatrix(true, false)
      model.matrixWorld.decompose(tp, rq, s)
      const len = LEN * s.x
      a.copy(b.position).applyMatrix4(b.parent!.matrixWorld)
      down.set(0, -1, 0).applyQuaternion(rq)
      target.copy(a).addScaledVector(down, len)
      if (!ready || p.distanceToSquared(target) > 1) { p.copy(target); v.set(0, 0, 0); lastA.copy(a); ready = true }
      if (dt > 0) {
        v.addScaledVector(dir.copy(target).sub(p), K * dt).multiplyScalar(Math.exp(-C * dt))
        // a breeze nudges the hem, and it flutters when she runs
        windAt(a.x, a.z, wnd)
        const sp = Math.min(dir.copy(a).sub(lastA).length() / dt, 10)
        v.addScaledVector(wnd, 0.5 * dt)
        v.x += Math.sin(windClock.value * 17) * sp * 0.25 * dt
        v.z += Math.cos(windClock.value * 14.3) * sp * 0.25 * dt
        p.addScaledVector(v, dt)
      }
      lastA.copy(a)
      dir.copy(p).sub(a).normalize()
      // not further than MAX radians from straight down
      const ang = Math.acos(THREE.MathUtils.clamp(dir.dot(down), -1, 1))
      if (ang > MAX) { dir.lerp(down, 1 - MAX / ang).normalize(); p.copy(a).addScaledVector(dir, len); v.multiplyScalar(0.5) }
      qd.setFromUnitVectors(down, dir)
      b.parent!.matrixWorld.decompose(tp, pq, s)
      b.quaternion.copy(pq.invert()).multiply(qd).multiply(rq)
    },
  }
}
