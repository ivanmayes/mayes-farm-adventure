import * as THREE from 'three'
import { createHairSpring, createSkirtSway } from './hairSpring'
import { createBlink } from './blink'
import { createWearable, prepareWearables, type WearableFx } from './wearable'
import type { Wearable } from './cosmetics'
import { tickOutfits } from './outfit'
import { createHeadwear, type Headwear, type HeadwearFx } from './headwear'

/**
 * Everything on a character that moves by itself: swinging hair, blinking, the swaying skirt, and the cape
 * or scarf they have on. Create it once per model, while the model is in its rest pose; call update(dt)
 * every frame after the animation mixer and after the model has been placed in the world.
 */
export function createCharacterFx(model: THREE.Object3D, character = '') {
  const hair = createHairSpring(model)
  const blink = createBlink(model)
  const skirt = createSkirtSway(model)
  prepareWearables(model)
  let worn: Wearable | null = null
  let wearable: WearableFx = createWearable(model, null)
  let hat: Headwear | null = null
  let headwear: HeadwearFx = createHeadwear(model, character, null)
  return {
    hair,
    blink,
    /** Put on a scarf or cape (null takes it off). */
    wear(item: Wearable | null) {
      if (item?.id === worn?.id) return
      wearable.dispose()
      worn = item
      wearable = createWearable(model, item)
    },
    /** Put something on the head (null takes it off). */
    wearHead(item: Headwear | null) {
      if (item?.id === hat?.id) return
      headwear.dispose()
      hat = item
      headwear = createHeadwear(model, character, item)
    },
    update(dt: number) {
      hair.update(dt)
      blink.update(dt)
      skirt.update(dt)
      wearable.update(dt)
      headwear.update(dt)
      tickOutfits(dt)
    },
    dispose() {
      wearable.dispose()
      worn = null
      wearable = createWearable(model, null)
      headwear.dispose()
      hat = null
      headwear = createHeadwear(model, character, null)
    },
  }
}
