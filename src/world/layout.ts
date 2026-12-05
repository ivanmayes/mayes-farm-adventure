/**
 * Farm layout in world meters.
 *
 * Axes: x = east, z = south (north is -z), y = up. The origin is the centre
 * of the terrain tile, whose real-world position is in public/terrain/meta.json.
 *
 * Generated data:
 *   farm-boundary.json  property line, from Ivan's Google Earth polygon (npm run boundary)
 *   creeks.json         drainage lines traced from the USGS elevation (npm run creeks)
 *
 * Hand-placed (from the Google Earth aerial, accurate to ~10 m): buildings,
 * roads, ponds, tree lines. Building shapes are placeholders until we model
 * them from photos.
 */
import boundaryJson from './farm-boundary.json'
import creeksJson from './creeks.json'

export type Vec2 = [x: number, z: number]

export type CropKind = 'corn' | 'wheat' | 'soy' | 'hay' | 'plowed' | 'pasture'

export interface Field {
  id: string
  center: Vec2
  /** Width (along local x) and depth (along local z) in meters. */
  size: Vec2
  rotation: number
  crop: CropKind
  rowAngle?: number
  /** Draw a textured crop surface. Off for pastures that the ground already covers. */
  surface?: boolean
  /** Round bales to scatter (hay / pasture). */
  bales?: number
}

export type BuildingKind = 'farmhouse' | 'barn' | 'silo' | 'shed' | 'grainBin' | 'coop'

export interface Building {
  id: string
  kind: BuildingKind
  position: Vec2
  rotation: number
  scale?: number
}

export interface Pond {
  id: string
  center: Vec2
  radius: Vec2
  rotation?: number
}

export interface Path {
  id: string
  points: Vec2[]
  width: number
  kind: 'gravel' | 'dirt' | 'paved'
  fenced?: boolean
}

export interface Creek {
  id: string
  points: Vec2[]
  /** Upstream catchment area in m² at each point; bigger = wider creek. */
  flow: number[]
}

export interface FarmLayout {
  /** Property boundary polygon. */
  boundary: Vec2[]
  /** Where the camera starts. */
  farmstead: Vec2
  fields: Field[]
  buildings: Building[]
  ponds: Pond[]
  paths: Path[]
  creeks: Creek[]
  treeLines: { id: string; points: Vec2[]; spacing: number }[]
  fences: { id: string; points: Vec2[] }[]
  /** Open (non-forest) areas outside the boundary, e.g. neighbours' fields. */
  clearings: Vec2[][]
}

/** Catchment (m²) above which a drainage line holds visible water. */
export const CREEK_WATER_FLOW = 900_000
/** Catchment above which a drainage line gets a band of streamside trees. */
export const CREEK_TREE_FLOW = 250_000

export const layout: FarmLayout = {
  boundary: boundaryJson.points as Vec2[],
  farmstead: [-140, -560],

  fields: [
    { id: 'north-hay', center: [80, -470], size: [260, 90], rotation: -0.45, crop: 'hay', surface: false, bales: 18 },
    { id: 'middle-pasture', center: [130, -120], size: [150, 180], rotation: 0.6, crop: 'pasture', surface: false, bales: 6 },
    { id: 'south-hay', center: [300, 230], size: [220, 140], rotation: 0.45, crop: 'hay', surface: false, bales: 14 },
    { id: 'southwest-pasture', center: [-160, 560], size: [260, 140], rotation: 0.1, crop: 'pasture', surface: false, bales: 5 },
  ],

  buildings: [
    { id: 'house', kind: 'farmhouse', position: [-165, -594], rotation: 0.15 },
    { id: 'garage', kind: 'shed', position: [-128, -518], rotation: 0.15, scale: 0.45 },
    { id: 'workshop', kind: 'coop', position: [-82, -532], rotation: 0.15, scale: 2.2 },
    { id: 'barn', kind: 'barn', position: [141, -576], rotation: Math.PI / 2 - 0.15 },
  ],

  ponds: [
    { id: 'house-pond', center: [-294, -628], radius: [14, 10] },
    { id: 'big-pond', center: [372, 496], radius: [22, 16], rotation: 0.3 },
    { id: 'west-pond', center: [-157, 632], radius: [16, 13] },
    { id: 'middle-pond', center: [11, 424], radius: [12, 10] },
    { id: 'east-pond', center: [397, 164], radius: [11, 9] },
    { id: 'southeast-pond', center: [399, 645], radius: [9, 8] },
  ],

  paths: [
    {
      id: 'county-road',
      points: [
        [616, -836], [504, -768], [393, -714], [327, -669], [281, -615], [188, -561], [57, -498], [-45, -417],
        [-110, -382], [-184, -400], [-277, -464], [-341, -574], [-424, -656], [-516, -711], [-609, -730], [-683, -748],
        [-900, -790], [-1200, -820],
      ],
      width: 6,
      kind: 'gravel',
    },
    { id: 'driveway', points: [[-341, -588], [-257, -577], [-174, -563], [-128, -536]], width: 3.5, kind: 'gravel' },
    { id: 'barn-lane', points: [[-82, -539], [21, -553], [141, -570], [281, -615]], width: 3.5, kind: 'dirt' },
  ],

  creeks: creeksJson as Creek[],

  treeLines: [
    { id: 'hedgerow-1', points: [[143, 171], [476, 318]], spacing: 7 },
    { id: 'hedgerow-2', points: [[170, 298], [281, 366]], spacing: 7 },
    { id: 'hedgerow-3', points: [[310, 90], [494, 328]], spacing: 7 },
    { id: 'hedgerow-4', points: [[189, 226], [429, 382]], spacing: 7 },
    { id: 'yard-trees', points: [[-220, -620], [-200, -560], [-150, -640]], spacing: 18 },
  ],

  fences: [],

  clearings: [],
}
