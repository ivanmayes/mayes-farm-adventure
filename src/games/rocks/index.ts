/** Rocks at the big pond: piles, help sign and the three games. */
import type { Heightmap } from '../../terrain/heightmap'
import { registerRocks, rocksLayout } from './rocks'
import { registerSkipIt } from './skipIt'
import { registerCans } from './cans'
import { registerSplash } from './splash'

export function registerRockGames(hm: Heightmap): () => void {
  const offRocks = registerRocks(hm)
  const l = rocksLayout()!
  const offs = [registerSkipIt(l), registerCans(l), registerSplash(l)]
  return () => {
    offs.forEach((off) => off())
    offRocks()
  }
}
