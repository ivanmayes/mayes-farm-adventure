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
import { FIELD_FENCES } from './fieldFences'
import { FARMSTEAD_FENCES } from './farmsteadFences'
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
  /**
   * The field's true edge, traced from the aerial, when the rectangle is only a rough fit.
   * Hay, bales, grazing and the map use it; `center`, `size` and `rotation` stay as the field's rough box.
   */
  outline?: Vec2[]
}

export type BuildingKind = 'farmhouse' | 'barn' | 'silo' | 'shed' | 'grainBin' | 'coop' | 'poleShed' | 'hayBarn' | 'workshop'

export interface Building {
  id: string
  kind: BuildingKind
  position: Vec2
  rotation: number
  scale?: number
  /** Real wall footprint in metres, [width (local x), length (local z)]; stretches the model to fit. */
  size?: [number, number]
  /** Roof colour seen from above (sharp aerial), when it differs from the model's default. */
  roof?: string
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
  /** How it crosses a creek: a concrete low-water slab (default) or a natural gravel ford. */
  ford?: 'slab' | 'gravel'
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
  /** Patches with no grass or standing hay: a mini game's bed or pad. Centre and half size (x, z), metres. */
  bare: { id: string; center: Vec2; half: Vec2 }[]
}

/** Catchment (m²) above which a drainage line holds visible water. */
// Lowered from 900k (2026-12-06): Ivan saw the creeks go dry where they hold water in real life.
// Small creeks start as a narrow, shallow trickle that fades in (world/water.ts).
export const CREEK_WATER_FLOW = 400_000
/** Catchment above which a drainage line gets a band of streamside trees. */
export const CREEK_TREE_FLOW = 250_000

export const layout: FarmLayout = {
  boundary: boundaryJson.points as Vec2[],
  farmstead: [-140, -560],

  fields: [
    // The lens-shaped meadow south of the county road, 11.1 acres, traced from the USGS aerial
    // (haying thread, 2026-12-06): a narrow west point at the road bend, the wide end below the machine shed.
    // Its round bales are Bale Dash's (src/games/haying/), so none are scattered here.
    {
      id: 'north-hay', center: [80, -470], size: [260, 90], rotation: -0.45, crop: 'hay', surface: false,
      outline: [
        [-88, -400], [-57, -436], [-18, -471], [37, -504], [80, -521], [130, -541], [189, -564], [226, -578], [230, -545],
        [218, -494], [197, -436], [181, -396], [138, -383], [91, -377], [52, -361], [13, -340], [-26, -318], [-73, -313], [-92, -346],
      ],
    },
    { id: 'middle-pasture', center: [130, -120], size: [150, 180], rotation: 0.6, crop: 'pasture', surface: false, bales: 6 },
    { id: 'south-hay', center: [300, 230], size: [220, 140], rotation: 0.45, crop: 'hay', surface: false, bales: 14 },
    { id: 'southwest-pasture', center: [-160, 560], size: [260, 140], rotation: 0.1, crop: 'pasture', surface: false, bales: 5 },
  ],

  // Footprints, headings and roof colours traced from the sharp aerial (0.4 m mosaic, 2026-12-06).
  // Shapes are still the placeholder models, stretched to the real footprint.
  buildings: [
    // Big barn: a tall open pole barn with a mauve metal roof on a gravel pad, set diagonally, its
    // southeast gable end open toward the workshop (Ivan, 2026-12-07). Real size: world/bigBuildings.ts.
    { id: 'barn', kind: 'hayBarn', position: [-165.9, -600.4], rotation: 0.798, roof: '#7a6260' },
    // Lodge house: modelled at real size in Blender (scripts/blender/buildings/lodge.py) from Ivan's room
    // layout and photos: log walls, east-west main gable crossed by the great room gable, porch south,
    // covered workshop north. The model's own frame: x east, z south, origin here.
    { id: 'house', kind: 'farmhouse', position: [-126.4, -519], rotation: 0, roof: '#80625c' },
    // Workshop: an open, empty metal warehouse, about 16 x 17 m to the roof edges in the sharp aerial,
    // ridge east-west, big door in the west end (Ivan, 2026-12-07). Real size: world/bigBuildings.ts.
    { id: 'shop', kind: 'workshop', position: [-73, -537.9], rotation: -1.4, roof: '#76655f' },
    // West of the coop, where the little red shed stood: a copy of the open pole shed, open to the west
    // (Ivan, 2026-12-07: "take this shed's model and place it in place of this red barn ... face it west").
    { id: 'pole-shed-west', kind: 'poleShed', position: [-191.7, -548.7], rotation: -Math.PI / 2 },
    // Machine shed: long galvanised roof, about 30 x 10.5 m.
    { id: 'machine-shed', kind: 'shed', position: [145.3, -581.1], rotation: 1.97, size: [10.5, 29.9], roof: '#c9c5ba' },
    // (The "hay shed" read from the old USGS photo at (207,-626) is just trees in the sharp tiles.)
    // (The pole shed at the west end of the gravel yard was taken out at Ivan's ask, 2026-12-07.)
  ],

  ponds: [
    // Checked against sharp Google satellite tiles (z19, ~0.3 m/px, 2026-12-06; mosaic in project files
    // farm-adventure/aerial-hi/). The 3DEP survey predates some ponds, so a pond need not be flat in the DEM.
    // House pond: green water in the sharp tiles, about 27 m across in the open and running on under
    // the trees on its east bank (Ivan's photos, 2026-12-06: bigger than we had, trees east, open west).
    { id: 'house-pond', center: [-291, -627], radius: [17, 14] },
    // Yard pond between the house and the big barn: a green pond in the photo (Ivan, 2026-12-06).
    { id: 'yard-pond', center: [-124, -582], radius: [10, 8] },
    // Middle pond: pale water in the photo, flat in the DEM.
    { id: 'middle-pond', center: [8, 436], radius: [10, 13] },
    // East pond: dark water ringed by trees in the photo.
    { id: 'east-pond', center: [397, 164], radius: [11, 9] },
    // Big pond: open water with a bare dam ring in the south pasture (missing from the older USGS photo).
    { id: 'big-pond', center: [369, 505], radius: [20, 12] },
    // West pond: small stock pond with a dam ring at the edge of the southwest pasture.
    { id: 'west-pond', center: [-157, 645], radius: [7, 12] },
    // Woods pond: dark water under the trees east of the big pond.
    { id: 'woods-pond', center: [394, 660], radius: [8, 11] },
    // The neighbour's pond just past the south fence: open water with a dam on its north side.
    { id: 'south-pond', center: [-395, 933], radius: [30, 22] },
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
    // Farmstead roads, traced from the sharp tiles so they all join up: the drive comes in from the
    // county road, runs through the gravel yard between the house and the shop, and ends at the shop.
    { id: 'driveway', points: [[-355, -591], [-341, -588], [-257, -577], [-220, -568], [-190, -560], [-160, -550], [-140, -542], [-110, -538], [-86, -540]], width: 4, kind: 'gravel' },
    // The gravel yard between the house and the shop: a wide patch, not just the drive's width.
    { id: 'yard', points: [[-150, -543], [-120, -541], [-94, -541], [-84, -537.5]], width: 12, kind: 'gravel' }, // runs up to the workshop's west door
    // Gravel strip along the top of the yard past the shop, then the grass lane through the trees to the
    // machine shed, and the shed's spur down to the county road.
    { id: 'barn-lane', points: [[-140, -546], [-110, -551], [-80, -553], [-52, -555], [-35, -562], [20, -576], [80, -588], [128, -590]], width: 3.5, kind: 'dirt' },
    { id: 'shed-spur', points: [[128, -590], [118, -574], [108, -552], [101, -530]], width: 3.5, kind: 'dirt' },
    // Track from the yard north between the barn and the yard pond, then up to the north pasture.
    { id: 'pasture-lane', points: [[-152, -548], [-150, -570], [-147, -588], [-136, -598], [-120, -610], [-100, -622], [-85, -632], [-45, -662]], width: 3, kind: 'track' },
    // Valley track: two tyre ruts from the county road, under the trees and across the creek ford,
    // down the west side of the valley past the corral to the south pastures. Traced from the sharp
    // tiles; the stretches hidden under the tree line join the ends seen on either side (Ivan, 2026-12-06).
    // West ford: the gap in the creek's tree line with a gravel bar, seen in Ivan's 2019 winter
    // imagery (data/leafoff-2019-0.4m.jpg), from the county road to the southwest pasture.
    { id: 'west-ford', points: [
      [-298, -502], [-330, -470], [-370, -452], [-396, -440], [-402, -428], [-404, -410], [-410, -385], [-425, -355],
    ], width: 3.4, kind: 'track', ford: 'gravel' },
    // East ford (Ivan, 2026-12-07): a light track from the east pasture across creek-19 into the
    // north hay field, through a gate in the fence on each bank. Shallow gravel ford for the vehicles.
    { id: 'east-ford', points: [[312, -543], [292, -540], [276, -539], [264, -539], [251, -539], [238, -538], [222, -535], [206, -531]], width: 3, kind: 'track', ford: 'gravel' },
    { id: 'hay-track', points: [
      [-97, -398], [-96, -365], [-102, -340], [-115, -318], [-124, -298], [-121, -270], [-109, -244],
      [-96, -210], [-84, -175], [-69, -131], [-55, -105], [-41, -81], [-29, -60], [0, -25], [30, -5],
      [45, 10], [55, 25], [62, 40], [70, 57], [80, 82], [92, 125], [100, 145], [107, 175], [120, 195],
      [132, 205], [157, 220], [195, 240], [232, 270], [260, 282],
    ], width: 3.4, kind: 'track' },
  ],

  creeks: creeksJson as Creek[],

  // Hedgerows and yard trees now come from the aerial photo's tree cover (trees.bin).
  treeLines: [],

  // Pasture fences along the tree lines, traced from the sharp aerial (scripts/field-fences.ts).
  // Each is clipped to the property line; gates and cattle guards are cut where roads cross (world/fences.ts).
  // Plus the farmstead fences round the barns, yard pond and house (farmsteadFences.ts).
  fences: [...FIELD_FENCES, ...FARMSTEAD_FENCES],

  clearings: [],

  // Garden Guard's bed and start ring on the north hay field (src/games/whack/rules.ts BED, START).
  bare: [
    { id: 'garden-guard', center: [62, -481.5], half: [5.6, 7.2] },
    // The hens have scratched the ground bare round their coop (world/chickens/coop.ts).
    { id: 'chicken-yard', center: [-167.8, -534], half: [3.2, 2.8] },
  ],
}
