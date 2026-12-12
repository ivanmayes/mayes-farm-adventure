import * as THREE from 'three'
import type { Wearing } from './cosmetics'
import { setAttire } from './attire'
import { setOutfit } from './outfit'

/** Put everything in `w` on a model: scarf or cape and hat through its fx, clothes through the body material. */
export function dress(model: THREE.Object3D, character: string, fx: { wear: (i: Wearing['neck']) => void; wearHead: (i: Wearing['head']) => void }, w: Wearing) {
  fx.wear(w.neck)
  fx.wearHead(w.head)
  setOutfit(model, character, w.colours)
  setAttire(model, character, w.look)
}
