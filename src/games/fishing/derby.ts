/**
 * The fishing spot's interactables and the "Pond derby": take the rod at the
 * rack, pick Helper / Normal / Pro at the sign, or start a 3 minute derby where
 * every fish landed scores its length in inches (boots and turtles score 0).
 */
import type { Heightmap } from '../../terrain/heightmap'
import { registerInteractable } from '../interact'
import { activeRun, addPoints, registerActivity, setMission, setStatus, shout } from '../activities'
import { juice } from '../fx'
import { onGameEvent } from '../events'
import { sfx } from '../../audio/sfx'
import { DERBY_START, POND_SPOTS } from '../../world/fishingSpot'
import { MODES, derbyInches, speciesById } from './species'
import { DERBY_ID, FISHING_CONTROLS, FISHING_DIFFICULTY, cycleFishingMode, endLine, fishing, fishingMode, putRodBack, rodHeld, takeRod } from './fishing'

export { DERBY_ID }
export const DERBY_SECONDS = 180

export function registerFishing(hm: Heightmap): () => void {
  fishing.hm = hm
  const offs = [
    ...POND_SPOTS.flatMap((spot) => [
      registerInteractable({
        id: `fishing:rack:${spot.pond}`, x: spot.rack.x, z: spot.rack.z, radius: 1.5,
        label: () => (activeRun()?.spec.id === DERBY_ID ? null : rodHeld() ? 'put the rod back' : 'take a fishing rod'),
        use: () => (rodHeld() ? putRodBack() : takeRod(spot.pond)),
      }),
      registerInteractable({
        id: `fishing:mode:${spot.pond}`, x: spot.sign.x, z: spot.sign.z, radius: 1.4,
        label: () => `fishing: ${MODES[fishingMode()].name} (change)`,
        use: () => {
          const m = cycleFishingMode()
          shout(`${MODES[m].name}${m === 'helper' ? ': hooks for you, never snaps' : m === 'pro' ? ': quick hooks, thin line' : ''}`)
          sfx.tick()
        },
      }),
    ]),
    registerDerby(),
  ]
  return () => offs.forEach((off) => off())
}

function registerDerby(): () => void {
  let offCatch: (() => void) | null = null
  let gaveRod = false
  let fish = 0
  let overtime = false
  // The round's side goal, on the mission chip: three of anything on Helper, two bass otherwise.
  let mission = { text: '', species: '', done: 0, total: 0 }
  return registerActivity({
    id: DERBY_ID,
    name: 'Pond derby',
    blurb: 'Most inches of fish in 3 minutes',
    place: 'fishing',
    start: DERBY_START,
    leaveRadius: 40,
    scoring: 'points',
    units: 'in',
    duration: DERBY_SECONDS,
    difficulty: FISHING_DIFFICULTY,
    goal: 'Land as many inches of fish as you can before the clock runs out',
    rules: [
      'Every fish scores its length in inches',
      'Boots and turtles score nothing',
      'Walk out on the dock and cast into the pond',
      'A fish on the line when time runs out still counts: the clock waits while you land it',
    ],
    controls: FISHING_CONTROLS,
    // Overtime: a fish on the line at the buzzer holds the clock until it's landed or lost.
    onTick: (run) => {
      // The rod comes out at Go, not during the countdown (shared rule, see check:games).
      if (!rodHeld()) takeRod()
      const s = fishing.session
      if ((s.state === 'bite' || s.state === 'fight') && run.elapsed >= DERBY_SECONDS - 0.05) {
        if (!overtime) { overtime = true; setStatus('Overtime: land it!') }
        run.elapsed = DERBY_SECONDS - 0.05
      }
    },
    onStart: () => {
      overtime = false
      gaveRod = !rodHeld()
      fish = 0
      mission = fishingMode() === 'helper'
        ? { text: 'Catch 3 fish', species: '', done: 0, total: 3 }
        : { text: 'Catch 2 bass', species: 'bass', done: 0, total: 2 }
      setMission(mission)
      setStatus(`Mode: ${MODES[fishingMode()].name}`)
      offCatch = onGameEvent('fishing:catch', (e) => {
        const n = derbyInches(speciesById(e.species), e.length)
        if (n > 0) fish++
        if (n > 0 && mission.done < mission.total && (!mission.species || e.species === mission.species)) {
          mission = { ...mission, done: mission.done + 1 }
          setMission(mission)
          if (mission.done === mission.total) { juice.praise('Mission done!', 0.7, '#9be07a'); sfx.sting(1) }
        }
        addPoints(n, n > 0 ? `+${n} in` : 'No points for that!')
        setStatus(`${fish} fish · Mode: ${MODES[fishingMode()].name}`)
      })
    },
    onEnd: (_run, result) => {
      offCatch?.()
      offCatch = null
      setMission(null)
      const s = fishing.session
      endLine(s.lineOut && s.state !== 'landed' && result ? 'timeUp' : undefined)
      if (gaveRod) putRodBack()
      gaveRod = false
    },
  })
}
