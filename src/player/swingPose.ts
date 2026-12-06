import * as THREE from 'three'
import { smooth } from './flyPose'

/**
 * Sitting on the tree swing, layered on top of the sitting clip after the mixer runs
 * (the same limb-aiming approach as bouncePose.ts): hands up on the two ropes, and
 * the legs pumping, kicked out straight on the swing forward and tucked under the
 * seat on the swing back, as a kid pumps a swing.
 *
 * Directions are in the body's frame (+y head, +z chest, +x the character's left);
 * the body itself is tilted with the ropes in Player.tsx.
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

/** Hands on the ropes beside the head, elbows forward. Legs: thighs forward along the seat. */
const HOLD: Pose = {
  upperarmR: [-0.12, 0.5, 0.55], lowerarmR: [0.02, 1, -0.12],
  upperarmL: [0.12, 0.5, 0.55], lowerarmL: [-0.02, 1, -0.12],
  thighR: [-0.08, -0.05, 1], calfR: [-0.02, -1, -0.25],
  thighL: [0.08, -0.05, 1], calfL: [0.02, -1, -0.25],
}
/** Swinging forward: legs kicked out straight. */
const KICK: Partial<Pose> = {
  thighR: [-0.08, 0.15, 1], calfR: [-0.02, 0.05, 1],
  thighL: [0.08, 0.15, 1], calfL: [0.02, 0.05, 1],
}
/** Swinging back: shins tucked under the seat. */
const TUCK: Partial<Pose> = {
  thighR: [-0.08, -0.25, 1], calfR: [-0.02, -0.75, -0.65],
  thighL: [0.08, -0.25, 1], calfL: [0.02, -0.75, -0.65],
}

export type SwingPoseInput = {
  /** 0..1: on the swing at all. */
  seated: number
  /** -1 (tucked, swinging back) .. 1 (kicked out, swinging forward). */
  kick: number
}

export function createSwingPose(model: THREE.Object3D) {
  const bones = new Map<string, THREE.Bone>()
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone)
  })
  const limbs = (Object.keys(LIMBS) as Key[])
    .map((key) => ({ key, bone: bones.get(LIMBS[key].bone), child: bones.get(LIMBS[key].child) }))
    .filter((l): l is { key: Key; bone: THREE.Bone; child: THREE.Bone } => !!l.bone && !!l.child)

  const st = { seated: 0, kick: 0 }
  const v = { a: new THREE.Vector3(), b: new THREE.Vector3(), cur: new THREE.Vector3(), want: new THREE.Vector3(), q: new THREE.Quaternion(), qw: new THREE.Quaternion(), qp: new THREE.Quaternion(), qm: new THREE.Quaternion() }

  return {
    get state() {
      return { seated: st.seated, kick: st.kick }
    },
    /** Call after mixer.update and after the body has been placed on the seat. */
    update(dt: number, inp: SwingPoseInput) {
      st.seated = inp.seated
      st.kick = smooth(st.kick, inp.kick, 6, dt)
      if (st.seated < 0.01) return
      model.updateWorldMatrix(true, true)
      model.getWorldQuaternion(v.qm)
      const kick = Math.max(0, st.kick), tuck = Math.max(0, -st.kick)
      for (const l of limbs) {
        const d = v.want.set(...HOLD[l.key]).normalize()
        const k = KICK[l.key], t = TUCK[l.key]
        if (k && kick > 0) d.lerp(v.b.set(...k).normalize(), kick)
        if (t && tuck > 0) d.lerp(v.b.set(...t).normalize(), tuck)
        d.normalize().applyQuaternion(v.qm)
        l.bone.getWorldPosition(v.a)
        l.child.getWorldPosition(v.cur)
        v.cur.sub(v.a).normalize()
        v.q.setFromUnitVectors(v.cur, d)
        v.q.slerp(v.qp.identity(), 1 - st.seated)
        l.bone.getWorldQuaternion(v.qw)
        v.qw.premultiply(v.q)
        l.bone.parent!.getWorldQuaternion(v.qp)
        l.bone.quaternion.copy(v.qp.invert().multiply(v.qw))
        l.bone.updateMatrixWorld(true)
      }
    },
  }
}
