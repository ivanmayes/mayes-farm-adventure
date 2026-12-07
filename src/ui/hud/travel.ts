import { world } from '../../world/store'
import type { Place } from '../../world/places'
import { hud, toggleMap } from './hudStore'
import { create } from 'zustand'

/** The fade the screen goes through during fast travel. */
export const useFade = create<{ on: boolean }>(() => ({ on: false }))

const TEST = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test')
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Close the map, fade out, move the player, fade back in. `then` runs once you've landed. */
export function startTravel(p: Place, then?: () => void) {
  toggleMap(false)
  const [x, z, yaw] = p.arrive ?? [p.at[0], p.at[1], 0]
  const go = () => {
    world().travelTo(x, z, yaw)
    hud().toast({ tone: 'info', title: p.name, detail: 'Fast travel' })
    then?.()
  }
  // Tests move instantly so the next advanceTime sees the new spot.
  if (TEST) { go(); return }
  const out = reduced() ? 0 : 320
  useFade.setState({ on: true })
  setTimeout(() => {
    go()
    setTimeout(() => useFade.setState({ on: false }), 180)
  }, out)
}
