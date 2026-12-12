import * as THREE from 'three'

/**
 * Where things are on a character's body, measured once from its rest pose (the pose in the GLB, before
 * any animation): the heights of neck, waist, hips, knees and ankles, where the arms run, and the box
 * round the head (hair included). Clothes (attire.ts) and hats (headwear.ts) are placed from these, so the
 * same shirt or cap fits every kid whatever their size.
 *
 * It also gives the body mesh (named Kid) an `aBody` attribute: each vertex's rest position in the model's
 * own frame (metres, y up, z forward). The clothes shader reads it to know "this is the left knee".
 */
export interface Body {
  neckY: number
  /** Top of the pants. */
  waistY: number
  hipY: number
  kneeY: number
  ankleY: number
  chestY: number
  /** Chest bone depth: in front of this is the front of the body. */
  midZ: number
  /** Neck to pelvis: the unit clothes patterns are sized in. */
  torso: number
  /** Shoulder joint and wrist, on the +x side, in the x/y plane. */
  shoulder: THREE.Vector2
  wrist: THREE.Vector2
  /** How far a thigh is from the middle. */
  legX: number
  /** Head box, hair included: centre and half sizes. */
  head: { centre: THREE.Vector3; rx: number; ry: number; rz: number }
  /** Model-frame-at-the-head-centre, as seen from the Head bone: multiply a hat's matrix by it and hang the hat on the bone. */
  headFrame: THREE.Matrix4
  /** The same for the chest bone (backpacks). */
  chestFrame: THREE.Matrix4
}

const bodies = new WeakMap<THREE.Object3D, Body | null>()

/** Measure a model. Call it while the model is in its rest pose; later calls return the first answer. Null if it lacks the mannequin's bones. */
export function bodyOf(model: THREE.Object3D): Body | null {
  if (bodies.has(model)) return bodies.get(model)!
  const b = measure(model)
  bodies.set(model, b)
  return b
}

function measure(model: THREE.Object3D): Body | null {
  const bone = (n: string) => model.getObjectByName(n)
  const names = ['neck_01', 'pelvis', 'thigh_l', 'calf_l', 'foot_l', 'upperarm_l', 'hand_l', 'spine_03', 'Head']
  const found = names.map(bone)
  if (found.some((o) => !o)) return null
  model.updateWorldMatrix(true, true)
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert()
  const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv)
  const [neck, pelvis, thigh, calf, foot, upperarm, hand, chest, headBone] = (found as THREE.Object3D[]).map(at)
  const torso = neck.distanceTo(pelvis)

  // Rest position of every vertex, in the model's frame.
  const v = new THREE.Vector3()
  const headBox = new THREE.Box3()
  const chin = headBone.y + torso * 0.04
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh
    if (!mesh.isMesh) return
    const pos = mesh.geometry.getAttribute('position')
    if (!pos) return
    const toModel = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld)
    const wantAttr = mesh.name === 'Kid' && !mesh.geometry.getAttribute('aBody')
    const out = wantAttr ? new Float32Array(pos.count * 3) : null
    for (let i = 0; i < pos.count; i++) {
      if (mesh.isSkinnedMesh) mesh.getVertexPosition(i, v)
      else v.fromBufferAttribute(pos, i)
      v.applyMatrix4(toModel)
      if (out) out.set([v.x, v.y, v.z], i * 3)
      if (v.y > chin && Math.abs(v.x) < torso * 0.9) headBox.expandByPoint(v)
    }
    if (out) mesh.geometry.setAttribute('aBody', new THREE.BufferAttribute(out, 3))
  })
  if (headBox.isEmpty()) headBox.setFromCenterAndSize(headBone.clone().setY(headBone.y + torso * 0.35), new THREE.Vector3(torso * 0.6, torso * 0.7, torso * 0.6))
  const centre = headBox.getCenter(new THREE.Vector3())
  const size = headBox.getSize(new THREE.Vector3())
  const rootQ = new THREE.Quaternion(), rootS = new THREE.Vector3(), rootP = new THREE.Vector3()
  model.matrixWorld.decompose(rootP, rootQ, rootS)
  const frame = (boneObj: THREE.Object3D, p: THREE.Vector3) =>
    new THREE.Matrix4().copy(boneObj.matrixWorld).invert().multiply(new THREE.Matrix4().compose(p.clone().applyMatrix4(model.matrixWorld), rootQ, rootS))
  return {
    neckY: neck.y + torso * 0.02,
    waistY: pelvis.y + torso * 0.1,
    hipY: thigh.y,
    kneeY: calf.y,
    ankleY: foot.y + torso * 0.12,
    chestY: chest.y,
    midZ: chest.z,
    torso,
    shoulder: new THREE.Vector2(Math.abs(upperarm.x), upperarm.y),
    wrist: new THREE.Vector2(Math.abs(hand.x), hand.y),
    legX: Math.abs(thigh.x),
    head: { centre, rx: size.x / 2, ry: size.y / 2, rz: size.z / 2 },
    headFrame: frame(bone('Head')!, centre),
    chestFrame: frame(bone('spine_03')!, chest),
  }
}
