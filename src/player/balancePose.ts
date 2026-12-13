import * as THREE from 'three'
import { smooth } from './flyPose'

/**
 * Balancing on a creek stone (src/games/creek), layered on the idle clip after the mixer runs,
 * the same limb-aiming way as swingPose.ts: arms out to the sides like a tightrope walker,
 * the arm on the high side lifting as you lean, and both arms windmilling in big forward
 * circles when you're about to go in. The body itself is tipped about the feet in Player.tsx.
 *
 * Directions are in the body's frame (+y head, +z chest, +x the character's left).
 */

type Limb = { bone: string; child: string }
const LIMBS: Record<string, Limb> = {
  upperarmR: { bone: 'upperarm_r', child: 'lowerarm_r' },
  lowerarmR: { bone: 'lowerarm_r', child: 'hand_r' },
  upperarmL: { bone: 'upperarm_l', child: 'lowerarm_l' },
  lowerarmL: { bone: 'lowerarm_l', child: 'hand_l' },
}
type Key = keyof typeof LIMBS

export type BalancePoseInput = {
  /** 0..1: balancing at all (eases the pose in and out). */
  on: number
  /** -1 leaning left .. 1 leaning right. */
  lean: number
  /** 0..1: windmilling the arms. */
  windmill: number
  /** In the air on a hop: arms swing up a little. */
  air: number
  time: number
}

export function createBalancePose(model: THREE.Object3D) {
  const bones = new Map<string, THREE.Bone>()
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone)
  })
  const limbs = (Object.keys(LIMBS) as Key[])
    .map((key) => ({ key, bone: bones.get(LIMBS[key].bone), child: bones.get(LIMBS[key].child) }))
    .filter((l): l is { key: Key; bone: THREE.Bone; child: THREE.Bone } => !!l.bone && !!l.child)

  const st = { on: 0, lean: 0, wind: 0, air: 0 }
  const v = { a: new THREE.Vector3(), cur: new THREE.Vector3(), want: new THREE.Vector3(), c: new THREE.Vector3(), q: new THREE.Quaternion(), qw: new THREE.Quaternion(), qp: new THREE.Quaternion(), qm: new THREE.Quaternion() }

  /** Where an arm points: out to its side (sign +1 left, -1 right), raised by `up`, windmilling at phase `w`. */
  const armDir = (side: number, up: number, wind: number, phase: number, out: THREE.Vector3) => {
    // Out and a little down, raised as that side goes high.
    out.set(side, -0.15 + up, 0.12).normalize()
    if (wind > 0.01) {
      // Big forward circles: the arm sweeps round in the plane beside the body.
      const c = v.c.set(side * 0.55, Math.cos(phase), Math.sin(phase)).normalize()
      out.lerp(c, wind).normalize()
    }
    return out
  }

  return {
    get state() {
      return { ...st }
    },
    /** Call after mixer.update and after the body has been placed. */
    update(dt: number, inp: BalancePoseInput) {
      st.on = smooth(st.on, inp.on, 8, dt)
      st.lean = smooth(st.lean, inp.lean, 14, dt)
      st.wind = smooth(st.wind, inp.windmill, 10, dt)
      st.air = smooth(st.air, inp.air, 10, dt)
      if (st.on < 0.01) return
      model.updateWorldMatrix(true, true)
      model.getWorldQuaternion(v.qm)
      // Leaning right (+) lifts the left arm (+x) and drops the right; the hop lifts both.
      const lift = st.air * 0.45
      const phase = inp.time * 13
      for (const l of limbs) {
        const left = l.key.endsWith('L')
        const side = left ? 1 : -1
        const up = (left ? st.lean : -st.lean) * 0.7 + lift
        const d = armDir(side, up, st.wind, phase + (left ? 0 : Math.PI * 0.85), v.want)
        // The forearm follows a touch higher, so the hands flick up like a tightrope walker's.
        if (l.key.startsWith('lower')) d.y += 0.12 * (1 - st.wind)
        d.normalize().applyQuaternion(v.qm)
        l.bone.getWorldPosition(v.a)
        l.child.getWorldPosition(v.cur)
        v.cur.sub(v.a).normalize()
        v.q.setFromUnitVectors(v.cur, d)
        v.q.slerp(v.qp.identity(), 1 - st.on)
        l.bone.getWorldQuaternion(v.qw)
        v.qw.premultiply(v.q)
        l.bone.parent!.getWorldQuaternion(v.qp)
        l.bone.quaternion.copy(v.qp.invert().multiply(v.qw))
        l.bone.updateMatrixWorld(true)
      }
    },
  }
}
