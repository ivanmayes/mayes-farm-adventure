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
import { registerTrampolineJuice } from './trampoline/juice'
import { registerMouseHunt } from './animals/mouseHunt'
import { registerBarrelRace } from './animals/barrelRace'
import { registerRodeo } from './animals/rodeo'
import { registerRidgeRings } from './animals/ridgeRings'
import { registerHoneyHunt } from './animals/honeyHunt'
import { registerDroneGames } from './drone/droneGames'
import { registerSwing } from './swing/registerSwing'
import { registerRockGames } from './rocks'
import { registerHayBaleRange } from './range/range'
import { registerFishing } from './fishing/derby'
import { initMole } from './mole/mole'
import { registerWormHunt } from './mole/wormHunt'
import { registerWhack } from './whack/whack'
import { registerRaces } from './race/race'
import { registerBaleDash } from './haying/baleDash'
import { registerEggRaid } from './eggs/eggs'
import { registerClimbing } from './climbing/climbingGames'
import { registerFleaMarket } from './fleamarket/flea'
export function registerCatalog(hm: Heightmap): () => void {
  const offs = [registerFlipChallenge(hm), registerAssistSign(), registerTrickStreak(), registerSkyStars(hm), registerCopyMe(), registerTrampolineJuice(hm),
    registerMouseHunt(hm), registerBarrelRace(hm), registerRodeo(hm), registerRidgeRings(hm), registerHoneyHunt(hm), registerDroneGames(hm), registerSwing(hm), registerRockGames(hm), registerHayBaleRange(hm), initMole(hm), registerWormHunt(hm), registerWhack(hm), registerFishing(hm), registerRaces(hm), registerBaleDash(hm), registerEggRaid(hm), registerClimbing(hm), registerFleaMarket(hm)]
  return () => offs.forEach((off) => off())
}
