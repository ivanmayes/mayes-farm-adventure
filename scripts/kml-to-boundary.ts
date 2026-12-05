/**
 * Turns a Google Earth KML export of the property boundary into game meters,
 * using the terrain tile's real-world origin from public/terrain/meta.json.
 *
 *   npm run boundary -- --in data/farm-boundary.kml
 *
 * Writes src/world/farm-boundary.json: { name, points: [[x, z], ...] }.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type { HeightmapMeta } from '../src/terrain/heightmap.ts'
import { lonLatToUtm } from '../src/world/geo.ts'

const { values } = parseArgs({ options: { in: { type: 'string', default: 'data/farm-boundary.kml' } } })
const kml = readFileSync(resolve(values.in!), 'utf8')
const meta: HeightmapMeta = JSON.parse(readFileSync(resolve(import.meta.dirname, '../public/terrain/meta.json'), 'utf8'))
const o = meta.origin
if (!o?.easting || !o.northing || !o.utmZone) throw new Error('meta.json has no UTM origin; run terrain:dem with a UTM raster first')

const placemarks = [...kml.matchAll(/<Placemark[\s\S]*?<\/Placemark>/g)].map((m) => m[0])
const polys = placemarks.flatMap((pm) => {
  const name = pm.match(/<name>([\s\S]*?)<\/name>/)?.[1]?.trim() ?? 'boundary'
  const coords = pm.match(/<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/)?.[1]
  if (!coords) return []
  const points = coords
    .trim()
    .split(/\s+/)
    .map((t) => t.split(',').map(Number))
    .map(([lon, lat]) => {
      const { easting, northing } = lonLatToUtm(lon, lat, o.utmZone)
      // x = east, z = south
      return [+(easting - o.easting!).toFixed(2), +(-(northing - o.northing!)).toFixed(2)]
    })
  return [{ name, points }]
})
if (!polys.length) throw new Error('No polygon found in the KML')

const out = resolve(import.meta.dirname, '../src/world/farm-boundary.json')
writeFileSync(out, JSON.stringify(polys[0], null, 2) + '\n')
const xs = polys[0].points.map((p) => p[0]), zs = polys[0].points.map((p) => p[1])
console.log(
  `Wrote ${polys[0].points.length} boundary points; x ${Math.min(...xs).toFixed(0)}..${Math.max(...xs).toFixed(0)} m, ` +
    `z ${Math.min(...zs).toFixed(0)}..${Math.max(...zs).toFixed(0)} m`,
)
