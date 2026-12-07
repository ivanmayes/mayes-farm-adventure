/**
 * Sky stars on Amirah's trampoline: ten stars hang over the mat, from 1.2 m up
 * to 6 m, and they have to be caught in order (only the lit one counts). The top
 * ones need several good pumps in a row and a steer out toward the edge.
 * Finishing early turns the seconds left into bonus points, so a fast run beats
 * a slow one. The scene draws `skyStars.list` (src/scene/Trampoline.tsx).
 */
import type { Heightmap } from '../../terrain/heightmap'
import { registerActivity, addPoints, finishActivity, activeRun, setMeter, setMission } from '../activities'
import { juice, pitchLadder } from '../fx'
import { GOLD } from './juice'
import { TRAMPOLINES, matTop } from '../../world/trampolines'
import { player } from '../../player/motor'
import { sfx } from '../../audio/sfx'
import { STEER_CONTROLS } from './controls'
import { registerGameState } from '../../debug/testHooks'
import { BOUNCE_DIFFICULTY } from './assist'

/** Heights above the mat, metres. */
// Playtest (2026-12-06): with ten stars up to 5.4 m, any order and a 0.9 m reach, everyone
// got all ten in 6-11 s. The top star now needs a near-max bounce (feet ~4.7 m of 5.5).
export const STAR_HEIGHTS = [1.2, 2, 2.8, 3.4, 4, 4.5, 5, 5.4, 5.7, 6]
/** The hips are this far above the feet; a star counts when they pass within reach of it. */
const HIPS = 0.9
const REACH = { across: 0.7, up: 0.4 }
/** How far from the middle of the mat the higher stars hang, metres (the mat's radius is 2.15 m). */
export const STAR_RING = 1.5

const DURATION = 60
/** The mission: all ten in this many seconds. */
export const FAST_STARS = 30
const starLadder = pitchLadder(10)

export interface Star { x: number; y: number; z: number; got: boolean }
/** `next`: the index of the lit star, the only one that can be caught. */
export const skyStars: { list: Star[]; next: number } = { list: [], next: 0 }

/** Catch the lit star if the hips are passing through it. Returns 1 if caught, else 0. */
export function catchStars(x: number, feetY: number, z: number): number {
  const s = skyStars.list[skyStars.next]
  if (!s || Math.hypot(x - s.x, z - s.z) > REACH.across || Math.abs(feetY + HIPS - s.y) > REACH.up) return 0
  s.got = true
  skyStars.next++
  return 1
}

export function registerSkyStars(hm: Heightmap): () => void {
  const t = TRAMPOLINES[0]
  // The stars a player can see, for bots that play like one (tests/dogfood/).
  const offState = registerGameState('skyStars', () => skyStars.list.map((s) => ({ x: +s.x.toFixed(2), y: +s.y.toFixed(2), z: +s.z.toFixed(2), got: s.got })))
  const off = registerActivity({
    difficulty: BOUNCE_DIFFICULTY,
    id: 'sky-stars',
    name: 'Sky stars',
    blurb: 'Catch the ten stars in order, lowest first. Finish fast for bonus points.',
    goal: 'Catch all ten stars. Every second left on the clock is a bonus point.',
    rules: [
      'Only the bright star counts. Catch it and the next one lights up.',
      'The stars climb in a spiral, higher and further out each time.',
      'Steer in the air to get under the bright star.',
      'Jump just before you land, bounce after bounce, to reach the top ones.',
    ],
    place: 'trampoline',
    controls: STEER_CONTROLS,
    start: { x: t.x - 0.5, z: t.z + 5.5, radius: 1.6 },
    scoring: 'points',
    units: 'stars',
    duration: DURATION,
    leaveRadius: 25,
    onStart: () => {
      const top = matTop(hm, t)
      skyStars.next = 0
      starLadder.miss()
      setMeter({ fill: 0, label: `0/${STAR_HEIGHTS.length} stars`, hot: false })
      setMission({ text: `All ten in ${FAST_STARS} s`, done: 0, total: 1 })
      skyStars.list = STAR_HEIGHTS.map((h, i) => {
        // A spiral round the mat, just out of reach from the middle: steer under each one.
        const a = i * 2.4, r = i < 2 ? 0.5 : i < 4 ? 1 : STAR_RING
        return { x: t.x + Math.cos(a) * r, y: top + h, z: t.z + Math.sin(a) * r, got: false }
      })
    },
    onTick: () => {
      const m = player.motor
      if (!m) return
      const n = catchStars(m.pos.x, m.pos.y, m.pos.z)
      if (!n) return
      const star = skyStars.list[skyStars.next - 1]
      const got = skyStars.next
      sfx.pickup()
      sfx.chime(starLadder.next(), got >= 8)
      juice.sparkles(star.x, star.y, star.z, 10 + got, GOLD, 2.2)
      juice.ring(star.x, star.y, star.z, 0.8, GOLD)
      juice.popup(star.x, star.y + 0.6, star.z, `${got}`, got >= 8 ? 'high!' : '', GOLD)
      if (got >= 8) juice.punchFov(2.5)
      setMeter({ fill: got / STAR_HEIGHTS.length, label: `${got}/${STAR_HEIGHTS.length} stars`, hot: got >= 8 })
      const left = skyStars.list.filter((s) => !s.got).length
      addPoints(n, left ? `Star! ${left} to go` : 'All the stars!')
      if (left) return
      const elapsed = activeRun()?.elapsed ?? DURATION
      const bonus = Math.max(0, Math.floor(DURATION - elapsed))
      juice.praise('All the stars!', 0.9, GOLD)
      juice.flash(0.35, GOLD)
      if (elapsed <= FAST_STARS) setMission({ text: `All ten in ${FAST_STARS} s`, done: 1, total: 1 })
      if (bonus) addPoints(bonus, `All ten! +${bonus} time bonus`)
      finishActivity()
    },
    onEnd: () => {
      skyStars.list = []
      skyStars.next = 0
    },
  })
  return () => {
    off()
    offState()
  }
}
