/**
 * Tuning for each rideable vehicle. Units: metres, kilograms, newtons, m/s.
 * Chassis frame: x = right, y = up, z = forward. Numbers are rough real-world
 * values (a utility ATV, a 3/4-ton farm pickup, a ~90 hp utility tractor),
 * then tuned by feel with `npm run check:vehicles`.
 */

export type VehicleKind = 'atv' | 'utv' | 'truck' | 'pickup' | 'flatbed' | 'tractor' | 'dirtbike' | 'golfcart' | 'mower' | 'skidsteer'

export interface WheelSpec {
  /** Where the suspension is mounted on the chassis (the wheel centre at full droop is `rest` below). */
  x: number
  y: number
  z: number
  radius: number
  width: number
  steer: boolean
  /** 'always': driven in every mode. 'awd': only when 4WD is engaged. */
  drive: 'always' | 'awd' | 'never'
  /** Drawn at this x instead (the dirt bike: two rays a side for balance, one wheel drawn in the middle). */
  drawX?: number
  /** Not drawn at all (the dirt bike's second ray of each pair). */
  hidden?: boolean
}

export interface VehicleSpec {
  kind: VehicleKind
  name: string
  mass: number
  /** Centre of mass in the chassis frame: low and slightly forward/back is what makes each one feel different. */
  com: [number, number, number]
  /** Moments of inertia (x pitch, y yaw, z roll), roughly a box of the vehicle's size. */
  inertia: [number, number, number]
  /** Collision boxes, chassis frame: [cx, cy, cz, hx, hy, hz]. Keep them clear of the ground: the wheels are rays. */
  boxes: [number, number, number, number, number, number][]
  wheels: WheelSpec[]
  suspension: {
    rest: number
    travel: number
    stiffness: number
    compression: number
    relaxation: number
    maxForce: number
  }
  engine: {
    /** Peak tractive force at the wheels in low speed, newtons (all driven wheels together). */
    maxForce: number
    /** Power at the wheels, watts: force falls off as power / speed. */
    power: number
    topSpeed: number
    reverseSpeed: number
    /** Engine braking when coasting, newtons (all wheels). */
    coastBrake: number
  }
  /** Low range (tractor) multiplies force and caps speed. */
  lowRange?: { force: number; topSpeed: number }
  /** True if 4WD can be switched (truck, tractor MFWD). The ATV is always 4WD. */
  switchable4wd: boolean
  brakeForce: number
  handbrakeForce: number
  /** Steering lock in radians, and how fast the wheels turn to it. */
  steerMax: number
  steerRate: number
  /** Above this speed the steering lock is cut back, so you don't flip at speed. */
  steerFadeSpeed: number
  /** Tyre grip on dry grass: rapier's friction slip (about the friction coefficient). */
  grip: number
  sideStiffness: number
  /** Water deeper than this at the chassis floor floods the engine. */
  wadeDepth: number
  /** Driver's hips, chassis frame, and where you step out (left side). */
  seat: [number, number, number]
  /**
   * In a cab: the height (chassis frame) the driver's eyes should reach. A small driver sits up
   * on a cushion until they do, so kids see over the dash; grown-ups stay on the seat.
   */
  eye?: number
  exit: [number, number, number]
  /**
   * Two-seaters (the UTV, the trucks): a second player climbs in the other side and rides along
   * (src/net, docs/multiplayer.md). The passenger's hips and where they step out (right side).
   */
  passenger?: { seat: [number, number, number]; exit: [number, number, number] }
  /**
   * Two wheels (the dirt bike): the rays come in pairs so Rapier can carry it, a righting torque
   * keeps it upright, and the body and rider lean into turns (VehicleSim.lean).
   */
  bike?: boolean
  /** Skid steer: no steering wheels; the sides drive against each other and it turns on the spot. */
  skid?: { yawRate: number }
  /** A tool on X (instead of 4WD): the mower's cutting deck, the skid steer's lift arms. */
  tool?: { name: string; on: string; off: string }
  /** Chase camera distance and height. */
  camera: { dist: number; height: number }
  /** How far from the vehicle's centre you can get in. */
  reach: number
}

const BASE_SPECS: Record<Exclude<VehicleKind, 'pickup' | 'flatbed'>, VehicleSpec> = {
  atv: {
    kind: 'atv',
    name: 'Four-wheeler',
    mass: 340, // ~280 kg machine + rider
    com: [0, 0.35, 0.05],
    inertia: [60, 70, 35],
    boxes: [
      [0, 0.62, 0, 0.5, 0.2, 0.95], // body + racks
      [0, 0.92, -0.15, 0.24, 0.12, 0.4], // seat
    ],
    wheels: [
      { x: -0.5, y: 0.55, z: 0.66, radius: 0.3, width: 0.24, steer: true, drive: 'always' },
      { x: 0.5, y: 0.55, z: 0.66, radius: 0.3, width: 0.24, steer: true, drive: 'always' },
      { x: -0.5, y: 0.55, z: -0.62, radius: 0.31, width: 0.26, steer: false, drive: 'always' },
      { x: 0.5, y: 0.55, z: -0.62, radius: 0.31, width: 0.26, steer: false, drive: 'always' },
    ],
    suspension: { rest: 0.32, travel: 0.2, stiffness: 32, compression: 2.6, relaxation: 3.2, maxForce: 12000 },
    engine: { maxForce: 3600, power: 22_000, topSpeed: 20, reverseSpeed: 4.5, coastBrake: 350 },
    switchable4wd: false,
    brakeForce: 2700,
    handbrakeForce: 3000,
    steerMax: 0.62,
    steerRate: 3.2,
    steerFadeSpeed: 9,
    grip: 1.05,
    sideStiffness: 1.0,
    wadeDepth: 0.45,
    seat: [0, 1.04, -0.22],
    exit: [-1.2, 0, 0],
    camera: { dist: 5.5, height: 2.0 },
    reach: 2.2,
  },
  // A side-by-side (Ivan's photos: a green UTV down on the creek gravel bars). Heavier and
  // steadier than the four-wheeler, slower, with switchable 4WD and a bench for two.
  utv: {
    kind: 'utv',
    name: 'Side-by-side',
    mass: 820,
    com: [0, 0.5, 0.1],
    inertia: [420, 480, 200],
    boxes: [
      [0, 0.72, 0.05, 0.68, 0.22, 1.4], // frame, floor, hood, bed
      [0, 1.55, 0.05, 0.66, 0.5, 0.62], // roll cage
    ],
    wheels: [
      { x: -0.6, y: 0.62, z: 0.98, radius: 0.33, width: 0.26, steer: true, drive: 'awd' },
      { x: 0.6, y: 0.62, z: 0.98, radius: 0.33, width: 0.26, steer: true, drive: 'awd' },
      { x: -0.6, y: 0.62, z: -0.98, radius: 0.33, width: 0.28, steer: false, drive: 'always' },
      { x: 0.6, y: 0.62, z: -0.98, radius: 0.33, width: 0.28, steer: false, drive: 'always' },
    ],
    suspension: { rest: 0.32, travel: 0.2, stiffness: 30, compression: 2.6, relaxation: 3.2, maxForce: 26000 },
    engine: { maxForce: 6500, power: 32_000, topSpeed: 13, reverseSpeed: 5, coastBrake: 900 },
    switchable4wd: true,
    brakeForce: 7000,
    handbrakeForce: 6500,
    steerMax: 0.6,
    steerRate: 2.6,
    steerFadeSpeed: 8,
    grip: 1.05,
    sideStiffness: 1.0,
    wadeDepth: 0.5,
    seat: [-0.32, 1.04, -0.2],
    eye: 1.62,
    exit: [-1.4, 0, 0],
    passenger: { seat: [0.32, 1.04, -0.2], exit: [1.4, 0, 0] },
    camera: { dist: 6.5, height: 2.4 },
    reach: 2.6,
  },
  truck: {
    kind: 'truck',
    name: 'Old farm truck',
    mass: 2400,
    com: [0, 0.65, 0.35],
    inertia: [2900, 3200, 900],
    boxes: [
      [0, 0.92, 0.2, 0.95, 0.32, 2.65], // frame, bed floor, engine bay
      [0, 1.55, 0.35, 0.88, 0.42, 0.75], // cab
      [0, 1.32, 1.85, 0.9, 0.2, 0.8], // hood
      [-0.9, 1.4, -1.55, 0.06, 0.22, 1.05], // bed sides
      [0.9, 1.4, -1.55, 0.06, 0.22, 1.05],
      [0, 1.4, -2.6, 0.95, 0.22, 0.06], // tailgate
    ],
    wheels: [
      { x: -0.86, y: 0.75, z: 1.72, radius: 0.42, width: 0.28, steer: true, drive: 'awd' },
      { x: 0.86, y: 0.75, z: 1.72, radius: 0.42, width: 0.28, steer: true, drive: 'awd' },
      { x: -0.86, y: 0.75, z: -1.62, radius: 0.42, width: 0.28, steer: false, drive: 'always' },
      { x: 0.86, y: 0.75, z: -1.62, radius: 0.42, width: 0.28, steer: false, drive: 'always' },
    ],
    suspension: { rest: 0.38, travel: 0.24, stiffness: 28, compression: 2.4, relaxation: 3.0, maxForce: 60000 },
    engine: { maxForce: 13_000, power: 150_000, topSpeed: 30, reverseSpeed: 6, coastBrake: 1800 },
    switchable4wd: true,
    brakeForce: 19000,
    handbrakeForce: 12000,
    steerMax: 0.58,
    steerRate: 2.2,
    steerFadeSpeed: 12,
    grip: 1.0,
    sideStiffness: 1.0,
    wadeDepth: 0.75,
    seat: [-0.42, 1.2, -0.08],
    eye: 1.86,
    exit: [-1.75, 0, 0.3],
    passenger: { seat: [0.42, 1.2, -0.08], exit: [1.75, 0, 0.3] },
    camera: { dist: 9, height: 3.2 },
    reach: 3.2,
  },
  tractor: {
    kind: 'tractor',
    name: 'Tractor',
    mass: 4300,
    com: [0, 0.75, 0.25],
    inertia: [5200, 5200, 2600],
    boxes: [
      [0, 1.25, 1.0, 0.45, 0.45, 1.25], // hood + engine
      [0, 1.15, -0.55, 0.55, 0.4, 0.6], // transmission / rear axle housing
      [0, 2.05, -0.65, 0.65, 0.65, 0.6], // cab
      [-0.92, 1.35, -0.75, 0.3, 0.25, 0.55], // rear fenders
      [0.92, 1.35, -0.75, 0.3, 0.25, 0.55],
      [0, 0.95, -2.1, 0.55, 0.25, 0.75], // hay spear on the three-point hitch
      [0, 1.3, 2.8, 0.95, 0.3, 0.35], // loader bucket (carried off the ground)
    ],
    wheels: [
      { x: -0.82, y: 0.85, z: 1.55, radius: 0.48, width: 0.3, steer: true, drive: 'awd' },
      { x: 0.82, y: 0.85, z: 1.55, radius: 0.48, width: 0.3, steer: true, drive: 'awd' },
      { x: -0.95, y: 1.15, z: -0.75, radius: 0.8, width: 0.45, steer: false, drive: 'always' },
      { x: 0.95, y: 1.15, z: -0.75, radius: 0.8, width: 0.45, steer: false, drive: 'always' },
    ],
    suspension: { rest: 0.3, travel: 0.12, stiffness: 45, compression: 3.4, relaxation: 4.0, maxForce: 90000 },
    engine: { maxForce: 26_000, power: 55_000, topSpeed: 11, reverseSpeed: 4, coastBrake: 7000 },
    lowRange: { force: 1.8, topSpeed: 3.6 },
    switchable4wd: true,
    brakeForce: 24000,
    handbrakeForce: 16000,
    steerMax: 0.65,
    steerRate: 1.6,
    steerFadeSpeed: 6,
    grip: 1.1,
    sideStiffness: 1.1,
    wadeDepth: 1.05,
    seat: [0, 1.78, -0.68],
    exit: [-1.9, 0, -0.1],
    camera: { dist: 10, height: 3.8 },
    reach: 3.2,
  },
  // A farm / trail dirt bike (Ivan, 2026-12-12: "we want to do a motorcycle"). Light, quick and
  // the best jumper on the farm. Physics rides on two pairs of rays 0.36 m apart (drawn as one
  // wheel each end); sim.ts holds it upright and leans the body into the turns.
  dirtbike: {
    kind: 'dirtbike',
    name: 'Dirt bike',
    mass: 190, // ~115 kg bike + rider
    com: [0, 0.45, 0.12],
    inertia: [150, 150, 70],
    boxes: [
      [0, 0.78, -0.1, 0.16, 0.24, 0.6], // frame, tank, engine
      [0, 1.02, -0.4, 0.14, 0.06, 0.38], // seat
    ],
    wheels: [
      { x: -0.18, y: 0.66, z: 0.72, radius: 0.355, width: 0.11, steer: true, drive: 'never', drawX: 0 },
      { x: 0.18, y: 0.66, z: 0.72, radius: 0.355, width: 0.11, steer: true, drive: 'never', drawX: 0, hidden: true },
      { x: -0.18, y: 0.64, z: -0.73, radius: 0.34, width: 0.13, steer: false, drive: 'always', drawX: 0 },
      { x: 0.18, y: 0.64, z: -0.73, radius: 0.34, width: 0.13, steer: false, drive: 'always', drawX: 0, hidden: true },
    ],
    suspension: { rest: 0.3, travel: 0.26, stiffness: 26, compression: 2.4, relaxation: 3.0, maxForce: 7000 },
    engine: { maxForce: 2000, power: 24_000, topSpeed: 23, reverseSpeed: 2.5, coastBrake: 220 },
    switchable4wd: false,
    brakeForce: 2200,
    handbrakeForce: 1400,
    steerMax: 0.55,
    steerRate: 4,
    steerFadeSpeed: 2,
    grip: 1.1,
    sideStiffness: 1.0,
    wadeDepth: 0.42,
    seat: [0, 1.06, -0.32],
    exit: [-1.0, 0, -0.1],
    bike: true,
    camera: { dist: 4.6, height: 1.8 },
    reach: 1.9,
  },
  // A two-seat electric golf cart: slow, steady and quiet, with a roof. Easy for the little ones.
  golfcart: {
    kind: 'golfcart',
    name: 'Golf cart',
    mass: 520,
    com: [0, 0.4, 0],
    inertia: [170, 200, 90],
    boxes: [
      [0, 0.52, 0.05, 0.58, 0.18, 1.15], // body and floor
      [0, 0.9, -0.33, 0.56, 0.14, 0.3], // seat back and bench
      [0, 1.95, -0.05, 0.6, 0.05, 0.85], // roof
    ],
    wheels: [
      { x: -0.5, y: 0.42, z: 0.82, radius: 0.23, width: 0.18, steer: true, drive: 'never' },
      { x: 0.5, y: 0.42, z: 0.82, radius: 0.23, width: 0.18, steer: true, drive: 'never' },
      { x: -0.5, y: 0.42, z: -0.83, radius: 0.23, width: 0.18, steer: false, drive: 'always' },
      { x: 0.5, y: 0.42, z: -0.83, radius: 0.23, width: 0.18, steer: false, drive: 'always' },
    ],
    suspension: { rest: 0.2, travel: 0.12, stiffness: 30, compression: 2.6, relaxation: 3.2, maxForce: 12000 },
    engine: { maxForce: 1900, power: 9000, topSpeed: 7.5, reverseSpeed: 3.5, coastBrake: 450 },
    switchable4wd: false,
    brakeForce: 4200,
    handbrakeForce: 3200,
    steerMax: 0.62,
    steerRate: 2.6,
    steerFadeSpeed: 5,
    grip: 0.95,
    sideStiffness: 1.0,
    wadeDepth: 0.3,
    seat: [-0.3, 0.8, -0.32],
    exit: [-1.1, 0, -0.3],
    passenger: { seat: [0.3, 0.8, -0.32], exit: [1.1, 0, -0.3] },
    camera: { dist: 5.5, height: 2.2 },
    reach: 2.2,
  },
  // A riding lawn mower: walking pace, tight turns. X drops the cutting deck.
  mower: {
    kind: 'mower',
    name: 'Riding mower',
    mass: 300,
    com: [0, 0.38, -0.05],
    inertia: [60, 70, 40],
    boxes: [
      [0, 0.6, 0.05, 0.42, 0.2, 0.72], // frame, hood, seat pan
      [0, 0.92, -0.5, 0.25, 0.15, 0.08], // seat back
    ],
    // Mounts above the frame's underside (rest 0.22), so a mower that sat unsimulated never has its rays start underground.
    wheels: [
      { x: -0.36, y: 0.41, z: 0.52, radius: 0.19, width: 0.14, steer: true, drive: 'never' },
      { x: 0.36, y: 0.41, z: 0.52, radius: 0.19, width: 0.14, steer: true, drive: 'never' },
      { x: -0.42, y: 0.48, z: -0.5, radius: 0.26, width: 0.2, steer: false, drive: 'always' },
      { x: 0.42, y: 0.48, z: -0.5, radius: 0.26, width: 0.2, steer: false, drive: 'always' },
    ],
    suspension: { rest: 0.22, travel: 0.06, stiffness: 45, compression: 3.4, relaxation: 4.0, maxForce: 9000 },
    engine: { maxForce: 1500, power: 5000, topSpeed: 3.6, reverseSpeed: 1.8, coastBrake: 700 },
    switchable4wd: false,
    brakeForce: 2600,
    handbrakeForce: 2000,
    steerMax: 0.75,
    steerRate: 2.6,
    steerFadeSpeed: 3,
    grip: 1.0,
    sideStiffness: 1.0,
    wadeDepth: 0.22,
    seat: [0, 0.78, -0.35],
    exit: [-1.0, 0, -0.2],
    tool: { name: 'deck', on: 'BLADES ON', off: 'BLADES UP' },
    camera: { dist: 4.4, height: 1.9 },
    reach: 1.9,
  },
  // A small skid-steer loader: turns on the spot, X lifts the bucket.
  skidsteer: {
    kind: 'skidsteer',
    name: 'Skid steer',
    mass: 2900,
    com: [0, 0.6, -0.15],
    inertia: [1600, 1500, 1200],
    boxes: [
      [0, 1.1, -0.1, 0.6, 0.62, 0.95], // body, cab, engine
      [0, 0.5, 1.2, 0.86, 0.3, 0.22], // bucket (lowered)
    ],
    wheels: [
      { x: -0.66, y: 0.57, z: 0.5, radius: 0.37, width: 0.3, steer: false, drive: 'always' },
      { x: 0.66, y: 0.57, z: 0.5, radius: 0.37, width: 0.3, steer: false, drive: 'always' },
      { x: -0.66, y: 0.57, z: -0.5, radius: 0.37, width: 0.3, steer: false, drive: 'always' },
      { x: 0.66, y: 0.57, z: -0.5, radius: 0.37, width: 0.3, steer: false, drive: 'always' },
    ],
    suspension: { rest: 0.2, travel: 0.08, stiffness: 50, compression: 3.6, relaxation: 4.2, maxForce: 60000 },
    engine: { maxForce: 22_000, power: 45_000, topSpeed: 4.2, reverseSpeed: 3.5, coastBrake: 9000 },
    switchable4wd: false,
    brakeForce: 26000,
    handbrakeForce: 20000,
    steerMax: 0,
    steerRate: 1,
    steerFadeSpeed: 3,
    grip: 1.0,
    sideStiffness: 0.35,
    wadeDepth: 0.6,
    seat: [0, 1.0, -0.08],
    exit: [-1.5, 0, -0.1],
    skid: { yawRate: 1.6 },
    tool: { name: 'arms', on: 'BUCKET UP', off: 'BUCKET DOWN' },
    camera: { dist: 6.5, height: 2.8 },
    reach: 2.4,
  },
}

const TRUCK = BASE_SPECS.truck

export const SPECS: Record<VehicleKind, VehicleSpec> = {
  ...BASE_SPECS,
  // Newer pickup: same frame as the old truck, more power, a little more grip.
  pickup: {
    ...TRUCK,
    kind: 'pickup',
    name: 'Red pickup',
    mass: 2500,
    engine: { ...TRUCK.engine, maxForce: 15_000, power: 210_000, topSpeed: 34 },
    grip: 1.05,
  },
  // Flatbed farm truck with a bale on the deck: heavy, slow to get going, high centre of mass.
  flatbed: {
    ...TRUCK,
    kind: 'flatbed',
    name: 'Flatbed truck',
    mass: 3300,
    com: [0, 0.85, 0.05],
    inertia: [4200, 4500, 1400],
    boxes: [
      ...TRUCK.boxes.slice(0, 3), // frame, cab, hood
      [0, 1.12, -1.55, 1.05, 0.08, 1.15], // deck
      [0, 1.62, -0.45, 1.0, 0.45, 0.04], // headache rack
      [0, 1.93, -1.6, 0.62, 0.72, 0.72], // the bale
    ],
    engine: { ...TRUCK.engine, maxForce: 15_000, power: 120_000, topSpeed: 25, coastBrake: 2400 },
    brakeForce: 24000,
    wadeDepth: 0.85,
  },
}


/**
 * Where each one is parked when the farm loads: x, z, heading in radians (0 = facing north, -z).
 * All in a row on the open grass west of the house, by the end of the driveway, facing north
 * (the UTV and ATV facing south, where the pole shed stood)
 * with a clear run ahead (checked by `npm run check:vehicles -- park`).
 */
export const PARKED: { kind: VehicleKind; x: number; z: number; heading: number }[] = [
  { kind: 'utv', x: -141.5, z: -538, heading: Math.PI }, // nose to the yard
  { kind: 'atv', x: -146.5, z: -538, heading: Math.PI },
  { kind: 'pickup', x: -153, z: -538, heading: 0 },
  { kind: 'truck', x: -160, z: -538, heading: 0 },
  // West of the chicken coop (world/chickens/coop.ts), which stands where the row used to go on.
  { kind: 'flatbed', x: -176.5, z: -541, heading: 0 },
  { kind: 'tractor', x: -182.5, z: -540, heading: 0 },
  // The new rides (2026-12-12): the golf cart, skid steer and bike on past the tractor, the mower
  // beside the UTV by the yard. Added at the end: the shared farm names vehicles by their place in this list.
  { kind: 'dirtbike', x: -205.5, z: -540, heading: 0 },
  { kind: 'golfcart', x: -196.5, z: -540, heading: 0 },
  { kind: 'mower', x: -136.5, z: -538, heading: Math.PI },
  { kind: 'skidsteer', x: -201, z: -540, heading: 0 },
]
