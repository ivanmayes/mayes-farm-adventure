/**
 * Converts a real elevation GeoTIFF (e.g. a USGS 3DEP 1 m DEM tile, or a
 * LiDAR-derived DEM from a survey) into the game's heightmap format.
 *
 *   npm run terrain:dem -- --in data/farm-dem.tif [--size 1200] [--samples 513]
 *                         [--center 512345.6,4567890.1]
 *
 *   --in       GeoTIFF with one band of elevations in meters.
 *   --size     Edge length of the square area to cut out, in meters (default: whole raster).
 *   --samples  Grid resolution of the output (default 513; 1025 for 1 m data over ~1 km).
 *   --center   Centre of the cut-out in the raster's own coordinates
 *              (UTM easting,northing for 3DEP 1 m tiles; lon,lat for geographic rasters).
 *   --center-lonlat  Centre as lon,lat (e.g. from Google Earth), for UTM rasters.
 *
 * Works with projected rasters in meters (3DEP 1 m, most survey DEMs) and with
 * geographic rasters in degrees (3DEP 1/3 arc-second), which are converted
 * using the latitude of the tile centre.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fromArrayBuffer } from 'geotiff'
import { encodeHeights, type HeightmapMeta } from '../src/terrain/heightmap.ts'
import { lonLatToUtm, utmZoneFromEpsg } from '../src/world/geo.ts'

const { values } = parseArgs({
  options: {
    in: { type: 'string' },
    size: { type: 'string' },
    samples: { type: 'string', default: '513' },
    center: { type: 'string' },
    'center-lonlat': { type: 'string' },
  },
})
if (!values.in) {
  console.error('Usage: npm run terrain:dem -- --in path/to/dem.tif [--size meters] [--samples 513] [--center x,y]')
  process.exit(1)
}

const file = readFileSync(resolve(values.in))
const tiff = await fromArrayBuffer(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
const image = await tiff.getImage()
const W = image.getWidth()
const H = image.getHeight()
const [originX, originY] = image.getOrigin()
const [resX, resY] = image.getResolution() // resY is negative for north-up rasters
const noData = image.getGDALNoData()
const geoKeys = image.getGeoKeys() ?? {}
const geographic = !geoKeys.ProjectedCSTypeGeoKey && !!geoKeys.GeographicTypeGeoKey
const [band] = (await image.readRasters({ interleave: false })) as unknown as ArrayLike<number>[]

// Meters per raster unit along x and y.
const centreRasterX = originX + (resX * W) / 2
const centreRasterY = originY + (resY * H) / 2
const latForScale = geographic ? centreRasterY : 0
const mPerUnitX = geographic ? 111_320 * Math.cos((latForScale * Math.PI) / 180) : 1
const mPerUnitY = geographic ? 110_574 : 1

const fullWidthM = Math.abs(resX * W) * mPerUnitX
const fullHeightM = Math.abs(resY * H) * mPerUnitY
const sizeM = values.size ? Number(values.size) : Math.min(fullWidthM, fullHeightM)
const samples = Number(values.samples)
const epsg = Number(geoKeys.ProjectedCSTypeGeoKey ?? geoKeys.GeographicTypeGeoKey)
const zone = utmZoneFromEpsg(epsg)
let [cx, cy] = values.center ? values.center.split(',').map(Number) : [centreRasterX, centreRasterY]
let centreLonLat: [number, number] | undefined
if (values['center-lonlat']) {
  const [lon, lat] = values['center-lonlat'].split(',').map(Number)
  centreLonLat = [lon, lat]
  if (geographic) [cx, cy] = [lon, lat]
  else if (zone) ({ easting: cx, northing: cy } = lonLatToUtm(lon, lat, zone))
  else throw new Error(`--center-lonlat needs a UTM or geographic raster, got EPSG:${epsg}`)
}

const valid = (v: number) => Number.isFinite(v) && v !== noData && v > -1000
const pixel = (px: number, py: number) => {
  const x = Math.min(Math.max(px, 0), W - 1)
  const y = Math.min(Math.max(py, 0), H - 1)
  return band[y * W + x]
}
/** Bilinear sample at fractional pixel coordinates, skipping nodata. */
const sample = (fx: number, fy: number): number => {
  const x0 = Math.floor(fx), y0 = Math.floor(fy)
  const tx = fx - x0, ty = fy - y0
  const pts = [
    [pixel(x0, y0), (1 - tx) * (1 - ty)],
    [pixel(x0 + 1, y0), tx * (1 - ty)],
    [pixel(x0, y0 + 1), (1 - tx) * ty],
    [pixel(x0 + 1, y0 + 1), tx * ty],
  ]
  let sum = 0, w = 0
  for (const [v, wt] of pts) if (valid(v)) { sum += v * wt; w += wt }
  return w > 0 ? sum / w : NaN
}

const elev = new Float32Array(samples * samples)
let missing = 0
for (let r = 0; r < samples; r++) {
  for (let c = 0; c < samples; c++) {
    // Row 0 = north edge, column 0 = west edge.
    const dxM = -sizeM / 2 + (c / (samples - 1)) * sizeM
    const dyM = sizeM / 2 - (r / (samples - 1)) * sizeM
    const rx = cx + dxM / mPerUnitX
    const ry = cy + dyM / mPerUnitY
    const v = sample((rx - originX) / resX, (ry - originY) / resY)
    if (!Number.isFinite(v)) missing++
    elev[r * samples + c] = v
  }
}

// Fill holes (nodata, outside the raster) with the mean of valid values.
if (missing > 0) {
  let sum = 0, n = 0
  for (const v of elev) if (Number.isFinite(v)) { sum += v; n++ }
  const fill = n ? sum / n : 0
  for (let i = 0; i < elev.length; i++) if (!Number.isFinite(elev[i])) elev[i] = fill
  console.warn(`Warning: ${missing} samples had no data and were filled with ${fill.toFixed(1)} m`)
}

const { raw, min, max } = encodeHeights(elev)
const meta: HeightmapMeta = {
  width: samples,
  depth: samples,
  sizeX: sizeM,
  sizeZ: sizeM,
  minHeight: min,
  maxHeight: max,
  baseHeight: min,
  source: `DEM ${values.in}`,
  origin: geographic
    ? { lat: cy, lon: cx, crs: `EPSG:${epsg}` }
    : { lat: centreLonLat?.[1], lon: centreLonLat?.[0], crs: `EPSG:${epsg}`, utmZone: zone, easting: cx, northing: cy },
}

const outDir = resolve(import.meta.dirname, '../public/terrain')
mkdirSync(outDir, { recursive: true })
writeFileSync(resolve(outDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n')
writeFileSync(resolve(outDir, 'heights.bin'), Buffer.from(raw.buffer))
console.log(
  `Wrote ${samples}x${samples} heightmap covering ${sizeM.toFixed(0)} m, ` +
    `elevation ${min.toFixed(1)}-${max.toFixed(1)} m (${((sizeM / (samples - 1))).toFixed(2)} m per sample)`,
)
