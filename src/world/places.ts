/**
 * Named places on the farm: what the map, minimap and compass show, where
 * fast travel can take you, and the spots set aside for mini games.
 *
 * Pure data, no React or three.js, so the HUD, the player and Node tests can share it.
 * Axes as everywhere else: x = east, z = south (north is -z), metres.
 *
 * Mini games: each one the kids asked for has a spot here with `game` set. Until
 * a game is built its status is 'soon' and the map shows it as coming soon. When
 * a game thread lands its game, flip the status to 'ready' and move the spot to
 * where the game really is. Spots marked PLACEHOLDER are our best guess; ask Ivan.
 */
import type { IconName } from '../ui/hud/icons'

export type PlaceKind = 'home' | 'building' | 'water' | 'land' | 'game'

export interface Place {
  id: string
  name: string
  kind: PlaceKind
  icon: IconName
  /** Where the marker sits. */
  at: [x: number, z: number]
  /** Where fast travel puts you, and which way the camera looks (degrees, 0 = north,
   *  90 = west, like #at=). Defaults to the marker. A safe dry, flat spot nearby is found at run time. */
  arrive?: [x: number, z: number, yawDeg: number]
  /** You "find" a place by coming within this many metres; then you can fast travel there. */
  discoverRadius: number
  /** One line for the map card. */
  blurb: string
  /** Mini games only. */
  game?: { status: 'ready' | 'soon' }
}

export const PLACES: Place[] = [
  // ---- Farmstead ----
  { id: 'house', name: 'The house', kind: 'home', icon: 'house', at: [-129, -521], arrive: [-137, -534, 120], discoverRadius: 40,
    blurb: 'Home. Fast travel here any time.' },
  { id: 'barn', name: 'Big barn', kind: 'building', icon: 'warehouse', at: [-164, -599], arrive: [-150, -578, 160], discoverRadius: 40,
    blurb: 'The grey-roofed barn on the gravel pad.' },
  { id: 'shop', name: 'Workshop', kind: 'building', icon: 'warehouse', at: [-74, -537], arrive: [-82, -522, 200], discoverRadius: 30,
    blurb: 'Tools, and the lane up to the machine shed.' },
  { id: 'machine-shed', name: 'Machine shed', kind: 'building', icon: 'tractor', at: [145, -581], arrive: [120, -566, 250], discoverRadius: 40,
    blurb: 'White metal roof at the top of the clearing.' },

  // ---- Land and water ----
  { id: 'north-hay', name: 'North hay field', kind: 'land', icon: 'wheat', at: [80, -470], discoverRadius: 70,
    blurb: 'Round bales on the slope below the barns.' },
  { id: 'west-field', name: 'West field', kind: 'land', icon: 'trees', at: [-430, -530], discoverRadius: 80,
    blurb: 'The big flat field between the county road and the creek. Horses, and Garden Guard by the road.' },
  { id: 'creek-bend', name: 'Creek bend', kind: 'water', icon: 'waves', at: [-150, -158], arrive: [-128, -168, 70], discoverRadius: 50,
    blurb: 'Where the creek swings west. Good for wading.' },
  { id: 'west-bluff', name: 'West bluff', kind: 'land', icon: 'mountain', at: [-250, 0], arrive: [-205, 4, 90], discoverRadius: 70,
    blurb: 'Rock face over the valley. Too steep to drive.' },
  { id: 'middle-pasture', name: 'Middle pasture', kind: 'land', icon: 'trees', at: [130, -120], discoverRadius: 70,
    blurb: 'Open grass in the middle of the valley.' },
  { id: 'middle-pond', name: 'Middle pond', kind: 'water', icon: 'droplet', at: [8, 436], arrive: [30, 410, 220], discoverRadius: 45,
    blurb: 'A small pond in the south pasture.' },
  { id: 'east-pond', name: 'East pond', kind: 'water', icon: 'droplet', at: [397, 164], arrive: [365, 164, 270], discoverRadius: 45,
    blurb: 'A tree-ringed pond in the east pasture.' },
  { id: 'big-pond', name: 'Big pond', kind: 'water', icon: 'droplet', at: [369, 505], arrive: [335, 505, 270], discoverRadius: 50,
    blurb: 'The biggest pond on the farm, out in the south pasture.' },
  { id: 'south-hay', name: 'South hay field', kind: 'land', icon: 'wheat', at: [300, 230], discoverRadius: 70,
    blurb: 'Hay ground at the end of the hay track.' },

  // ---- Mini game spots (from the kids' list) ----
  { id: 'trampoline', name: "Amirah's trampoline", kind: 'game', icon: 'chevrons-up', at: [-111, -525], arrive: [-116, -530, 225], discoverRadius: 25,
    blurb: 'Bounce, pump higher, flip and twist. Trick streak, Sky stars, Copy me.', game: { status: 'ready' } },
  // Ivan (2026-12-05): hang it from one of the big broadleaf trees on the east edge of the porch-side lawn.
  // Tree: broadleaf at (-101.0, -517.3) (from trees.bin; headless scripts must load hm.treeCover to see it).
  // Ivan (2026-12-06): swing away from the trampoline, where there's room: the limb grows north-east, the seat
  // hangs at (-99.4, -519.2) and swings south-east (src/world/swings.ts). The start ring is 3 m north-east of it.
  { id: 'swing', name: 'Tree swing', kind: 'game', icon: 'tree-deciduous', at: [-99.4, -519.2], arrive: [-95.2, -524.5, 140], discoverRadius: 25,
    blurb: 'Pump high, then fly off, or kick your boot at the hay bale. Free swing, Swing Jump, Shoe Kick.', game: { status: 'ready' } },
  { id: 'targets', name: 'Hay Bale Range', kind: 'game', icon: 'target', at: [-138, -610], arrive: [-138, -604, 0], discoverRadius: 30,
    blurb: 'Slingshot and foam blaster: cans, bullseyes, balloons. Win a ribbon.', game: { status: 'ready' } },
  // Ivan (2026-12-07): the north hay field got crowded, so the mole moved south over the creek to the
  // middle pasture (open, ~4 deg, short grass shows the ridges), ~110 m west of the bull ring.
  { id: 'mole', name: 'Molehill', kind: 'game', icon: 'footprints', at: [30, -190], arrive: [40, -202, 40], discoverRadius: 30,
    blurb: 'Be the mole: burrow under the hay field, hunt worms, dig deep. Worm Hunt.', game: { status: 'ready' } },
  // Garden Guard's bed in the west field, by the county road where the west-ford track turns off (Ivan, 2026-12-07;
  // src/games/whack/rules.ts BED); the ring is on its north side.
  { id: 'whack', name: 'Garden Guard', kind: 'game', icon: 'hammer', at: [-310, -445], arrive: [-310, -455, 180], discoverRadius: 30,
    blurb: 'Whack-a-mole: bonk the moles before they steal the carrots.', game: { status: 'ready' } },
  // Cross the Creek (Ivan, 2026-12-13): stepping stones over the pool just upstream of the west ford
  // (src/games/creek/course.ts); the ring is on the north-east bank, the stones run south-west to a bell.
  { id: 'creek', name: 'Cross the Creek', kind: 'game', icon: 'footprints', at: [-412, -448], arrive: [-409, -451, 135], discoverRadius: 30,
    blurb: 'Hop the slippery stones over the creek without falling in.', game: { status: 'ready' } },
  // West bank of the big pond (Ivan, 2026-12-06): throw east along its 40 m length. Spots in src/games/rocks/layout.ts.
  { id: 'rocks', name: 'Rock throwing', kind: 'game', icon: 'waves', at: [342, 505], arrive: [338, 505, 270], discoverRadius: 35,
    blurb: 'Skip flat stones, knock cans off, make big splashes.', game: { status: 'ready' } },
  // Race time trials (src/games/race/): one start ring per course, a tab per ride on its card.
  { id: 'race-dash', name: 'Hay Field Dash', kind: 'game', icon: 'timer', at: [-88, -383], arrive: [-90, -381, -50], discoverRadius: 30,
    blurb: 'Race a lap of the hay field on foot, ATV, pickup or tractor.', game: { status: 'ready' } },
  { id: 'race-creek', name: 'Creek Splash', kind: 'game', icon: 'timer', at: [-78, -397], arrive: [-76, -401, 156], discoverRadius: 30,
    blurb: 'Race down the valley track, through the creek ford and back.', game: { status: 'ready' } },
  { id: 'race-rally', name: 'Dirt Rally', kind: 'game', icon: 'timer', at: [143, 341], arrive: [139, 339, -116], discoverRadius: 40,
    blurb: 'Two laps of jumps, bumps and bales in the big south pasture.', game: { status: 'ready' } },
  { id: 'race-tour', name: 'Farm Tour race', kind: 'game', icon: 'timer', at: [-131, -545], arrive: [-135, -547, -108], discoverRadius: 30,
    blurb: 'Race the whole farm, from the house to the south tip.', game: { status: 'ready' } },
  { id: 'drone', name: "Haw's drone pad", kind: 'game', icon: 'drone', at: [95, -455], arrive: [95, -443, 0], discoverRadius: 40,
    blurb: 'Fly the drone through the rings, down the creek and along the bluff, or pop balloons with foam darts.', game: { status: 'ready' } },
  { id: 'haying', name: 'Bale Dash', kind: 'game', icon: 'tractor', at: [128, -566], arrive: [133, -570, 60], discoverRadius: 40,
    blurb: 'Spear the round bales with the tractor and stack them by the hay shed.', game: { status: 'ready' } },
  { id: 'fishing', name: 'Fishing', kind: 'game', icon: 'fish', at: [-314, -627], arrive: [-318, -627, 270], discoverRadius: 40,
    blurb: 'Rod rack and dock on the house pond. Fish any pond, or try the 3 minute derby.', game: { status: 'ready' } },
  // A rod rack at every other pond (src/world/fishingSpot.ts POND_SPOTS).
  { id: 'fishing-yard-pond', name: 'Fishing: Yard pond', kind: 'game', icon: 'fish', at: [-131.2, -590.6], arrive: [-133.1, -592.9, 220], discoverRadius: 30,
    blurb: 'Rod rack on the bank. Take a rod and fish.', game: { status: 'ready' } },
  { id: 'fishing-middle-pond', name: 'Fishing: Middle pond', kind: 'game', icon: 'fish', at: [19.1, 445.5], arrive: [21.4, 447.5, 49], discoverRadius: 30,
    blurb: 'Rod rack on the bank. Take a rod and fish.', game: { status: 'ready' } },
  { id: 'fishing-east-pond', name: 'Fishing: East pond', kind: 'game', icon: 'fish', at: [398.2, 152.5], arrive: [398.5, 149.5, 174], discoverRadius: 30,
    blurb: 'Rod rack on the bank. Take a rod and fish.', game: { status: 'ready' } },
  { id: 'fishing-big-pond', name: 'Fishing: Big pond', kind: 'game', icon: 'fish', at: [384.9, 515.3], arrive: [387.4, 516.9, 57], discoverRadius: 30,
    blurb: 'Rod rack on the bank. Take a rod and fish.', game: { status: 'ready' } },
  { id: 'fishing-west-pond', name: 'Fishing: West pond', kind: 'game', icon: 'fish', at: [-165.2, 637.8], arrive: [-167.5, 635.8, 229], discoverRadius: 30,
    blurb: 'Rod rack on the bank. Take a rod and fish.', game: { status: 'ready' } },
  { id: 'fishing-woods-pond', name: 'Fishing: Woods pond', kind: 'game', icon: 'fish', at: [393.1, 646.6], arrive: [392.9, 643.6, 184], discoverRadius: 30,
    blurb: 'Rod rack on the bank. Take a rod and fish.', game: { status: 'ready' } },
  { id: 'fishing-south-pond', name: 'Fishing: Neighbour\'s pond', kind: 'game', icon: 'fish', at: [-420.7, 949.4], arrive: [-423.2, 951.0, 303], discoverRadius: 30,
    blurb: 'Rod rack on the bank. Take a rod and fish.', game: { status: 'ready' } },
  // The foot of Phoebe Ledge on the climbing bluff (src/games/climbing), Ivan's pin in the woods north of the
  // east pasture: five routes along the face, the Bluff Run from the pasture.
  { id: 'climbing', name: 'Bluff climbing', kind: 'game', icon: 'mountain', at: [514, 44], arrive: [506, 47, 290], discoverRadius: 50,
    blurb: 'Five climbs up the big bluff in the north woods on a top rope, plus the Bluff Run from the pasture.', game: { status: 'ready' } },

  // ---- Animal dens (src/animals): each animal's home and its game ----
  { id: 'fox-den', name: 'Fox den', kind: 'game', icon: 'paw-print', at: [-235, -635], arrive: [-228, -628, 135], discoverRadius: 30,
    blurb: 'Be the fox: Mouse hunt in the long grass.', game: { status: 'ready' } },
  { id: 'snake-den', name: 'Snake rocks', kind: 'game', icon: 'paw-print', at: [-169.5, -560], arrive: [-176.5, -561.5, 198], discoverRadius: 25,
    blurb: 'Be the snake: Egg Raid on the chicken coop.', game: { status: 'ready' } },
  // The horses graze the west field, the flat bottom between the county road and the creek (Ivan, 2026-12-07).
  // The barrel race is laid out from this spot (src/games/animals/barrelRace.ts).
  { id: 'horse-herd', name: 'Horses', kind: 'game', icon: 'paw-print', at: [-400, -530], arrive: [-414, -538, 270], discoverRadius: 50,
    blurb: 'Ride a horse: Barrel race.', game: { status: 'ready' } },
  { id: 'bull-ring', name: 'Bull ring', kind: 'game', icon: 'paw-print', at: [129, -140], arrive: [129, -125, 0], discoverRadius: 50,
    blurb: 'Ride the bull: Eight-second rodeo.', game: { status: 'ready' } },
  { id: 'eagle-nest', name: 'Eagle nest', kind: 'game', icon: 'paw-print', at: [-262, 40], arrive: [-255, 34, 270], discoverRadius: 40,
    blurb: 'Be the eagle: Ridge rings along the bluff.', game: { status: 'ready' } },
  { id: 'bear-den', name: 'Bear den', kind: 'game', icon: 'paw-print', at: [-120, 450], arrive: [-112, 440, 210], discoverRadius: 40,
    blurb: 'Be the bear: Honey hunt in the south woods.', game: { status: 'ready' } },
]

export const placeById = (id: string) => PLACES.find((p) => p.id === id)

/** Places you can always fast travel to, found or not. */
export const ALWAYS_FOUND = new Set(['house'])

// ---- Goals (quests) ----

export interface GoalStep {
  text: string
  /** A place id, or a raw point. */
  place?: string
  at?: [number, number]
  /** Done when you're this close. */
  radius: number
}

export interface Goal {
  id: string
  title: string
  steps: GoalStep[]
}

/**
 * The goal the HUD tracks. One starter tour of the farm for now; mini games
 * add their own goals here later ("Bounce 10 times", "Catch a fish").
 */
export const GOALS: Goal[] = [
  {
    id: 'look-around',
    title: 'Look around the farm',
    steps: [
      { text: 'Bounce on the trampoline', place: 'trampoline', radius: 6 },
      { text: 'Visit the big barn', place: 'barn', radius: 22 },
      { text: 'Walk down to the creek bend', place: 'creek-bend', radius: 25 },
      { text: 'Look out from the west bluff', place: 'west-bluff', radius: 45 },
      { text: 'Find the east pond', place: 'east-pond', radius: 35 },
    ],
  },
  {
    id: 'drone-hop',
    title: 'Fly the Hay Field Hop',
    steps: [{ text: "Go to Haw's drone pad", place: 'drone', radius: 10 }],
  },
]

export function stepTarget(step: GoalStep): [number, number] | null {
  if (step.at) return step.at
  const p = step.place ? placeById(step.place) : undefined
  return p ? p.at : null
}

/** Compass bearing in degrees, clockwise from north, from (x, z) towards (tx, tz). */
export function bearingTo(x: number, z: number, tx: number, tz: number) {
  return ((Math.atan2(tx - x, -(tz - z)) * 180) / Math.PI + 360) % 360
}

/** Named areas for the "entering" banner: the first one whose circle you're in wins. */
export const AREAS: { name: string; at: [number, number]; r: number }[] = [
  { name: 'The farmstead', at: [-130, -550], r: 110 },
  { name: 'North hay field', at: [80, -470], r: 130 },
  { name: 'West field', at: [-420, -520], r: 130 },
  { name: 'Machine shed clearing', at: [150, -590], r: 80 },
  { name: 'Creek bottom', at: [-150, -158], r: 120 },
  { name: 'West bluff', at: [-250, 0], r: 110 },
  { name: 'Middle pasture', at: [130, -120], r: 130 },
  { name: 'South hay field', at: [300, 230], r: 140 },
  { name: 'South pasture', at: [11, 424], r: 140 },
  { name: 'Big pond', at: [372, 496], r: 110 },
]
