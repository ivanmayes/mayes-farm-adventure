/**
 * The mini games, registered with the activity framework (activities.ts).
 * Each game lives in its own file under src/games/<game>/ and exports a
 * register function; add it to the list here.
 */
import type { Heightmap } from '../terrain/heightmap'
import { registerFlipChallenge } from './trampoline/flipChallenge'
import { registerAssistSign } from './trampoline/assist'

export function registerCatalog(hm: Heightmap): () => void {
  const offs = [registerFlipChallenge(hm), registerAssistSign()]
  return () => offs.forEach((off) => off())
}
