import * as THREE from 'three'

/**
 * The mannequin's clips key every bone's position as well as its rotation, at the mannequin's
 * (adult) bone lengths. A character with its own skeleton (a child's, say) keeps its own bone
 * lengths: drop the position and scale keys, and scale the hips' movement to its leg length.
 * Rotations carry over unchanged because the skeletons share bone names and orientations.
 */
export function retargetClips(clips: THREE.AnimationClip[], mannequinPelvis: THREE.Vector3, model: THREE.Object3D): THREE.AnimationClip[] {
  const pelvis = model.getObjectByName('pelvis')
  const ratio = pelvis ? pelvis.position.length() / mannequinPelvis.length() : 1
  return clips.map((clip) => {
    const tracks: THREE.KeyframeTrack[] = []
    for (const t of clip.tracks) {
      const [node, prop] = t.name.split('.')
      if (prop === 'scale') continue
      if (prop === 'position') {
        if (node !== 'pelvis') continue
        const c = t.clone()
        for (let i = 0; i < c.values.length; i++) c.values[i] *= ratio
        tracks.push(c)
        continue
      }
      tracks.push(t)
    }
    return new THREE.AnimationClip(clip.name, clip.duration, tracks)
  })
}

const cache = new WeakMap<THREE.Object3D, THREE.AnimationClip[]>()

/** The clips to play on `model`: the mannequin's own, or retargeted when the character has its own skeleton. */
export function clipsFor(ownSkeleton: boolean | undefined, mannequin: { scene: THREE.Object3D; animations: THREE.AnimationClip[] }, model: THREE.Object3D) {
  if (!ownSkeleton) return mannequin.animations
  let c = cache.get(model)
  if (!c) {
    const p = mannequin.scene.getObjectByName('pelvis')!.position
    c = retargetClips(mannequin.animations, p, model)
    cache.set(model, c)
  }
  return c
}
