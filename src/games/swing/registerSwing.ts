/**
 * The tree swing: three games behind one start ring (Free swing, Swing Jump,
 * Shoe Kick), with a tab per game on the start card and an Easy / Pro row (X).
 */
import type { Heightmap } from '../../terrain/heightmap'
import { initSwing } from './rider'
import { registerFreeSwing } from './freeSwing'
import { registerSwingJump } from './swingJump'
import { registerShoeKick } from './shoeKick'

export function registerSwing(hm: Heightmap): () => void {
  initSwing(hm)
  const offs = [registerFreeSwing(), registerSwingJump(), registerShoeKick(hm)]
  return () => offs.forEach((off) => off())
}
