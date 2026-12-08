/**
 * The animals you can be. Each has a body (how it moves: src/player/motor.ts BodySpec),
 * a camera, a den on the farm and names for the shared verbs:
 *
 *   Space / A      jump verb   (pounce, flap, leap, buck, stand-up jump, strike)
 *   Shift / LT     fast        (gallop, charge, dive)
 *   C / X          low verb    (stalk, glide slow, walk on, paw, stand up, coil)
 *   Q / pad B      sense       (sniff, sharp eyes)
 *   F / pad Y      back to being you
 *   B / d-pad down the animal picker
 *
 * Pure data, no React, so Node checks can use it.
 */
import { MOVE, type BodySpec, type MoveSpec } from '../player/motor'
import { eagleVelocity } from './eagle'

export type AnimalId = 'fox' | 'eagle' | 'horse' | 'bull' | 'bear' | 'snake'

export interface AnimalSpec {
  id: AnimalId
  name: string
  /** One line for the picker. */
  blurb: string
  body: BodySpec
  /** Camera: look-at height above the feet and the starting distance behind. */
  eye: number
  camDist: number
  /** Ridden: you sit on the herd animal (src/scene/Animals.tsx), so your character shows in the saddle. */
  ride?: 'horse' | 'bull'
  /** What the verbs are called (controls strip, picker). */
  verbs: { jump: string; low: string; fast: string; sense: string }
  /** Its home on the farm (a place id in src/world/places.ts). */
  den: string
}

const move = (m: Partial<MoveSpec>): MoveSpec => ({ ...MOVE, ...m })

/** How fast the horse can turn at a full gallop (rad/s): free play and Easy, and Pro barrel racing. */
export const HORSE_GRIP = { easy: 3.5, pro: 3 }
/** Pro barrel racing rides a heavier horse; set back to easy when the race ends. */
export function setHorseGrip(level: 'easy' | 'pro') {
  ANIMALS.horse.body.move.turnAtSpeed = HORSE_GRIP[level]
}

export const ANIMALS: Record<AnimalId, AnimalSpec> = {
  fox: {
    id: 'fox', name: 'Fox', blurb: 'Quick and low. Pounce on mice in the long grass.', den: 'fox-den',
    eye: 0.55, camDist: 3,
    verbs: { jump: 'pounce', low: 'stalk', fast: 'dash', sense: 'listen' },
    body: {
      id: 'fox', radius: 0.22, halfHeight: 0.08, canFly: false,
      move: move({ walk: 1.4, jog: 5, sprint: 10, crouch: 1.1, jump: 6.2, jumpForward: 3.5, swim: 1.3, swimSprint: 2, wadeDepth: 0.2, swimEnter: 0.45, swimExit: 0.35, swimFloat: 0.32, maxSlopeDeg: 36 }),
    },
  },
  eagle: {
    id: 'eagle', name: 'Eagle', blurb: 'Flap to climb, glide the bluff, dive for speed.', den: 'eagle-nest',
    eye: 0.6, camDist: 4.5,
    verbs: { jump: 'flap', low: 'slow glide', fast: 'dive', sense: 'sharp eyes' },
    body: {
      id: 'eagle', radius: 0.22, halfHeight: 0.05, canFly: false, velocity: eagleVelocity,
      move: move({ walk: 0.9, jog: 2, sprint: 3, crouch: 0.6, jump: 4, swim: 1, swimSprint: 1.5, wadeDepth: 0.15, swimEnter: 0.3, swimExit: 0.2, swimFloat: 0.15 }),
    },
  },
  horse: {
    id: 'horse', name: 'Horse', blurb: 'Ride a horse in the west field. Gallop and jump.', den: 'horse-herd', ride: 'horse',
    eye: 2.2, camDist: 6,
    verbs: { jump: 'jump', low: 'walk on', fast: 'gallop', sense: 'whinny' },
    body: {
      id: 'horse', radius: 0.55, halfHeight: 0.45, canFly: false,
      move: move({ walk: 1.8, jog: 6, sprint: 14, crouch: 1.5, jump: 6.8, jumpForward: 4, turnAtSpeed: HORSE_GRIP.easy, swim: 1.5, swimSprint: 2.4, wadeDepth: 0.7, swimEnter: 1.3, swimExit: 1.05, swimFloat: 1.1 }),
    },
  },
  bull: {
    id: 'bull', name: 'Bull', blurb: 'The middle-pasture bull. Charge, buck, stay on.', den: 'bull-ring', ride: 'bull',
    eye: 2.1, camDist: 6,
    verbs: { jump: 'buck', low: 'paw the ground', fast: 'charge', sense: 'snort' },
    body: {
      id: 'bull', radius: 0.6, halfHeight: 0.35, canFly: false,
      move: move({ walk: 1.5, jog: 4.8, sprint: 11, crouch: 1.2, jump: 5.2, jumpForward: 1.5, turnAtSpeed: 2, swim: 1.3, swimSprint: 2, wadeDepth: 0.7, swimEnter: 1.3, swimExit: 1.05, swimFloat: 1.1 }),
    },
  },
  bear: {
    id: 'bear', name: 'Bear', blurb: 'Big and strong: climbs steep woods, sniffs out honey.', den: 'bear-den',
    eye: 1.3, camDist: 5,
    verbs: { jump: 'jump', low: 'stand up', fast: 'run', sense: 'sniff' },
    body: {
      id: 'bear', radius: 0.5, halfHeight: 0.25, canFly: false,
      // Steeper than you can walk, but the bluff rock faces still stop it.
      move: move({ walk: 1.3, jog: 4.2, sprint: 9, crouch: 0.9, jump: 5.5, swim: 1.6, swimSprint: 2.4, wadeDepth: 0.5, swimEnter: 0.95, swimExit: 0.8, swimFloat: 0.75, maxSlopeDeg: 40 }),
    },
  },
  snake: {
    id: 'snake', name: 'Snake', blurb: 'Slither through grass and swim the ponds.', den: 'snake-den',
    eye: 0.45, camDist: 3,
    verbs: { jump: 'strike', low: 'coil', fast: 'slither fast', sense: 'taste the air' },
    body: {
      id: 'snake', radius: 0.12, halfHeight: 0.02, canFly: false,
      move: move({ walk: 0.8, jog: 2.8, sprint: 5.5, crouch: 0, jump: 2.5, jumpForward: 5, swim: 2.4, swimSprint: 3.6, wadeDepth: 0.08, swimEnter: 0.2, swimExit: 0.12, swimFloat: 0.12 }),
    },
  },
}

/** Picker order: 1-6. */
export const ANIMAL_ORDER: AnimalId[] = ['fox', 'eagle', 'horse', 'bull', 'bear', 'snake']

export const isAnimalId = (id: string | null | undefined): id is AnimalId => !!id && id in ANIMALS
