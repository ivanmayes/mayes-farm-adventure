/**
 * The mini games, registered with the activity framework (activities.ts).
 * Each game lives in its own file under src/games/<game>/ and exports a
 * register function; add it to the list here.
 */
import type { Heightmap } from '../terrain/heightmap'
import { registerFlipChallenge } from './trampoline/flipChallenge'
import { registerAssistSign } from './trampoline/assist'
import { registerTrickStreak } from './trampoline/trickStreak'
import { registerSkyStars } from './trampoline/skyStars'
import { registerCopyMe } from './trampoline/copyMe'
import { registerDroneGames } from './drone/droneGames'
import { registerRockGames } from './rocks'

export function registerCatalog(hm: Heightmap): () => void {
  const offs = [registerFlipChallenge(hm), registerAssistSign(), registerTrickStreak(), registerSkyStars(hm), registerCopyMe(), registerDroneGames(hm), registerRockGames(hm)]
  return () => offs.forEach((off) => off())
}
