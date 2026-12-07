import * as THREE from 'three'
import { smooth } from './flyPose'

/**
 * On the rock: two-bone IK that puts the hands on their holds and the feet on the wall, layered on
 * top of the idle clip after the mixer runs (like swingPose.ts). Player.tsx places the body (pelvis)
 * from src/games/climbing/climber.ts first; this only bends the arms and legs to reach.
 *
 * Elbows bend down and out, knees out of the wall and to the side, like a climber's frog stance.
 */

type Chain = { root: string; mid: string; end: string }
const CHAINS = {
  armL: { root: 'upperarm_l', mid: 'lowerarm_l', end: 'hand_l' },
  armR: { root: 'upperarm_r', mid: 'lowerarm_r', end: 'hand_r' },
  legL: { root: 'thigh_l', mid: 'calf_l', end: 'foot_l' },
  legR: { root: 'thigh_r', mid: 'calf_r', end: 'foot_r' },
} satisfies Record<string, Chain>
export type LimbKey = keyof typeof CHAINS

export interface ClimbPoseInput {
  /** 0..1: how much the pose is on (it fades in when you grab the wall and out after the top). */
  on: number
  /** World-space targets for each hand and foot. */
  targets: Record<LimbKey, THREE.Vector3>
  /** Out of the wall (horizontal, unit). */
  out: THREE.Vector3
}

export function createClimbPose(model: THREE.Object3D) {
  const bones = new Map<string, THREE.Bone>()
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone)
  })
  const chains = (Object.keys(CHAINS) as LimbKey[]).map((key) => {
    const c = CHAINS[key]
    return { key, root: bones.get(c.root), mid: bones.get(c.mid), end: bones.get(c.end) }
  }).filter((c): c is { key: LimbKey; root: THREE.Bone; mid: THREE.Bone; end: THREE.Bone } => !!c.root && !!c.mid && !!c.end)

  const st = { on: 0 }
  const v = {
    a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(), pole: new THREE.Vector3(),
    elbow: new THREE.Vector3(), cur: new THREE.Vector3(), want: new THREE.Vector3(),
    q: new THREE.Quaternion(), qw: new THREE.Quaternion(), qp: new THREE.Quaternion(), id: new THREE.Quaternion(),
    side: new THREE.Vector3(),
  }

  /** Turn `bone` so the direction to `child` points along `want` (world), by weight w. */
  function aim(bone: THREE.Bone, child: THREE.Bone, want: THREE.Vector3, w: number) {
    bone.getWorldPosition(v.a)
    child.getWorldPosition(v.cur)
    v.cur.sub(v.a).normalize()
    v.q.setFromUnitVectors(v.cur, v.want.copy(want).normalize())
    if (w < 1) v.q.slerp(v.id, 1 - w)
    bone.getWorldQuaternion(v.qw)
    v.qw.premultiply(v.q)
    bone.parent!.getWorldQuaternion(v.qp)
    bone.quaternion.copy(v.qp.invert().multiply(v.qw))
    bone.updateMatrixWorld(true)
  }

  return {
    get on() { return st.on },
    /** Call after mixer.update and after the body has been placed. */
    update(dt: number, inp: ClimbPoseInput) {
      st.on = smooth(st.on, inp.on, 10, dt)
      if (inp.on === 0 && st.on < 0.02) st.on = 0
      if (st.on === 0) return
      model.updateWorldMatrix(true, true)
      for (const ch of chains) {
        const T = inp.targets[ch.key]
        ch.root.getWorldPosition(v.a)
        ch.mid.getWorldPosition(v.b)
        ch.end.getWorldPosition(v.c)
        const l1 = v.a.distanceTo(v.b), l2 = v.b.distanceTo(v.c)
        v.d.copy(T).sub(v.a)
        const dist = THREE.MathUtils.clamp(v.d.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.002)
        v.d.normalize()
        // Elbows: down and a little out from the wall. Knees: out from the wall and to the side.
        const arm = ch.key === 'armL' || ch.key === 'armR'
        v.side.set(inp.out.z, 0, -inp.out.x) // the climber's right when facing the wall
        const sideSign = ch.key === 'armL' || ch.key === 'legL' ? -1 : 1
        if (arm) v.pole.set(0, -1, 0).addScaledVector(inp.out, 0.35).addScaledVector(v.side, 0.5 * sideSign)
        else v.pole.copy(inp.out).addScaledVector(v.side, 0.8 * sideSign).y += 0.2
        v.pole.addScaledVector(v.d, -v.pole.dot(v.d)).normalize()
        const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
        const h = Math.sqrt(Math.max(0, l1 * l1 - along * along))
        v.elbow.copy(v.a).addScaledVector(v.d, along).addScaledVector(v.pole, h)
        aim(ch.root, ch.mid, v.c.copy(v.elbow).sub(v.a), st.on)
        ch.mid.getWorldPosition(v.b)
        aim(ch.mid, ch.end, v.c.copy(T).sub(v.b), st.on)
      }
    },
  }
}
