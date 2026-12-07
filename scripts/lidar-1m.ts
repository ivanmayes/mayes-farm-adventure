/**
 * Resamples the USGS 1 m lidar DEM tile over the farm to game coordinates, for scripts/bluff-ledges.py.
 *
 *   curl -o /tmp/lidar/tile.tif https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/AR_North_Corridor_B1_2017/TIFF/USGS_one_meter_x44y400_AR_North_Corridor_B1_2017.tif
 *   node tools/run-in-vite.mjs scripts/lidar-1m.ts        (writes /tmp/lidar/farm1m.f32)
 *   python3 scripts/bluff-ledges.py /tmp/lidar/farm1m.f32 public/terrain/bluffs.json
 *
 * Output: 2401 x 2401 float32, metres above meta.baseHeight, row = z + 1200, column = x + 1200.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fromArrayBuffer } from 'geotiff'
const file = readFileSync('/tmp/lidar/tile.tif')
const tiff = await fromArrayBuffer(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
const img = await tiff.getImage()
const [ox, oy] = img.getOrigin(), [rx, ry] = img.getResolution()
console.log('size', img.getWidth(), img.getHeight(), 'origin', ox, oy, 'res', rx, ry, 'nodata', img.getGDALNoData())
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const cx = meta.origin.easting, cy = meta.origin.northing, base = meta.baseHeight
// Game x in [-1200,1200] at 1 m: column = (cx + x - ox)/rx ; row = (oy - (cy - z))/(-ry)
const N = 2401
const c0 = Math.floor((cx - 1200 - ox) / rx), r0 = Math.floor((oy - (cy + 1200)) / -ry)
const win = [c0 - 1, r0 - 1, c0 + N + 2, r0 + N + 2]
const [band] = (await img.readRasters({ window: win, interleave: false })) as any
const W = win[2] - win[0]
const out = new Float32Array(N * N)
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = -1200 + i, z = -1200 + j
  const fc = (cx + x - ox) / rx - 0.5 - win[0], fr = (oy - (cy - z)) / -ry - 0.5 - win[1]
  const a = Math.floor(fc), b = Math.floor(fr), tx = fc - a, ty = fr - b
  const v = (p: number, q: number) => band[q * W + p]
  out[j * N + i] = (v(a, b) * (1 - tx) * (1 - ty) + v(a + 1, b) * tx * (1 - ty) + v(a, b + 1) * (1 - tx) * ty + v(a + 1, b + 1) * tx * ty) - base
}
writeFileSync('/tmp/lidar/farm1m.f32', Buffer.from(out.buffer))
console.log('done', out[1200 * N + 1200])
