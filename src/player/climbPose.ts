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

/** How a hand holds on (src/games/climbing/climber.ts GripKind). */
export type Grip = 'jug' | 'pocket' | 'crimp' | 'ledge' | 'loose' | 'top' | 'rope' | 'open'

/**
 * Per grip: how far the fingers tip over the hold toward the wall (deg; 0 = fingers straight up, palm on
 * the rock), and the curl of each finger joint (deg, knuckle to tip) for index/middle and ring/pinky,
 * and the thumb. `at`: where the fingers go on the hold, metres up and out from its middle (a jug is a
 * lump: the hand cups its top; a ledge: its front edge). A crimp bends hard at the middle joint with the tip flat; a pocket takes two fingers.
 */
const GRIPS: Record<Grip, { tip: number; front: [number, number, number]; back: [number, number, number]; thumb: [number, number]; at?: [number, number] }> = {
  jug: { tip: 45, front: [55, 70, 45], back: [60, 75, 50], thumb: [20, 30], at: [0.13, 0.09] },
  loose: { tip: 40, front: [50, 65, 40], back: [55, 70, 45], thumb: [20, 30], at: [0.12, 0.07] },
  ledge: { tip: 55, front: [35, 45, 25], back: [35, 45, 25], thumb: [5, 10], at: [0.03, 0.12] },
  top: { tip: 60, front: [40, 50, 30], back: [40, 50, 30], thumb: [10, 15], at: [0.04, 0] },
  crimp: { tip: 20, front: [70, 60, -10], back: [70, 60, -5], thumb: [35, 45], at: [0.025, 0.02] },
  pocket: { tip: 10, front: [45, 60, 40], back: [85, 95, 70], thumb: [30, 40], at: [0, -0.01] },
  rope: { tip: 0, front: [80, 90, 70], back: [80, 90, 70], thumb: [35, 45] },
  open: { tip: 15, front: [10, 12, 6], back: [12, 14, 8], thumb: [5, 5] },
}
const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const
const D2R = Math.PI / 180

export interface ClimbPoseInput {
  /** 0..1: how much the pose is on (it fades in when you grab the wall and out after the top). */
  on: number
  /** World-space targets for each hand and foot. */
  targets: Record<LimbKey, THREE.Vector3>
  /** Out of the wall (horizontal, unit). */
  out: THREE.Vector3
  /** How each hand holds on; leave out for the plain reach (no wrist or finger pose). */
  grip?: { l: Grip; r: Grip }
  /** Toes on a foothold: the foot points into the rock. */
  footOn?: { l: boolean; r: boolean }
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

  // Hands: wrist, the base of the middle finger (finger direction), index and pinky knuckles (across the
  // palm) and the finger and thumb joints. Feet: ankle and ball.
  const hand = (side: 'l' | 'r') => ({
    side,
    wrist: bones.get(`hand_${side}`),
    mid: bones.get(`middle_01_${side}`),
    index: bones.get(`index_01_${side}`),
    pinky: bones.get(`pinky_01_${side}`),
    fingers: FINGERS.map((f) => [1, 2, 3].map((j) => bones.get(`${f}_0${j}_${side}`)).filter((b): b is THREE.Bone => !!b)),
    thumb: [2, 3].map((j) => bones.get(`thumb_0${j}_${side}`)).filter((b): b is THREE.Bone => !!b),
    /** +1 or -1: which way round index x finger gives the palm side (found from the bind pose). */
    palmSign: 0,
    curl: 0,
  })
  const hands = { l: hand('l'), r: hand('r') }
  const feet = { l: { ankle: bones.get('foot_l'), ball: bones.get('ball_l') }, r: { ankle: bones.get('foot_r'), ball: bones.get('ball_r') } }
  const gripSmooth = { l: { tip: 0, f: [0, 0, 0], b: [0, 0, 0], t: [0, 0] }, r: { tip: 0, f: [0, 0, 0], b: [0, 0, 0], t: [0, 0] } }

  const st = { on: 0 }
  const v = {
    a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(), pole: new THREE.Vector3(),
    elbow: new THREE.Vector3(), cur: new THREE.Vector3(), want: new THREE.Vector3(),
    q: new THREE.Quaternion(), qw: new THREE.Quaternion(), qp: new THREE.Quaternion(), id: new THREE.Quaternion(),
    side: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0),
    f: new THREE.Vector3(), p: new THREE.Vector3(), x: new THREE.Vector3(), wf: new THREE.Vector3(), wp: new THREE.Vector3(),
    m1: new THREE.Matrix4(), m2: new THREE.Matrix4(), r: new THREE.Quaternion(), w: new THREE.Vector3(), t: new THREE.Vector3(),
    tgt: { armL: new THREE.Vector3(), armR: new THREE.Vector3(), legL: new THREE.Vector3(), legR: new THREE.Vector3() } as Record<LimbKey, THREE.Vector3>,
  }

  /** Rotate `bone` in world space by `q` (premultiplied), keeping its parent. */
  function turnWorld(bone: THREE.Bone, q: THREE.Quaternion) {
    bone.getWorldQuaternion(v.qw)
    v.qw.premultiply(q)
    bone.parent!.getWorldQuaternion(v.qp)
    bone.quaternion.copy(v.qp.invert().multiply(v.qw))
    bone.updateMatrixWorld(true)
  }

  /** The hand's finger direction and palm normal (world, unit), from its knuckles. */
  function handFrame(h: ReturnType<typeof hand>, f: THREE.Vector3, p: THREE.Vector3) {
    h.wrist!.getWorldPosition(v.a); h.mid!.getWorldPosition(v.b)
    f.copy(v.b).sub(v.a).normalize()
    h.index!.getWorldPosition(v.c); h.pinky!.getWorldPosition(v.d)
    v.x.copy(v.c).sub(v.d)
    p.crossVectors(v.x, f).normalize().multiplyScalar(h.palmSign || 1)
    return v.a.distanceTo(v.b)
  }

  /** Want: fingers up the wall tipped over the hold by `tip`, palm on the rock (world, unit). */
  function handWant(out: THREE.Vector3, tip: number, side: 'l' | 'r', f: THREE.Vector3, p: THREE.Vector3) {
    const a = tip * D2R
    v.side.set(out.z, 0, -out.x)
    // Hands turn in a little toward the body's middle, like reaching up.
    f.copy(v.up).multiplyScalar(Math.cos(a)).addScaledVector(out, -Math.sin(a)).addScaledVector(v.side, side === 'l' ? 0.18 : -0.18).normalize()
    p.copy(out).multiplyScalar(-Math.cos(a)).addScaledVector(v.up, -Math.sin(a))
    p.addScaledVector(f, -p.dot(f)).normalize()
  }

  // Which side of the hand is the palm: the thumb sits on it, and relaxed fingers curl toward it.
  model.updateWorldMatrix(true, true)
  for (const h of [hands.l, hands.r]) {
    if (!h.wrist || !h.mid || !h.index || !h.pinky) continue
    h.palmSign = 1
    const fd = new THREE.Vector3(), pn = new THREE.Vector3()
    handFrame(h, fd, pn)
    let vote = 0
    const tb = bones.get(`thumb_03_${h.side}`)
    if (tb) { tb.getWorldPosition(v.t); h.wrist.getWorldPosition(v.a); vote += Math.sign(v.t.sub(v.a).dot(pn)) }
    const m3 = bones.get(`middle_03_${h.side}`)
    if (m3) { m3.getWorldPosition(v.t); h.mid.getWorldPosition(v.a); v.t.sub(v.a); vote += 2 * Math.sign(v.t.addScaledVector(fd, -v.t.dot(fd)).dot(pn)) }
    h.palmSign = vote < 0 ? -1 : 1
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
      const grip = inp.grip
      // Hands: the hold is under the palm and fingers, so the wrist goes below and out from it.
      for (const side of ['l', 'r'] as const) {
        const key: LimbKey = side === 'l' ? 'armL' : 'armR'
        const T = v.tgt[key].copy(inp.targets[key])
        const h = hands[side]
        if (grip && h.wrist && h.mid && h.index && h.pinky) {
          const g = GRIPS[grip[side]], sm = gripSmooth[side]
          sm.tip = smooth(sm.tip, g.tip, 14, dt)
          handWant(inp.out, sm.tip, side, v.wf, v.wp)
          const len = handFrame(h, v.f, v.p)
          // The target is 5 cm out from the rock at the hold's middle (climber.ts); move it to where the fingers go.
          if (g.at) T.addScaledVector(v.up, g.at[0]).addScaledVector(inp.out, g.at[1] - 0.05)
          T.addScaledVector(v.wf, -len * 1.1).addScaledVector(v.wp, -0.035)
        }
        const fk: LimbKey = side === 'l' ? 'legL' : 'legR'
        const F = v.tgt[fk].copy(inp.targets[fk])
        const ft = feet[side]
        if (inp.footOn?.[side] && ft.ankle && ft.ball) {
          // Toes on the foothold, heel out and a little up.
          ft.ankle.getWorldPosition(v.a); ft.ball.getWorldPosition(v.b)
          const fl = v.a.distanceTo(v.b)
          F.addScaledVector(inp.out, fl * 0.85).y += fl * 0.25
        }
      }
      for (const ch of chains) {
        const T = v.tgt[ch.key]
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
      // Wrists: turn the hand so the fingers lie over the hold and the palm is on the rock.
      if (grip) {
        for (const side of ['l', 'r'] as const) {
          const h = hands[side], g = GRIPS[grip[side]], sm = gripSmooth[side]
          if (!h.wrist || !h.mid || !h.index || !h.pinky) continue
          handWant(inp.out, sm.tip, side, v.wf, v.wp)
          handFrame(h, v.f, v.p)
          v.x.crossVectors(v.f, v.p)
          v.m1.makeBasis(v.f, v.p, v.x)
          v.w.crossVectors(v.wf, v.wp)
          v.m2.makeBasis(v.wf, v.wp, v.w)
          v.r.setFromRotationMatrix(v.m2.multiply(v.m1.transpose()))
          v.r.slerp(v.id, 1 - st.on)
          turnWorld(h.wrist, v.r)
          // Fingers: curl each joint toward the palm (about the knuckle line).
          for (let k = 0; k < 3; k++) { sm.f[k] = smooth(sm.f[k], g.front[k], 16, dt); sm.b[k] = smooth(sm.b[k], g.back[k], 16, dt) }
          for (let k = 0; k < 2; k++) sm.t[k] = smooth(sm.t[k], g.thumb[k], 16, dt)
          handFrame(h, v.f, v.p)
          v.x.crossVectors(v.f, v.p).normalize()
          h.fingers.forEach((chain, fi) => {
            const ang = fi < 2 ? sm.f : sm.b
            chain.forEach((bone, j) => {
              v.r.setFromAxisAngle(v.x, ang[j] * D2R * st.on)
              turnWorld(bone, v.r)
            })
          })
          // The thumb wraps across the palm (about the finger direction).
          h.thumb.forEach((bone, j) => {
            v.r.setFromAxisAngle(v.f, (side === 'l' ? 1 : -1) * h.palmSign * sm.t[j] * D2R * st.on)
            turnWorld(bone, v.r)
          })
        }
      }
      // Feet on a foothold: toes point into the rock.
      for (const side of ['l', 'r'] as const) {
        const ft = feet[side]
        if (!inp.footOn?.[side] || !ft.ankle || !ft.ball) continue
        aim(ft.ankle, ft.ball, v.c.copy(inp.out).negate().addScaledVector(v.up, -0.2), st.on)
      }
    },
  }
}
