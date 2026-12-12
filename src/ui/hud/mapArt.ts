import type { Heightmap } from '../../terrain/heightmap'
import lodge from '../../world/lodgeColliders.json'
import { COOP } from '../../world/chickens/coop'
import { sampleCreekBed, sampleGround } from '../../terrain/heightmap'
import { layout, CREEK_WATER_FLOW, type Vec2 } from '../../world/layout'
import { fieldDistance } from '../../world/geometry'

/**
 * The farm map, painted once from the survey data like a hand-tinted topo sheet:
 * hillshaded ground, woods from the aerial tree cover, bluff rock, contour lines
 * every 5 m (bold every 25 m), creeks, ponds, roads, buildings and the property line.
 * The open ground takes its light and dark from the sharp aerial (grazed vs rank grass,
 * bare patches), the creek bed and gravel bars come from the 2019 winter photo, and
 * buildings are drawn at their traced footprint and roof colour.
 * Everything outside the property is washed back so the farm reads first.
 *
 * One canvas, north up, covering the whole terrain tile. The minimap and the
 * full map both draw from it.
 */

export const MAP_PX = 2048

export interface MapArt {
  canvas: HTMLCanvasElement
  /** Metres per map pixel. */
  mpp: number
  /** World (x, z) to map pixel. */
  toPx: (x: number, z: number) => [number, number]
  /** Map pixel to world (x, z). */
  toWorld: (px: number, py: number) => [number, number]
}

// Survey-sheet palette (sRGB 0-255).
const C = {
  pasture: [170, 186, 112],
  pastureLight: [196, 202, 128],
  hay: [214, 192, 112],
  woods: [86, 120, 74],
  woodsDeep: [64, 98, 62],
  rock: [176, 152, 124],
  contour: [150, 84, 46],
  water: [104, 160, 186],
  waterEdge: [58, 106, 136],
  road: [240, 226, 192],
  roadCase: [120, 92, 58],
  track: [150, 118, 74],
  roof: [168, 58, 40],
  roofGrey: [118, 112, 104],
  boundary: '#e8b04a',
  bare: [196, 170, 128],
  gravelBar: [214, 206, 184],
}

let cached: { hm: Heightmap; art: MapArt } | null = null

let painting: { hm: Heightmap; steps: Generator<void, MapArt> } | null = null

/** The painted map. Finishes any background paint on the spot if it isn't done yet. */
export function getMapArt(hm: Heightmap): MapArt {
  if (cached?.hm === hm) return cached.art
  if (painting?.hm !== hm) painting = { hm, steps: paint(hm) }
  let r = painting.steps.next()
  while (!r.done) r = painting.steps.next()
  cached = { hm, art: r.value }
  painting = null
  return r.value
}

/**
 * Paints the map in small slices between frames (a few ms each), so it's ready before the
 * HUD first needs it: the whole paint takes a second or more and used to land on the frame
 * you pressed Play. Calls `done` when it's ready.
 */
export function prewarmMapArt(hm: Heightmap, done?: () => void) {
  if (cached?.hm === hm) { done?.(); return }
  if (painting?.hm !== hm) painting = { hm, steps: paint(hm) }
  const slice = () => {
    if (cached?.hm === hm) { done?.(); return }
    if (!painting || painting.hm !== hm) return
    const end = performance.now() + 8
    let r = painting.steps.next()
    while (!r.done && performance.now() < end) r = painting.steps.next()
    if (r.done) { cached = { hm, art: r.value }; painting = null; done?.(); return }
    setTimeout(slice, 0)
  }
  setTimeout(slice, 0)
}

function inPolygon(x: number, z: number, poly: Vec2[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

function* paint(hm: Heightmap): Generator<void, MapArt> {
  const N = MAP_PX
  const { width, depth, sizeX, sizeZ } = hm.meta
  const mpp = sizeX / N
  const toPx = (x: number, z: number): [number, number] => [((x + sizeX / 2) / sizeX) * N, ((z + sizeZ / 2) / sizeZ) * N]
  const toWorld = (px: number, py: number): [number, number] => [(px / N) * sizeX - sizeX / 2, (py / N) * sizeZ - sizeZ / 2]

  // 1. Elevation per map pixel (bilinear from the survey grid).
  const elev = new Float32Array(N * N)
  const H = hm.heights
  for (let py = 0; py < N; py++) {
    if ((py & 127) === 127) yield
    const fz = ((py + 0.5) / N) * (depth - 1)
    const z0 = Math.min(Math.floor(fz), depth - 2), tz = fz - z0
    for (let px = 0; px < N; px++) {
      const fx = ((px + 0.5) / N) * (width - 1)
      const x0 = Math.min(Math.floor(fx), width - 2), tx = fx - x0
      const i = z0 * width + x0
      const a = H[i] + (H[i + 1] - H[i]) * tx
      const b = H[i + width] + (H[i + width + 1] - H[i + width]) * tx
      elev[py * N + px] = a + (b - a) * tz
    }
  }

  // Property mask at a coarse grid (the polygon test per pixel is slow), then looked up.
  const MASK = 256
  const inside = new Uint8Array(MASK * MASK)
  for (let my = 0; my < MASK; my++) for (let mx = 0; mx < MASK; mx++) {
    const [x, z] = toWorld(((mx + 0.5) / MASK) * N, ((my + 0.5) / MASK) * N)
    inside[my * MASK + mx] = inPolygon(x, z, layout.boundary) ? 1 : 0
  }

  // Hay fields: their traced outline, or their rotated rectangle.
  const hay = layout.fields.filter((f) => f.crop === 'hay')
  // Per-pixel distance to every field outline is the slowest part of the paint, so test a
  // 2 m grid once and look it up (fields are tens of metres across).
  const HAY = 1024
  const hayMask = new Uint8Array(HAY * HAY)
  if (hay.length) {
    for (let my = 0; my < HAY; my++) {
      if ((my & 31) === 31) yield
      for (let mx = 0; mx < HAY; mx++) {
      const [x, z] = toWorld(((mx + 0.5) / HAY) * N, ((my + 0.5) / HAY) * N)
      // A traced outline only needs inside / outside, not the distance to every edge.
      hayMask[my * HAY + mx] = hay.some((f) => (f.outline ? inPolygon(x, z, f.outline) : fieldDistance([x, z], f) < 0)) ? 1 : 0
    }
    }
  }
  const inHay = (x: number, z: number) => {
    const [px, py] = toPx(x, z)
    return hayMask[Math.min(HAY - 1, Math.max(0, Math.floor((py / N) * HAY))) * HAY + Math.min(HAY - 1, Math.max(0, Math.floor((px / N) * HAY)))] === 1
  }

  // Tree cover, softened (the aerial grid is 4 m cells and reads as pixels on the map), sampled bilinearly.
  const g = hm.meta.treeGrid ?? 0
  let soft: Float32Array | null = null
  if (hm.treeCover && g) {
    const src = hm.treeCover
    const tmp = new Float32Array(g * g)
    soft = new Float32Array(g * g)
    const R = 1
    for (let r = 0; r < g; r++) for (let c = 0; c < g; c++) {
      let sum = 0, n = 0
      for (let k = -R; k <= R; k++) { const cc = c + k; if (cc >= 0 && cc < g) { sum += src[r * g + cc]; n++ } }
      tmp[r * g + c] = sum / n
    }
    for (let r = 0; r < g; r++) for (let c = 0; c < g; c++) {
      let sum = 0, n = 0
      for (let k = -R; k <= R; k++) { const rr = r + k; if (rr >= 0 && rr < g) { sum += tmp[rr * g + c]; n++ } }
      soft[r * g + c] = sum / n
    }
  }
  const treeAt = (x: number, z: number) => {
    if (!soft) return 0
    const fx = ((x + sizeX / 2) / sizeX) * g - 0.5, fz = ((z + sizeZ / 2) / sizeZ) * g - 0.5
    const c0 = Math.max(0, Math.min(g - 2, Math.floor(fx))), r0 = Math.max(0, Math.min(g - 2, Math.floor(fz)))
    const tx = Math.max(0, Math.min(1, fx - c0)), tz = Math.max(0, Math.min(1, fz - r0))
    const i = r0 * g + c0
    const a = soft[i] + (soft[i + 1] - soft[i]) * tx
    const b = soft[i + g] + (soft[i + g + 1] - soft[i + g]) * tx
    return a + (b - a) * tz
  }
  const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

  // The sharp aerial's open-ground brightness, as a ratio to its average over the property's open ground.
  const gs = [0, 0, 0, 0]
  let gMean = 0
  {
    let sum = 0, n = 0
    for (let k = 0; k < 4000; k++) {
      const x = ((k % 64) / 64 - 0.5) * sizeX, z = (Math.floor(k / 64) / 64 - 0.5) * sizeZ
      if (!inPolygon(x, z, layout.boundary) || treeAt(x, z) > 0.3 || !sampleGround(hm, x, z, gs)) continue
      sum += gs[0] * 0.3 + gs[1] * 0.59 + gs[2] * 0.11; n++
    }
    gMean = n ? sum / n : 0
  }

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = N
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(N, N)
  const d = img.data
  // Light from the north-west, 45° up (the cartographer's convention).
  const lx = -0.5, ly = 0.7071, lz = -0.5
  const CI = 5, INDEX = 25

  for (let py = 0; py < N; py++) {
    if ((py & 15) === 15) yield
    for (let px = 0; px < N; px++) {
      const i = py * N + px
      const e = elev[i]
      const ex = elev[i + (px < N - 1 ? 1 : 0)] - elev[i - (px > 0 ? 1 : 0)]
      const ez = elev[i + (py < N - 1 ? N : 0)] - elev[i - (py > 0 ? N : 0)]
      // Normal of the surface (x east, z south, y up).
      const nx = -ex / (2 * mpp), nz = -ez / (2 * mpp)
      const nl = Math.hypot(nx, 1, nz)
      const shade = Math.max(0, (nx * lx + ly + nz * lz) / nl)
      const slope = Math.atan(Math.hypot(ex, ez) / (2 * mpp)) * 57.3

      const [x, z] = toWorld(px + 0.5, py + 0.5)
      const cover = treeAt(x, z)
      const tree = smooth(0.32, 0.5, cover)
      // Open ground: hay, or pasture that gets lighter and drier uphill.
      let r: number, g2: number, b: number
      if (inHay(x, z)) {
        ;[r, g2, b] = C.hay
      } else {
        const t = Math.min(1, Math.max(0, (e - 20) / 60))
        r = C.pasture[0] + (C.pastureLight[0] - C.pasture[0]) * t
        g2 = C.pasture[1] + (C.pastureLight[1] - C.pasture[1]) * t
        b = C.pasture[2] + (C.pastureLight[2] - C.pasture[2]) * t
      }
      if (gMean && sampleGround(hm, x, z, gs)) {
        // Field pattern from the photo: lighter where grazed short or dry, darker where rank.
        const ratio = Math.min(1.18, Math.max(0.82, (gs[0] * 0.3 + gs[1] * 0.59 + gs[2] * 0.11) / gMean))
        r *= ratio; g2 *= ratio; b *= ratio
        const bare = smooth(0.15, 0.6, gs[3]) * 0.8
        r += (C.bare[0] - r) * bare; g2 += (C.bare[1] - g2) * bare; b += (C.bare[2] - b) * bare
      }
      // Creek bed and gravel bars seen through the bare trees in the 2019 winter photo.
      const cb = sampleCreekBed(hm, x, z)
      const bar = smooth(0.2, 0.5, cb.bar)
      if (bar > 0) { r += (C.gravelBar[0] - r) * bar; g2 += (C.gravelBar[1] - g2) * bar; b += (C.gravelBar[2] - b) * bar }
      if (tree > 0) {
        const deep = smooth(0.5, 0.9, cover)
        const wr = C.woods[0] + (C.woodsDeep[0] - C.woods[0]) * deep
        const wg = C.woods[1] + (C.woodsDeep[1] - C.woods[1]) * deep
        const wb = C.woods[2] + (C.woodsDeep[2] - C.woods[2]) * deep
        r += (wr - r) * tree; g2 += (wg - g2) * tree; b += (wb - b) * tree
      }
      if (slope > 26) {
        const t = smooth(26, 34, slope)
        r += (C.rock[0] - r) * t; g2 += (C.rock[1] - g2) * t; b += (C.rock[2] - b) * t
      }
      // Hillshade: 0.6 in full shadow, ~0.97 on flat ground, 1.12 facing the light.
      const k = 0.6 + 0.52 * shade
      r *= k; g2 *= k; b *= k

      // Open water in the creek bed (drawn here, under the contours, so it follows the real channel).
      const bed = smooth(0.25, 0.55, cb.bed)
      if (bed > 0) { r += (C.water[0] - r) * bed; g2 += (C.water[1] - g2) * bed; b += (C.water[2] - b) * bed }

      // Contours: where the 5 m band changes against the pixel to the right or below.
      const band = Math.floor(e / CI)
      const right = px < N - 1 ? Math.floor(elev[i + 1] / CI) : band
      const below = py < N - 1 ? Math.floor(elev[i + N] / CI) : band
      if (band !== right || band !== below) {
        const top = Math.max(band, right, below)
        const index = (top * CI) % INDEX === 0
        const a = index ? 0.7 : 0.38
        r += (C.contour[0] - r) * a; g2 += (C.contour[1] - g2) * a; b += (C.contour[2] - b) * a
      }

      // Outside the property: washed back towards paper.
      const m = inside[Math.floor((py / N) * MASK) * MASK + Math.floor((px / N) * MASK)]
      if (!m) {
        const lum = r * 0.3 + g2 * 0.59 + b * 0.11
        r = (r * 0.35 + lum * 0.65) * 0.78 + 236 * 0.22 * 0.9
        g2 = (g2 * 0.35 + lum * 0.65) * 0.78 + 228 * 0.22 * 0.9
        b = (b * 0.35 + lum * 0.65) * 0.78 + 206 * 0.22 * 0.9
      }
      const o = i * 4
      d[o] = r; d[o + 1] = g2; d[o + 2] = b; d[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)

  // 2. Vector layers.
  const s = 1 / mpp
  const line = (pts: Vec2[]) => {
    ctx.beginPath()
    pts.forEach(([x, z], i) => { const [px, py] = toPx(x, z); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py) })
  }
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  // Creeks: width grows with the water they carry.
  for (const c of layout.creeks) {
    for (let i = 0; i < c.points.length - 1; i++) {
      const f = c.flow[i]
      if (f < CREEK_WATER_FLOW * 0.6) continue
      const w = Math.min(6, 1.6 + Math.sqrt(f / CREEK_WATER_FLOW) * 1.4)
      const [ax, ay] = toPx(...c.points[i]), [bx, by] = toPx(...c.points[i + 1])
      ctx.strokeStyle = `rgb(${C.waterEdge})`
      ctx.lineWidth = w * s * 0.9 + 1.5
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke()
    }
  }
  for (const c of layout.creeks) {
    for (let i = 0; i < c.points.length - 1; i++) {
      const f = c.flow[i]
      if (f < CREEK_WATER_FLOW * 0.6) continue
      const w = Math.min(6, 1.6 + Math.sqrt(f / CREEK_WATER_FLOW) * 1.4)
      const [ax, ay] = toPx(...c.points[i]), [bx, by] = toPx(...c.points[i + 1])
      ctx.strokeStyle = `rgb(${C.water})`
      ctx.lineWidth = w * s * 0.9
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke()
    }
  }
  for (const p of layout.ponds) {
    const [cx, cy] = toPx(...p.center)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(p.rotation ?? 0)
    ctx.beginPath()
    ctx.ellipse(0, 0, p.radius[0] * s, p.radius[1] * s, 0, 0, Math.PI * 2)
    ctx.fillStyle = `rgb(${C.water})`
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = `rgb(${C.waterEdge})`
    ctx.stroke()
    ctx.restore()
  }

  // Roads: cased gravel, then dirt tracks as dashed double ruts.
  for (const p of layout.paths) {
    if (p.kind === 'track' || p.kind === 'dirt') {
      line(p.points)
      ctx.setLineDash([5, 4])
      ctx.strokeStyle = `rgb(${C.track})`
      ctx.lineWidth = 1.6
      ctx.stroke()
      ctx.setLineDash([])
      continue
    }
    line(p.points)
    ctx.strokeStyle = `rgb(${C.roadCase})`
    ctx.lineWidth = p.width * s + 2.5
    ctx.stroke()
    line(p.points)
    ctx.strokeStyle = `rgb(${C.road})`
    ctx.lineWidth = p.width * s
    ctx.stroke()
  }

  // Fences: thin dark lines.
  ctx.strokeStyle = 'rgba(70, 52, 32, 0.55)'
  ctx.lineWidth = 1
  for (const f of layout.fences) { line(f.points); ctx.stroke() }

  // Buildings: footprints by kind, with a crisp edge.
  const FOOT: Record<string, [number, number]> = { farmhouse: [16, 11], barn: [24, 16], shed: [22, 13], coop: [7, 5], silo: [5, 5], grainBin: [6, 6], poleShed: [10.5, 8], hayBarn: [16.6, 15.6], workshop: [16.9, 15.9] }
  for (const b of layout.buildings) {
    // Traced footprint (local x by local z) where we have it, else the model's.
    const sc = b.scale ?? 1
    const [fw, fh] = FOOT[b.kind] ?? [10, 8]
    const [w, h] = b.size ?? [fw * sc, fh * sc]
    const [cx, cy] = toPx(...b.position)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(-b.rotation)
    ctx.fillStyle = b.roof ?? (b.kind === 'farmhouse' || b.kind === 'coop' ? `rgb(${C.roof})` : `rgb(${C.roofGrey})`)
    ctx.strokeStyle = 'rgba(40, 24, 14, 0.8)'
    ctx.lineWidth = 1
    // The lodge house: its real wall outlines (main block, workshop wing, porch) from its Blender script.
    const rects = b.kind === 'farmhouse' ? lodge.footprint.map(([x0, z0, x1, z1]) => [x0, z0, x1 - x0, z1 - z0])
      : [[-w / 2, -h / 2, w, h]]
    for (const r of rects) ctx.fillRect(r[0] * s, r[1] * s, r[2] * s, r[3] * s)
    for (const r of rects) ctx.strokeRect(r[0] * s, r[1] * s, r[2] * s, r[3] * s)
    ctx.restore()
  }

  // The chicken coop (world/chickens/coop.ts): a small red box.
  {
    const [cx, cy] = toPx(...COOP.position)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(-COOP.rotation)
    ctx.fillStyle = 'rgb(155, 52, 38)'
    const [w, h] = [COOP.size[0] + 0.5, COOP.size[1]]
    ctx.fillRect((-w * s) / 2, (-h * s) / 2, w * s, h * s)
    ctx.strokeStyle = 'rgba(40, 24, 14, 0.8)'
    ctx.lineWidth = 1
    ctx.strokeRect((-w * s) / 2, (-h * s) / 2, w * s, h * s)
    ctx.restore()
  }

  // Property line: dashed harvest gold over a dark casing.
  line([...layout.boundary, layout.boundary[0]])
  ctx.strokeStyle = 'rgba(52, 36, 18, 0.55)'
  ctx.lineWidth = 4
  ctx.stroke()
  line([...layout.boundary, layout.boundary[0]])
  ctx.setLineDash([10, 6])
  ctx.strokeStyle = C.boundary
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.setLineDash([])

  return { canvas, mpp, toPx, toWorld }
}
