/** Sitting astride a horse or bull: legs down the animal's sides (the player, and other players in the shared farm). */
import * as THREE from 'three'

const STRADDLE = { q: new THREE.Quaternion(), p: new THREE.Quaternion(), r: new THREE.Quaternion(), a: new THREE.Vector3(), b: new THREE.Vector3(), want: new THREE.Vector3() }
/**
 * Point each bone of a pair (left, right) along a direction given in the rider's own
 * frame (x left, y up, z forward; x is mirrored for the right side), by turning it so
 * its first child lands on that line. Works whatever way the bones' own axes point.
 */
export function aimBones(g: THREE.Object3D, bones: readonly [THREE.Object3D | null, THREE.Object3D | null], dir: readonly [number, number, number]) {
  const S = STRADDLE
  g.getWorldQuaternion(S.q)
  bones.forEach((bone, i) => {
    const child = bone?.children[0]
    if (!bone?.parent || !child) return
    bone.updateWorldMatrix(true, true)
    const from = child.getWorldPosition(S.b).sub(bone.getWorldPosition(S.a)).normalize()
    const want = S.want.set(i === 0 ? dir[0] : -dir[0], dir[1], dir[2]).normalize().applyQuaternion(S.q)
    S.r.setFromUnitVectors(from, want)
    bone.parent.getWorldQuaternion(S.p)
    // local = parent^-1 * world rotation * parent
    const local = S.p.clone().invert().multiply(S.r).multiply(S.p)
    bone.quaternion.premultiply(local)
  })
}

/** The rider's thighs and calves, in the straddle pose. */
export const STRADDLE_THIGHS = [0.35, -0.75, 0.55] as const
export const STRADDLE_CALVES = [0.12, -1, -0.2] as const
