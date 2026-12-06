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
  kind: 'gravel' | 'dirt' | 'paved' | 'track'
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

  // Positions traced from the USGS aerial (data/usgs-aerial-*.jpg), ~2 m accuracy.
  // Which building is which is our best reading of the photo (A-F on
  // farmstead-buildings.png); shapes are still placeholders.
  buildings: [
    { id: 'barn', kind: 'barn', position: [-164, -599], rotation: Math.PI / 2 - 0.15, scale: 0.75 }, // A: grey roof, gravel pad
    { id: 'house', kind: 'farmhouse', position: [-129, -521], rotation: 0.15 }, // B: in the yard trees
    { id: 'shop', kind: 'shed', position: [-74, -537], rotation: 0.3, scale: 0.55 }, // C
    { id: 'shed', kind: 'coop', position: [-189, -546], rotation: 0.15, scale: 2.4 }, // D
    { id: 'machine-shed', kind: 'shed', position: [145, -581], rotation: 1.92, scale: 1.05 }, // E: white metal roof
    { id: 'hay-shed', kind: 'coop', position: [207, -626], rotation: 0.35, scale: 2.4 }, // F
  ],

  ponds: [
    // Checked against the aerial photo and the survey (pond surfaces are flat in the DEM).
    // House pond: flat water surface in the DEM, hidden by trees in the photo.
    { id: 'house-pond', center: [-294, -628], radius: [14, 10] },
    // Middle pond: pale water in the photo, flat in the DEM.
    { id: 'middle-pond', center: [8, 436], radius: [10, 13] },
    // East pond: dark water ringed by trees in the photo.
    { id: 'east-pond', center: [397, 164], radius: [11, 9] },
    // The neighbour's pond just past the south fence: open water with a dam on its north side.
    { id: 'south-pond', center: [-395, 933], radius: [30, 22] },
    // Removed (no water in the photo and no flat surface in the DEM): big pond (372, 496),
    // west pond (-157, 632). A bare patch in the woods at (397, 660) may be a dry or new pond.
  ],

  paths: [
    {
      id: 'county-road',
      // East of the driveway, re-traced from the bare-ground mask of the aerial photo (ground.bin);
      // the hand-placed line was up to 40 m south of the real road across the hay field.
      points: [
        [616, -836], [555, -835], [504, -819], [464, -794], [420, -772], [376, -744], [335, -705],
        [297, -657], [266, -613], [221, -585], [174, -562], [129, -544], [84, -525], [36, -504],
        [-9, -476], [-49, -443], [-83, -409], [-123, -383], [-173, -391], [-217, -419], [-256, -450],
        [-288, -487], [-316, -530], [-342, -573], [-375, -614], [-411, -651], [-424, -656], [-516, -711],
        [-609, -730], [-683, -748],
        [-900, -790], [-1200, -820],
      ],
      width: 6,
      kind: 'gravel',
    },
    { id: 'driveway', points: [[-341, -588], [-257, -577], [-174, -563], [-128, -536]], width: 3.5, kind: 'gravel' },
    // Grass lane from the shop up the clearing to the machine shed, and the shed's spur down to the road.
    { id: 'barn-lane', points: [[-74, -547], [-35, -562], [20, -576], [80, -588], [128, -590]], width: 3.5, kind: 'dirt' },
    { id: 'shed-spur', points: [[118, -574], [108, -552], [101, -530]], width: 3.5, kind: 'dirt' },
    // Track from the yard up to the north pasture.
    { id: 'pasture-lane', points: [[-150, -572], [-120, -602], [-85, -632], [-45, -662]], width: 3, kind: 'track' },
    // Hay roads: two tyre ruts worn into the grass, from the barn down the valley.
    { id: 'hay-track', points: [[30, -578], [40, -545], [52, -505], [84, -425], [104, -350], [112, -320], [126, -240], [134, -160], [150, -90], [214, 0], [262, 80], [292, 160], [300, 232]], width: 3.4, kind: 'track' },
  ],

  creeks: creeksJson as Creek[],

  // Hedgerows and yard trees now come from the aerial photo's tree cover (trees.bin).
  treeLines: [],

  // Cross fences splitting the valley into hay ground and pastures (placeholders until we walk them).
  // Each is clipped to the property line; gaps for roads, gates and creeks are cut in world/fences.ts.
  fences: [
    { id: 'north-cross', points: [[-620, -372], [300, -372]] },
    { id: 'south-cross', points: [[-140, 58], [460, 58]] },
  ],

  clearings: [],
}
