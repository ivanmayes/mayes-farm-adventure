import * as THREE from 'three'

/**
 * Blinking. Characters whose GLB has the eyelid bones blink_l and blink_r (scripts/blender/kids/lids.mjs)
 * keep them scaled to nothing, hidden inside the eye, and show them for a moment every few seconds.
 * Characters without the bones: update() does nothing.
 */
const CLOSED = 0.13 // seconds the eyes stay shut
const HIDDEN = 0.001

export function createBlink(model: THREE.Object3D, seed = 1) {
  const lids = ['blink_l', 'blink_r'].map((n) => model.getObjectByName(n)).filter(Boolean) as THREE.Object3D[]
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  let wait = 1.5 + rnd() * 3
  let shut = 0
  let forced = false
  for (const l of lids) l.scale.setScalar(HIDDEN)
  return {
    /** Hold the eyes shut (for screenshots and sleepy poses). */
    hold(on: boolean) {
      forced = on
    },
    update(dt: number) {
      if (!lids.length) return
      if (shut > 0) shut -= dt
      else if ((wait -= dt) <= 0) {
        shut = CLOSED
        // now and then a double blink
        wait = rnd() < 0.15 ? 0.25 : 2.2 + rnd() * 4
      }
      const k = forced || shut > 0 ? 1 : HIDDEN
      for (const l of lids) l.scale.setScalar(k)
    },
  }
}
