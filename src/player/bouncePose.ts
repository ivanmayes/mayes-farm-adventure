import * as THREE from 'three'

/**
 * Procedural trampoline poses, layered on top of the jump clip after the mixer runs
 * (the same limb-aiming approach as flyPose.ts):
 *
 *   tuck     knees pulled to the chest, hands on the shins (a fast somersault)
 *   open     body long, arms reaching up (a slow somersault, spotting the landing)
 *   wobble   arms windmilling for balance after a wobbly landing
 *
 * Directions are in the body's frame (+y head, +z chest, +x the character's left), so
 * they turn with the somersault pivot.
 */

type Limb = { bone: string; child: string }
const LIMBS: Record<string, Limb> = {
  upperarmR: { bone: 'upperarm_r', child: 'lowerarm_r' },
  lowerarmR: { bone: 'lowerarm_r', child: 'hand_r' },
  upperarmL: { bone: 'upperarm_l', child: 'lowerarm_l' },
  lowerarmL: { bone: 'lowerarm_l', child: 'hand_l' },
  thighR: { bone: 'thigh_r', child: 'calf_r' },
  calfR: { bone: 'calf_r', child: 'foot_r' },
  thighL: { bone: 'thigh_l', child: 'calf_l' },
  calfL: { bone: 'calf_l', child: 'foot_l' },
}
type Key = keyof typeof LIMBS
type Pose = Record<Key, [number, number, number]>

const TUCK: Pose = {
  upperarmR: [-0.25, -0.35, 0.9], lowerarmR: [0.2, -0.75, 0.6],
  upperarmL: [0.25, -0.35, 0.9], lowerarmL: [-0.2, -0.75, 0.6],
  thighR: [-0.15, 0.35, 0.92], calfR: [-0.05, -1, -0.15],
  thighL: [0.15, 0.35, 0.92], calfL: [0.05, -1, -0.15],
}
const OPEN: Pose = {
  upperarmR: [-0.3, 1, 0.05], lowerarmR: [-0.15, 1, 0.05],
  upperarmL: [0.3, 1, 0.05], lowerarmL: [0.15, 1, 0.05],
  thighR: [-0.06, -1, 0], calfR: [-0.04, -1, -0.05],
  thighL: [0.06, -1, 0], calfL: [0.04, -1, -0.05],
}
const ARMS_OUT: Pose = {
  upperarmR: [-1, 0.25, 0], lowerarmR: [-0.8, 0.6, 0],
  upperarmL: [1, 0.25, 0], lowerarmL: [0.8, 0.6, 0],
  thighR: [-0.12, -1, 0.05], calfR: [-0.06, -1, -0.1],
  thighL: [0.12, -1, -0.05], calfL: [0.06, -1, -0.1],
}

export type BounceInput = {
  /** 0..1: how tucked (fast somersault). */
  tuck: number
  /** 0..1: open somersault, body long. */
  open: number
  /** 0..1: arms windmilling after a wobbly landing. */
  wobble: number
}

export function createBouncePose(model: THREE.Object3D) {
  const bones = new Map<string, THREE.Bone>()
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone)
  })
  const limbs = (Object.keys(LIMBS) as Key[])
    .map((key) => ({ key, bone: bones.get(LIMBS[key].bone), child: bones.get(LIMBS[key].child) }))
    .filter((l): l is { key: Key; bone: THREE.Bone; child: THREE.Bone } => !!l.bone && !!l.child)

  const st = { tuck: 0, open: 0, wobble: 0, t: 0 }
  const v = { a: new THREE.Vector3(), b: new THREE.Vector3(), cur: new THREE.Vector3(), want: new THREE.Vector3(), q: new THREE.Quaternion(), qw: new THREE.Quaternion(), qp: new THREE.Quaternion(), qm: new THREE.Quaternion() }
  const smooth = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-dt * rate))

  return {
    get state() {
      return { tuck: st.tuck, open: st.open, wobble: st.wobble }
    },
    /** Call after mixer.update and after the pivot has been turned. */
    update(dt: number, inp: BounceInput) {
      st.t += dt
      st.tuck = smooth(st.tuck, inp.tuck, 18, dt)
      st.open = smooth(st.open, inp.open, 10, dt)
      st.wobble = smooth(st.wobble, inp.wobble, 12, dt)
      const weight = Math.min(1, st.tuck + st.open + st.wobble)
      if (weight < 0.01) return
      // Windmill: the arms circle in opposite directions.
      const w = Math.sin(st.t * 14)
      model.updateMatrixWorld(true)
      model.getWorldQuaternion(v.qm)
      for (const l of limbs) {
        const d = v.want.set(0, 0, 0)
        const add = (p: Pose, k: number, wob = 0) => {
          if (k <= 0) return
          const [x, y, z] = p[l.key]
          v.b.set(x, y + wob, z).normalize().multiplyScalar(k)
          d.add(v.b)
        }
        const arm = l.key.startsWith('upperarm') || l.key.startsWith('lowerarm')
        add(TUCK, st.tuck)
        add(OPEN, st.open * (1 - st.tuck))
        add(ARMS_OUT, st.wobble, arm ? (l.key.endsWith('R') ? w : -w) * 0.8 : 0)
        if (d.lengthSq() < 1e-6) continue
        d.normalize().applyQuaternion(v.qm)
        l.bone.getWorldPosition(v.a)
        l.child.getWorldPosition(v.cur)
        v.cur.sub(v.a).normalize()
        v.q.setFromUnitVectors(v.cur, d)
        v.q.slerp(v.qp.identity(), 1 - weight)
        l.bone.getWorldQuaternion(v.qw)
        v.qw.premultiply(v.q)
        l.bone.parent!.getWorldQuaternion(v.qp)
        l.bone.quaternion.copy(v.qp.invert().multiply(v.qw))
        l.bone.updateMatrixWorld(true)
      }
    },
  }
}
