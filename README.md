# Farm Adventure

A 3D web game set on the family farm in the Arkansas Ozarks. Phase 1 is the
environment: the real terrain, creeks and bluff lines, built from USGS survey
data, with a free-fly camera and an automatic tour.

## Run it

```bash
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173).

### Controls

| Input | Action |
| --- | --- |
| Click | mouse-look (Esc releases the mouse) |
| W A S D / arrows | fly |
| E or Space / Q or C | up / down |
| Shift | fly faster |
| Scroll | change base speed |
| T | start/stop the tour |
| R | back to the start view |

On a phone or tablet you get a joystick plus Up/Down buttons, and you drag to look.

Share a specific view by adding `#cam=x,height,z,yawDeg,pitchDeg` to the URL,
e.g. `#cam=-60,50,330,95,-12` looks at the west bluff line.

## Tests

```bash
npm run test:e2e          # behaviour tests + screenshots of fixed views
npm run test:e2e:update   # accept new screenshots after an intended change
```

The tests run a production build in headless Chromium with software WebGL, so
no graphics card is needed. The first run on a new machine needs
`npx playwright install chromium`. Opening the game with `?test` in the URL
pauses the render loop and exposes `window.render_game_to_text()` and
`window.advanceTime(ms)`. See CLAUDE.md for how to use them.

## Stack

- Vite + React + TypeScript
- three.js through React Three Fiber, with helpers from drei
- zustand for game state
- Planned for phase 2: `@react-three/rapier` physics and `ecctrl` for the
  rigged character, vehicles and open-world controls

## Where the world comes from

All real-world data lives in `data/` and is turned into game files by scripts.
Re-run them whenever the source data changes.

| Step | Command | Input | Output |
| --- | --- | --- | --- |
| Terrain | `npm run terrain:dem -- --in data/usgs-3dep-dem.tif --size 2400 --samples 769 --center-lonlat=-93.645745,36.071185` | USGS 3DEP elevation GeoTIFF (2 m, NAD83 / UTM 15N) | `public/terrain/meta.json`, `heights.bin` |
| Property line | `npm run boundary -- --in data/farm-boundary.kml` | Google Earth KML export | `src/world/farm-boundary.json` |
| Creeks | `npm run creeks` | the heightmap | `src/world/creeks.json` |
| Aerial photo (optional) | `npm run aerial -- --in data/usgs-aerial-z16-….jpg` | stitched USGS imagery tiles | `public/terrain/aerial.jpg`, `trees.bin` |

- **Creeks** are traced by simulating where rain runs off the real elevation
  (flow accumulation). Bigger catchment means a wider channel. Channels over
  about 0.9 km² of catchment get visible water.
- **Bluffs** are any terrain steeper than 28°. They're drawn as limestone with
  bedding bands, given outcrop slabs and talus boulders, and kept clear of
  trees. They're the natural barriers, and later the climbing routes.
- **Forest and pasture**: until the aerial photo is added, everything outside
  the property line is forest, and the farm gets trees along creeks,
  hedgerows and scattered clumps. With `trees.bin` present, trees follow the
  real canopy instead.
- **Buildings, roads and ponds** are placed by hand in `src/world/layout.ts`
  from the Google Earth view, accurate to about 10 m. The building models are
  placeholders until we model the real ones from photos.

Coordinates: x = east, z = south, y = up, in meters. The origin is the
centre of the terrain tile. Its real-world position is in `public/terrain/meta.json`.

## Layout

```
data/                 source survey data (DEM, KML, aerial)
scripts/              data → game converters (run with tsx)
public/terrain/       generated heightmap (+ aerial when available)
src/terrain/          heightmap format, loading, sampling
src/world/            layout, geo math, procedural textures, state
src/scene/            terrain, trees, bluffs, water, paths, fields, buildings, sky
src/controls/         fly camera + tour
src/ui/               HUD
```
