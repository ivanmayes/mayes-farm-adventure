/**
 * The wildlife species table: where each animal lives, when it is out, how it
 * behaves and which model draws it. One row per species; the brain, spawner and
 * renderer read only these numbers.
 *
 * To add a species: add a row here, add its model to scripts/build-wildlife.ts
 * (or give it a procedural fallback), and run `npm run models:wildlife`.
 */
import type { Season } from '../world/time'
import { Cls, FLAT_SLOPE, type Habitat } from './habitat'
import { smoothstep as smooth } from '../world/geometry'

/** When in the day a species is about. */
export type Pattern = 'crep' | 'day' | 'night' | 'dusk'

/** How it gets about. */
export type Body = 'ground' | 'bird' | 'soar' | 'bat' | 'wader'

/** What it does when it notices you, beyond plain running to cover. */
export type Special = 'climb' | 'freeze' | 'playDead' | 'plop' | 'stare' | 'perch' | 'wade' | 'soar' | 'loop'

export type CallName = 'snort' | 'bugle' | 'chatter' | 'caw' | 'scream' | 'croak' | 'peep' | 'hiss' | 'yip' | 'hoot' | 'bark' | 'huff' | 'honk'

export interface Calls {
  alert?: CallName
  flee?: CallName
  /** Called now and then while calm: every `every` seconds on average, heard within `range` metres. */
  idle?: { name: CallName; every: number; range: number; seasons?: Season[]; night?: boolean }
}

export interface Species {
  id: string
  name: string
  pattern: Pattern
  seasons: Season[]
  /** Chance per day by season that a rare species is out at all. */
  rare?: Record<Season, number>
  /** Residents live in the same place every visit; the rest appear around the player. */
  resident: boolean
  /** Residents: number of groups. Ambient: chance a fully suitable 32 m tile holds a group. */
  groups: number
  groupSize: [number, number]
  /** How far group members stand from the group centre, metres. */
  spread: number
  /** How much the species likes cell i (0 = never there). */
  score: (h: Habitat, i: number) => number
  body: Body
  special?: Special
  /** Notice radius for a walking person, metres (0 = ignores you). */
  notice: number
  /** How far it runs once it flees, metres. */
  flee: number
  walk: number
  run: number
  /** Model ids in order of preference; 'proc-bird' and 'proc-bat' are drawn without a model file. */
  models: string[]
  /** Group leader's model (a buck among does). */
  leaderModel?: string
  /** Body length in metres (procedural birds' wings span 1.6 body lengths). */
  length: number
  /** Colours multiplied over the model, picked per animal. */
  tints?: string[]
  /** Height above the ground when perched or flying, metres. */
  perch?: [number, number]
  calls?: Calls
  /** Flocks that now and then pass high over you: `size` birds, `height` metres up, in a V or loose. */
  flyover?: { seasons: Season[]; size: [number, number]; height: [number, number]; v?: boolean }
}

// ---- Habitat helpers (cell i) ----
const dry = (h: Habitat, i: number) => h.water[i] === 0 && h.cls[i] !== Cls.Water
const flat = (h: Habitat, i: number) => h.slope[i] < FLAT_SLOPE
const woods = (h: Habitat, i: number) => h.cover[i] > 0.45
const open = (h: Habitat, i: number) => h.cover[i] < 0.2
const edge = (h: Habitat, i: number) => (woods(h, i) && h.dOpen[i] < 24) || (open(h, i) && h.dWoods[i] < 20) || (!woods(h, i) && !open(h, i))
const b = (v: boolean) => (v ? 1 : 0)
const ground = (h: Habitat, i: number) => dry(h, i) && flat(h, i) && h.pad[i] === 0

const ALL: Season[] = ['spring', 'summer', 'fall', 'winter']
const WARM: Season[] = ['spring', 'summer', 'fall']

export const SPECIES: Species[] = [
  {
    id: 'deer', name: 'White-tailed deer', pattern: 'crep', seasons: ALL, resident: true, groups: 6, groupSize: [2, 5], spread: 25,
    score: (h, i) => b(ground(h, i)) * (2 * b(edge(h, i)) + 0.6 * b(woods(h, i)) + 0.3 * b(open(h, i) && h.dWoods[i] < 60)) * b(h.dBld[i] > 80),
    body: 'ground', notice: 40, flee: 60, walk: 1.3, run: 9, models: ['deer'], leaderModel: 'stag', length: 1.7,
    calls: { alert: 'snort' },
  },
  {
    id: 'elk', name: 'Elk', pattern: 'crep', seasons: ALL, rare: { spring: 0.15, summer: 0.15, fall: 0.35, winter: 0.3 }, resident: true, groups: 1, groupSize: [7, 9], spread: 40,
    score: (h, i) => b(ground(h, i) && open(h, i) && h.dWoods[i] > 25 && h.dBld[i] > 200),
    body: 'ground', special: 'stare', notice: 55, flee: 60, walk: 1.5, run: 6, models: ['elk'], length: 2.4,
    calls: { idle: { name: 'bugle', every: 40, range: 600, seasons: ['fall'] } },
  },
  {
    id: 'rabbit', name: 'Cottontail rabbit', pattern: 'crep', seasons: ALL, resident: false, groups: 0.12, groupSize: [1, 2], spread: 10,
    score: (h, i) => b(ground(h, i)) * (2 * b(open(h, i) && h.dWoods[i] < 18) + b(edge(h, i) && !woods(h, i)) + 1.2 * b(h.dBld[i] < 70 && h.dBld[i] > 12)),
    body: 'ground', special: 'freeze', notice: 18, flee: 20, walk: 1, run: 7, models: ['rabbit'], length: 0.4,
  },
  {
    id: 'squirrel', name: 'Gray squirrel', pattern: 'day', seasons: ALL, resident: false, groups: 0.12, groupSize: [1, 2], spread: 20,
    score: (h, i) => b(dry(h, i) && h.cover[i] > 0.55) * (1 + b(h.dCreek[i] < 60)),
    body: 'ground', special: 'climb', notice: 15, flee: 25, walk: 1.2, run: 5, models: ['squirrel'], length: 0.45,
    tints: ['#ffffff', '#d98c4a'], calls: { flee: 'chatter' },
  },
  {
    id: 'songbird', name: 'Songbirds', pattern: 'day', seasons: ALL, resident: false, groups: 0.14, groupSize: [2, 5], spread: 15,
    score: (h, i) => b(dry(h, i)) * (1.5 * b(edge(h, i)) + b(woods(h, i)) + 1.5 * b(h.dBld[i] < 80) + b(h.dCreek[i] < 25)),
    // Cardinal, blue jay, bluebird, robin.
    body: 'bird', special: 'perch', notice: 10, flee: 40, walk: 0.6, run: 8, models: ['bird', 'proc-bird'], length: 0.24,
    tints: ['#d8232a', '#3b6fd1', '#4f8fe0', '#8a4b2a'], perch: [5, 10],
  },
  {
    id: 'crow', name: 'American crow', pattern: 'day', seasons: ALL, resident: false, groups: 0.05, groupSize: [3, 5], spread: 25,
    score: (h, i) => b(dry(h, i)) * (b(open(h, i)) + b(edge(h, i))),
    body: 'bird', special: 'perch', notice: 35, flee: 60, walk: 1, run: 10, models: ['crow', 'bird', 'proc-bird'], length: 0.45,
    tints: ['#1d1d22'], perch: [8, 14], calls: { flee: 'caw', idle: { name: 'caw', every: 25, range: 250 } },
    flyover: { seasons: ALL, size: [3, 6], height: [18, 28] },
  },
  {
    // Only ever seen passing over in a V (they have no ground habitat here), honking.
    id: 'goose', name: 'Canada goose', pattern: 'day', seasons: ['spring', 'fall', 'winter'], resident: false, groups: 0, groupSize: [1, 1], spread: 0,
    score: () => 0,
    body: 'bird', notice: 0, flee: 0, walk: 0, run: 17, models: ['proc-bird'], length: 0.9,
    tints: ['#5a4e44'], calls: { idle: { name: 'honk', every: 2.5, range: 400 } },
    flyover: { seasons: ['spring', 'fall', 'winter'], size: [7, 13], height: [30, 45], v: true },
  },
  {
    id: 'vulture', name: 'Turkey vulture', pattern: 'day', seasons: ALL, resident: true, groups: 1, groupSize: [4, 6], spread: 60,
    score: (h, i) => b(h.slope[i] > 25) + 0.3 * b(open(h, i)),
    body: 'soar', special: 'soar', notice: 0, flee: 0, walk: 0, run: 9, models: ['vulture', 'proc-bird'], length: 0.9,
    tints: ['#3b2a24'], perch: [45, 80],
  },
  {
    id: 'hawk', name: 'Red-tailed hawk', pattern: 'day', seasons: ALL, resident: true, groups: 2, groupSize: [1, 1], spread: 0,
    score: (h, i) => b(edge(h, i) && h.dOpen[i] < 10 && dry(h, i)),
    body: 'bird', special: 'perch', notice: 50, flee: 80, walk: 0, run: 10, models: ['bird', 'proc-bird'], length: 0.55,
    tints: ['#8a5a32'], perch: [9, 14], calls: { idle: { name: 'scream', every: 45, range: 300 } },
  },
  {
    id: 'eagle', name: 'Bald eagle', pattern: 'day', seasons: ['winter'], rare: { spring: 0, summer: 0, fall: 0, winter: 0.5 }, resident: true, groups: 1, groupSize: [1, 2], spread: 20,
    score: (h, i) => b(h.dPond[i] < 30 && h.dPond[i] > 0 && h.dWoods[i] < 60) + 0.4 * b(h.dCreek[i] < 20),
    body: 'bird', special: 'perch', notice: 60, flee: 80, walk: 0, run: 10, models: ['eagle', 'bird', 'proc-bird'], length: 0.9,
    tints: ['#4a3423'], perch: [10, 16],
  },
  {
    id: 'heron', name: 'Great blue heron', pattern: 'day', seasons: ALL, resident: true, groups: 3, groupSize: [1, 1], spread: 0,
    score: (h, i) => 3 * b(h.dPond[i] <= 12 && h.dPond[i] > 0) + b(h.dCreek[i] <= 12 && h.dCreek[i] > 0 && dry(h, i)),
    body: 'wader', special: 'wade', notice: 45, flee: 60, walk: 0.4, run: 7, models: ['heron', 'proc-bird'], length: 1.0,
    tints: ['#7d93a8'], calls: { flee: 'croak' },
  },
  {
    id: 'frog', name: 'Bullfrog', pattern: 'night', seasons: WARM, resident: false, groups: 0.5, groupSize: [2, 4], spread: 8,
    score: (h, i) => b(h.dPond[i] <= 12 && h.dPond[i] > 0 && dry(h, i)),
    body: 'ground', special: 'plop', notice: 6, flee: 0, walk: 0.3, run: 2, models: ['frog'], length: 0.18,
    calls: { idle: { name: 'peep', every: 6, range: 120, night: true } },
  },
  {
    id: 'raccoon', name: 'Raccoon', pattern: 'night', seasons: ALL, resident: false, groups: 0.05, groupSize: [1, 2], spread: 10,
    score: (h, i) => b(ground(h, i)) * (2 * b(h.dCreek[i] < 30) + b(h.dPond[i] < 30) + 1.5 * b(h.dBld[i] < 60 && h.dBld[i] > 10)),
    body: 'ground', special: 'climb', notice: 14, flee: 30, walk: 0.7, run: 3, models: ['raccoon'], length: 0.8,
  },
  {
    id: 'opossum', name: 'Opossum', pattern: 'night', seasons: ALL, resident: false, groups: 0.04, groupSize: [1, 1], spread: 0,
    score: (h, i) => b(ground(h, i)) * (b(woods(h, i)) + b(h.dBld[i] < 80 && h.dBld[i] > 10)),
    body: 'ground', special: 'playDead', notice: 6, flee: 20, walk: 0.5, run: 1.5, models: ['rat'], length: 0.75,
    tints: ['#e8e4dc'], calls: { alert: 'hiss' },
  },
  {
    id: 'skunk', name: 'Striped skunk', pattern: 'night', seasons: ALL, resident: false, groups: 0.03, groupSize: [1, 1], spread: 0,
    score: (h, i) => b(ground(h, i)) * (b(edge(h, i)) + b(h.dBld[i] < 90 && h.dBld[i] > 15)),
    body: 'ground', notice: 8, flee: 15, walk: 0.5, run: 1.2, models: ['skunk'], length: 0.65,
  },
  {
    id: 'coyote', name: 'Coyote', pattern: 'night', seasons: ALL, resident: true, groups: 1, groupSize: [2, 3], spread: 20,
    score: (h, i) => b(ground(h, i) && edge(h, i) && h.dBld[i] > 200),
    body: 'ground', notice: 70, flee: 80, walk: 1.6, run: 8, models: ['wolf'], length: 1.15,
    tints: ['#e8c89a'], calls: { idle: { name: 'yip', every: 50, range: 800, night: true } },
  },
  {
    id: 'owl', name: 'Barred owl', pattern: 'night', seasons: ALL, resident: false, groups: 0.04, groupSize: [1, 1], spread: 0,
    score: (h, i) => b(woods(h, i) && h.dCreek[i] < 70 && dry(h, i)),
    body: 'bird', special: 'perch', notice: 25, flee: 40, walk: 0, run: 7, models: ['owl', 'proc-bird'], length: 0.5,
    tints: ['#9a8466'], perch: [6, 10], calls: { idle: { name: 'hoot', every: 30, range: 300 } },
  },
  {
    id: 'bat', name: 'Bats', pattern: 'dusk', seasons: WARM, resident: false, groups: 0.08, groupSize: [4, 6], spread: 30,
    score: (h, i) => b(open(h, i) || h.dPond[i] < 30 || h.dCreek[i] < 20) * b(h.dWoods[i] < 80),
    body: 'bat', special: 'loop', notice: 0, flee: 0, walk: 0, run: 7, models: ['bat', 'proc-bat'], length: 0.3,
    tints: ['#3a2f36'], perch: [3, 8],
  },
  {
    id: 'fox', name: 'Red fox', pattern: 'crep', seasons: ALL, resident: false, groups: 0.03, groupSize: [1, 1], spread: 0,
    score: (h, i) => b(ground(h, i) && (edge(h, i) || (open(h, i) && h.dWoods[i] < 40)) && h.dBld[i] > 60),
    body: 'ground', notice: 40, flee: 50, walk: 1.4, run: 8, models: ['fox'], length: 0.95,
    calls: { alert: 'bark' },
  },
  {
    id: 'bear', name: 'Black bear', pattern: 'crep', seasons: WARM, rare: { spring: 0.2, summer: 0.17, fall: 0.17, winter: 0 }, resident: true, groups: 1, groupSize: [1, 1], spread: 0,
    score: (h, i) => b(dry(h, i) && woods(h, i) && h.cover[i] > 0.7 && h.dBld[i] > 400),
    body: 'ground', notice: 45, flee: 60, walk: 1, run: 2.5, models: ['bear'], length: 1.6,
    calls: { alert: 'huff' },
  },
]


/** Procedural models, drawn without a file (Wildlife.tsx builds them). */
export const PROCEDURAL_MODELS = new Set(['proc-bird', 'proc-bat'])

/** Bell curve over the clock, wrapping at midnight. */
const bell = (h: number, centre: number, width: number) => Math.exp(-(((h - centre + 36) % 24 - 12) ** 2) / (2 * width * width))

/** How active a species is at this hour and season, 0..1. */
export function activity(sp: Species, hour: number, season: Season): number {
  if (!sp.seasons.includes(season)) return 0
  switch (sp.pattern) {
    case 'crep': return Math.min(1, bell(hour, 7.4, 1.3) + bell(hour, 17.2, 1.3) + 0.12)
    case 'day': return smooth(6.8, 8, hour) * (1 - smooth(16.6, 17.6, hour))
    case 'night': return Math.max(smooth(17.2, 18.6, hour), 1 - smooth(5.6, 7, hour))
    case 'dusk': return Math.min(1, bell(hour, 17.8, 0.9) + 0.5 * bell(hour, 6.5, 0.7) + (hour > 18.5 || hour < 5.5 ? 0.35 : 0))
  }
}

/** The model a species is drawn with, given the models that were built; null = skip the species. */
export function pickModel(sp: Species, available: Set<string>): string | null {
  return sp.models.find((m) => available.has(m) || PROCEDURAL_MODELS.has(m)) ?? null
}
