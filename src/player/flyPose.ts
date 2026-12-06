import * as THREE from 'three'

/**
 * Procedural flying poses, layered on top of the hover clip after the mixer runs.
 *
 *   forward   Superman: body flat, right arm reaching ahead, left arm along the side, legs trailing
 *   up        upright, right fist overhead, legs hanging
 *   down      knees drawn up, arms out for balance
 *   sideways  the body banks into the direction of travel (and into turns)
 *
 * Limbs are aimed in model space (forward +z, up +y), so the code doesn't depend on each
 * bone's local axes. Weights come from the velocity in the character's own frame.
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
  neck: { bone: 'neck_01', child: 'Head' },
}
type Pose = Record<keyof typeof LIMBS, [number, number, number]>

// Directions in the body's frame: +y head, +z chest, +x the character's left.
const HOVER: Pose = {
  upperarmR: [-0.75, -0.65, 0.1], lowerarmR: [-0.6, -0.75, 0.25],
  upperarmL: [0.75, -0.65, 0.1], lowerarmL: [0.6, -0.75, 0.25],
  thighR: [-0.12, -1, 0.1], calfR: [-0.08, -1, -0.15],
  thighL: [0.12, -1, 0.05], calfL: [0.08, -1, -0.2],
  neck: [0, 1, 0.1],
}
const FORWARD: Pose = {
  upperarmR: [-0.12, 1, 0.12], lowerarmR: [-0.05, 1, 0.1],
  upperarmL: [0.22, -1, -0.12], lowerarmL: [0.12, -1, 0.05],
  thighR: [-0.06, -1, -0.04], calfR: [-0.03, -1, -0.12],
  thighL: [0.06, -1, 0.02], calfL: [0.03, -1, -0.02],
  neck: [0, 0.55, 0.85],
}
const UP: Pose = {
  upperarmR: [-0.15, 1, 0.08], lowerarmR: [-0.05, 1, 0.05],
  upperarmL: [0.3, -1, 0], lowerarmL: [0.15, -1, 0.12],
  thighR: [-0.06, -1, 0], calfR: [-0.04, -1, -0.08],
  thighL: [0.06, -1, 0.06], calfL: [0.04, -1, -0.1],
  neck: [0, 1, 0.3],
}
const DOWN: Pose = {
  upperarmR: [-1, 0.15, 0.1], lowerarmR: [-1, 0.3, 0.2],
  upperarmL: [1, 0.15, 0.1], lowerarmL: [1, 0.3, 0.2],
  thighR: [-0.2, -0.45, 0.9], calfR: [-0.1, -1, 0.1],
  thighL: [0.2, -0.6, 0.8], calfL: [0.1, -1, 0],
  neck: [0, 0.8, 0.6],
}
const SIDE: Pose = {
  upperarmR: [-1, -0.2, 0.05], lowerarmR: [-1, -0.05, 0.15],
  upperarmL: [1, -0.2, 0.05], lowerarmL: [1, -0.05, 0.15],
  thighR: [-0.15, -1, 0], calfR: [-0.1, -1, -0.15],
  thighL: [0.15, -1, 0], calfL: [0.1, -1, -0.15],
  neck: [0, 1, 0.15],
}

/** Hip height in model units: the body pitches and banks around the hips, not the feet. */
const HIP = 0.95

export type FlyInput = {
  flying: boolean
  /** Velocity in the character's frame: x left, y up, z forward (m/s). */
  local: THREE.Vector3
  /** Turn rate of the character (rad/s), for banking into turns. */
  yawRate: number
}

/** Eases `cur` toward `target` at `rate` per second, frame-rate independent. */
export const smooth = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-dt * rate))

export function createFlyPose(model: THREE.Object3D) {
  const bones = new Map<string, THREE.Bone>()
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone)
  })
  const limbs = Object.entries(LIMBS)
    .map(([key, l]) => ({ key: key as keyof Pose, bone: bones.get(l.bone), child: bones.get(l.child) }))
    .filter((l): l is { key: keyof Pose; bone: THREE.Bone; child: THREE.Bone } => !!l.bone && !!l.child)

  const st = { weight: 0, pitch: 0, roll: 0, fwd: 0, up: 0, down: 0, side: 0 }
  const v = {
    a: new THREE.Vector3(), b: new THREE.Vector3(), cur: new THREE.Vector3(), want: new THREE.Vector3(),
    q: new THREE.Quaternion(), qw: new THREE.Quaternion(), qp: new THREE.Quaternion(), qm: new THREE.Quaternion(),
    e: new THREE.Euler(0, 0, 0, 'YXZ'),
  }

  return {
    get state() {
      return { weight: st.weight, pitch: st.pitch, roll: st.roll, forward: st.fwd, up: st.up, down: st.down, side: st.side }
    },
    /** Call after mixer.update and after the model's parent has been placed. */
    update(dt: number, inp: FlyInput) {
      const { local } = inp
      const fly = inp.flying ? 1 : 0
      st.weight = smooth(st.weight, fly, inp.flying ? 6 : 10, dt)
      const fwd = fly * THREE.MathUtils.clamp((local.z - 1) / 9, 0, 1)
      const back = fly * THREE.MathUtils.clamp(-local.z / 8, 0, 1)
      const up = fly * THREE.MathUtils.clamp(local.y / 6, 0, 1)
      const down = fly * THREE.MathUtils.clamp(-local.y / 6, 0, 1)
      const side = fly * THREE.MathUtils.clamp(local.x / 8 + inp.yawRate * 0.12, -1, 1)
      st.fwd = smooth(st.fwd, fwd, 4, dt)
      st.up = smooth(st.up, up, 5, dt)
      st.down = smooth(st.down, down, 5, dt)
      st.side = smooth(st.side, side, 5, dt)

      // Body: pitch forward to lie flat at speed (more when diving), lean back when climbing
      // straight up or flying backwards, and bank into sideways motion and turns.
      const pitchT = st.fwd * (1.3 + 0.2 * st.down - 0.45 * st.up) - 0.12 * st.up * (1 - st.fwd) + 0.1 * st.down * (1 - st.fwd) - 0.3 * back
      const rollT = -st.side * (0.5 + 0.25 * st.fwd)
      st.pitch = smooth(st.pitch, pitchT * st.weight, 6, dt)
      st.roll = smooth(st.roll, rollT * st.weight, 6, dt)
      v.e.set(st.pitch, 0, st.roll, 'YXZ')
      model.quaternion.setFromEuler(v.e)
      // Keep the hips where they are while the body rotates around them.
      v.a.set(0, HIP, 0).applyQuaternion(model.quaternion)
      model.position.set(-v.a.x, HIP - v.a.y, -v.a.z)
      if (st.weight < 0.01) return

      // Limbs: blend the pose directions by weight, then aim each bone at its direction.
      const sideAbs = Math.abs(st.side)
      const wHover = Math.max(0, 1 - st.fwd - st.up * (1 - st.fwd) - st.down * (1 - st.fwd) - sideAbs * 0.6)
      model.updateMatrixWorld(true)
      // Body frame in world space (without the model's pitch/roll, since the poses already
      // describe the body itself): the model's world rotation.
      model.getWorldQuaternion(v.qm)
      for (const l of limbs) {
        const d = v.want.set(0, 0, 0)
        const add = (p: Pose, w: number) => {
          if (w <= 0) return
          const [x, y, z] = p[l.key]
          v.b.set(x, y, z).normalize().multiplyScalar(w)
          d.add(v.b)
        }
        add(HOVER, wHover)
        add(FORWARD, st.fwd)
        add(UP, st.up * (1 - st.fwd))
        add(DOWN, st.down * (1 - st.fwd * 0.6))
        add(SIDE, sideAbs * 0.6 * (1 - st.fwd))
        if (d.lengthSq() < 1e-6) continue
        d.normalize().applyQuaternion(v.qm)

        // Current world direction of the bone.
        l.bone.getWorldPosition(v.a)
        l.child.getWorldPosition(v.cur)
        v.cur.sub(v.a).normalize()
        // Partial aim by the fly weight, then rotate the bone's world rotation by it.
        v.q.setFromUnitVectors(v.cur, d)
        v.q.slerp(v.qp.identity(), 1 - st.weight)
        l.bone.getWorldQuaternion(v.qw)
        v.qw.premultiply(v.q)
        const parent = l.bone.parent!
        parent.getWorldQuaternion(v.qp)
        l.bone.quaternion.copy(v.qp.invert().multiply(v.qw))
        l.bone.updateMatrixWorld(true)
      }
    },
  }
}
