/**
 * Sky stars on Amirah's trampoline: ten stars hang over the mat, from 1 m up to
 * 5.4 m. Bounce through them all in 60 seconds; the high ones need several good
 * pumps in a row. The scene draws `skyStars.list` (src/scene/Trampoline.tsx).
 */
import type { Heightmap } from '../../terrain/heightmap'
import { registerActivity, addPoints, finishActivity } from '../activities'
import { TRAMPOLINES, matTop } from '../../world/trampolines'
import { player } from '../../player/motor'
import { sfx } from '../../audio/sfx'
import { STEER_CONTROLS } from './controls'
import { registerGameState } from '../../debug/testHooks'

/** Heights above the mat, metres. */
export const STAR_HEIGHTS = [1, 1.6, 2.2, 2.8, 3.3, 3.8, 4.3, 4.7, 5.1, 5.4]
/** The hips are this far above the feet; a star counts when they pass within reach of it. */
const HIPS = 0.9
const REACH = { across: 0.9, up: 0.5 }
/** How far from the middle of the mat the higher stars hang, metres (the mat is 2.15 m across). */
export const STAR_RING = 1.2

export interface Star { x: number; y: number; z: number; got: boolean }
export const skyStars: { list: Star[] } = { list: [] }

/** Collect any stars the hips are passing through. Returns how many were caught. */
export function catchStars(x: number, feetY: number, z: number): number {
  let n = 0
  for (const s of skyStars.list) {
    if (s.got || Math.hypot(x - s.x, z - s.z) > REACH.across || Math.abs(feetY + HIPS - s.y) > REACH.up) continue
    s.got = true
    n++
  }
  return n
}

export function registerSkyStars(hm: Heightmap): () => void {
  const t = TRAMPOLINES[0]
  // The stars a player can see, for bots that play like one (tests/dogfood/).
  const offState = registerGameState('skyStars', () => skyStars.list.map((s) => ({ x: +s.x.toFixed(2), y: +s.y.toFixed(2), z: +s.z.toFixed(2), got: s.got })))
  const off = registerActivity({
    id: 'sky-stars',
    name: 'Sky stars',
    blurb: 'Bounce up through all ten stars in 60 seconds. Steer under each one; jump just before you land to go higher.',
    goal: 'Touch all ten stars before the 60 seconds run out.',
    rules: [
      'The stars float in a spiral above the mat, low ones in the middle, high ones round the edge.',
      'Steer in the air to get under the next one.',
      'Jump just before you land to bounce higher and reach the top stars.',
    ],
    place: 'trampoline',
    controls: STEER_CONTROLS,
    start: { x: t.x - 0.5, z: t.z + 5.5, radius: 1.6 },
    scoring: 'points',
    units: 'stars',
    duration: 60,
    leaveRadius: 25,
    onStart: () => {
      const top = matTop(hm, t)
      skyStars.list = STAR_HEIGHTS.map((h, i) => {
        // A spiral round the mat, just out of reach from the middle: steer under each one.
        const a = i * 2.4, r = i < 2 ? 0.5 : STAR_RING
        return { x: t.x + Math.cos(a) * r, y: top + h, z: t.z + Math.sin(a) * r, got: false }
      })
    },
    onTick: () => {
      const m = player.motor
      if (!m) return
      const n = catchStars(m.pos.x, m.pos.y, m.pos.z)
      if (!n) return
      sfx.pickup()
      const left = skyStars.list.filter((s) => !s.got).length
      addPoints(n, left ? `Star! ${left} to go` : 'All the stars!')
      if (!left) finishActivity()
    },
    onEnd: () => {
      skyStars.list = []
    },
  })
  return () => {
    off()
    offState()
  }
}
