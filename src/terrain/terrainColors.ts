import { createNoise2D } from 'simplex-noise'
import type { Heightmap } from './heightmap'
import { sampleCreekBed, sampleGround, sampleTreeCover } from './heightmap'
import { CREEK_TREE_FLOW, layout } from '../world/layout'
import { distToPolyline, distToSegment, mulberry32, pointInPolygon, smoothstep } from '../world/geometry'

/** Bluff faces start at this slope (degrees) and are fully rock past BLUFF_FULL. */
export const BLUFF_START = 28
export const BLUFF_FULL = 38

/** Creek channel half-width in meters for a given catchment. */
export function creekHalfWidth(flow: number) {
  return 1 + 2.2 * Math.max(0, Math.log10(flow / CREEK_TREE_FLOW))
}

type RGB = [number, number, number]
/** sRGB hex -> linear RGB (what the renderer works in). */
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const hex = (h: string): RGB => [1, 3, 5].map((o) => lin(parseInt(h.slice(o, o + 2), 16) / 255)) as RGB
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

const grass = hex('#7f8a45')
const grassDry = hex('#a39a5e')
const grassLush = hex('#5e7a35')
const forestFloor = hex('#3d4a26')
const limestone = hex('#aaa293')
const limestoneDark = hex('#6f6a5e')
const mud = hex('#5a4a34')
/** Farmstead gravel and bare soil, for ground the aerial shows as bare. */
const yardGravel = hex('#b3a993')
const bareSoil = hex('#9c8268')
/** Bare ground within this distance (m) of a building is gravel yard; further out it is soil or a dirt track. */
const YARD_REACH = 70
/** How far pasture colours move toward the aerial photo's hue (0 = painted palette only). */
const PHOTO_HUE = 0.5
/** Bare ground in the photo this close (m) to a road's edge is that road, not extra dirt. */
const ROAD_GHOST = 14

/**
 * Average open-ground colour of the aerial photo (linear), so its field-scale
 * variation can be applied relative to the painted grass colour.
 */
function groundMean(hm: Heightmap): RGB | null {
  const g = hm.meta.groundGrid
  if (!hm.ground || !g) return null
  const sum = [0, 0, 0]
  let w = 0
  for (let r = 0; r < g; r += 3) {
    for (let c = 0; c < g; c += 3) {
      const x = -hm.meta.sizeX / 2 + ((c + 0.5) / g) * hm.meta.sizeX
      const z = -hm.meta.sizeZ / 2 + ((r + 0.5) / g) * hm.meta.sizeZ
      const k = 1 - (sampleTreeCover(hm, x, z) ?? 0)
      const i = (r * g + c) * 4
      for (let ch = 0; ch < 3; ch++) sum[ch] += lin(hm.ground[i + ch] / 255) * k
      w += k
    }
  }
  return [sum[0] / w, sum[1] / w, sum[2] / w]
}

/**
 * Distance (m) from every heightmap sample to the nearest real creek, and that
 * creek's catchment. Rasterised per segment, so it's fast even at 2 m.
 */
export function creekDistanceField(hm: Heightmap, maxDist = 14) {
  const { width: W, depth: D, sizeX, sizeZ } = hm.meta
  const cx = sizeX / (W - 1), cz = sizeZ / (D - 1)
  const dist = new Float32Array(W * D).fill(Infinity)
  const flow = new Float32Array(W * D)
  for (const c of layout.creeks) {
    for (let i = 0; i < c.points.length - 1; i++) {
      if (c.flow[i] < CREEK_TREE_FLOW) continue
      const a = c.points[i], b = c.points[i + 1]
      const c0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - maxDist + sizeX / 2) / cx))
      const c1 = Math.min(W - 1, Math.ceil((Math.max(a[0], b[0]) + maxDist + sizeX / 2) / cx))
      const r0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - maxDist + sizeZ / 2) / cz))
      const r1 = Math.min(D - 1, Math.ceil((Math.max(a[1], b[1]) + maxDist + sizeZ / 2) / cz))
      for (let r = r0; r <= r1; r++) {
        for (let col = c0; col <= c1; col++) {
          const d = distToSegment([-sizeX / 2 + col * cx, -sizeZ / 2 + r * cz], a, b).dist
          const k = r * W + col
          if (d < dist[k]) { dist[k] = d; flow[k] = c.flow[i] }
        }
      }
    }
  }
  return { dist, flow }
}

/**
 * Per-sample ground colour for the whole heightmap (RGB bytes). With an aerial
 * photo this is a multiplier (white = photo as-is) that only marks rock and
 * creek beds; without one it is the painted pasture/forest look.
 *
 * `surface` holds per-sample texture weights (bytes): R = forest floor,
 * G = limestone rock, B = creek gravel. Grass is whatever is left.
 */
export function computeTerrainColors(hm: Heightmap): { colors: Uint8Array; surface: Uint8Array } {
  const { width: W, depth: D, sizeX, sizeZ } = hm.meta
  const cx = sizeX / (W - 1), cz = sizeZ / (D - 1)
  const out = new Uint8Array(W * D * 3)
  const surface = new Uint8Array(W * D * 3)
  const noise = createNoise2D(mulberry32(42))
  const creeks = creekDistanceField(hm)
  // Stylized look: the aerial photo only drives tree cover (trees.bin), not the ground colour.
  const hasAerial = false
  const h = hm.heights
  let minH = Infinity, maxH = -Infinity
  for (const v of h) { minH = Math.min(minH, v); maxH = Math.max(maxH, v) }

  // Inside/outside the property, scanline by scanline (much cheaper than per-sample point-in-polygon).
  const insideRow = new Uint8Array(W)
  // Field colours from the aerial photo (ground.bin), relative to its average.
  const gMean = groundMean(hm)
  const gs = [0, 0, 0, 0]
  const nearRoad = (x: number, z: number) =>
    layout.paths.some((p) => distToPolyline([x, z], p.points) < p.width / 2 + ROAD_GHOST)
  const nearYard = (x: number, z: number) =>
    layout.buildings.some((b) => Math.abs(b.position[0] - x) < YARD_REACH && Math.abs(b.position[1] - z) < YARD_REACH)

  for (let r = 0; r < D; r++) {
    const z = -sizeZ / 2 + r * cz
    if (!hasAerial && !hm.treeCover) {
      for (let c = 0; c < W; c++) insideRow[c] = pointInPolygon([-sizeX / 2 + c * cx, z], layout.boundary) ? 1 : 0
    }
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      const x = -sizeX / 2 + c * cx
      const y = h[i]
      // Slope from neighbours.
      const hx = h[r * W + Math.min(W - 1, c + 1)] - h[r * W + Math.max(0, c - 1)]
      const hz = h[Math.min(D - 1, r + 1) * W + c] - h[Math.max(0, r - 1) * W + c]
      const slopeDeg = (Math.atan(Math.hypot(hx / (2 * cx), hz / (2 * cz))) * 180) / Math.PI
      const n = noise(x / 40, z / 40) * 0.5 + noise(x / 9, z / 9) * 0.25

      let col: RGB
      let forest = 0
      let gravelYard = 0, soil = 0
      if (hasAerial) {
        forest = sampleTreeCover(hm, x, z) ?? 0
        col = [1, 1, 1]
      } else {
        const t = (y - minH) / Math.max(maxH - minH, 1)
        col = mix(grass, grassLush, smoothstep(0.4, 0.05, t) * 0.7)
        col = mix(col, grassDry, smoothstep(0.55, 1, t + n * 0.2) * 0.5)
        if (gMean && sampleGround(hm, x, z, gs)) {
          // The photo's field colours (hay vs grazed, dry knolls, bare patches), as a
          // ratio to its average, so the painted palette keeps its stylized hue.
          for (let ch = 0; ch < 3; ch++) {
            const ratio = lin(gs[ch] / 255) / gMean[ch]
            // A little extra contrast, clamped so odd pixels (roofs, cars) don't punch holes.
            col[ch] *= Math.min(1.8, Math.max(0.5, ratio ** 1.25))
          }
          // And part of the way toward the photo's own hue (a bit more saturated than the
          // hazy photo), so pastures read olive and straw like the real fields.
          const ph: RGB = [lin(gs[0] / 255), lin(gs[1] / 255), lin(gs[2] / 255)]
          const pl = 0.2126 * ph[0] + 0.7152 * ph[1] + 0.0722 * ph[2]
          col = mix(col, [pl + (ph[0] - pl) * 1.5, pl + (ph[1] - pl) * 1.5, Math.max(0, pl + (ph[2] - pl) * 1.5)], PHOTO_HUE)
          // Roads and tracks are drawn as their own ribbons; the photo's copy of them
          // (a few metres off where the layout has them) would make a second, ghost road.
          const bare = smoothstep(0.15, 0.6, gs[3])
          if (bare > 0 && !nearRoad(x, z)) {
            const yard = nearYard(x, z)
            col = mix(col, yard ? yardGravel : bareSoil, bare)
            if (yard) gravelYard = bare
            else soil = bare
          }
        } else {
          const patch = noise(x / 70 + 11, z / 70 - 7) * 0.6 + noise(x / 18, z / 18) * 0.4
          col = mix(col, grassDry, smoothstep(0.05, 0.6, patch) * 0.55)
          col = mix(col, grassLush, smoothstep(-0.1, -0.6, patch) * 0.45)
        }
        const cover = sampleTreeCover(hm, x, z) ?? (insideRow[c] ? 0 : 1)
        col = mix(col, forestFloor, cover)
        forest = cover
      }

      const rock = smoothstep(BLUFF_START, BLUFF_FULL, slopeDeg + n * 6)
      if (rock > 0) {
        const band = 0.5 + 0.5 * Math.sin(y * 2.2 + n * 3)
        let rc = mix(limestone, limestoneDark, band * 0.6)
        if (hasAerial) rc = [rc[0] * 2.5, rc[1] * 2.5, rc[2] * 2.5] // undo the photo's darkness on cliffs
        col = mix(col, rc, rock)
      }

      const cd = creeks.dist[i]
      let wet = 0
      if (cd < 14) {
        const hw = creekHalfWidth(creeks.flow[i])
        wet = 1 - smoothstep(hw * 0.8, hw * 2.5, cd)
        col = mix(col, hasAerial ? [1.05, 1, 0.92] : mud, wet * 0.7)
      }
      // The real creek bed and gravel bars, seen through the bare trees in the 2019 winter photo.
      if (cd < 24) {
        const cb = sampleCreekBed(hm, x, z)
        const g = Math.min(1, Math.max(cb.bed, cb.bar * 1.2))
        if (g > wet) {
          col = mix(col, hasAerial ? [1.08, 1.04, 0.95] : mud, (g - wet) * 0.7)
          wet = g
        }
      }
      // Leaf litter under the trees, and on the wooded creek banks.
      const bank = cd < 14 ? 0.7 * (1 - smoothstep(6, 14, cd)) : 0
      // Bare soil uses the leaf-litter/dirt scan, yard gravel the gravel scan.
      surface[i * 3] = Math.min(1, Math.max(forest, bank, soil) + 0.25 * Math.max(0, n)) * 255
      surface[i * 3 + 1] = rock * 255
      surface[i * 3 + 2] = Math.max(wet, gravelYard) * 255

      const k = 1 + n * (hasAerial ? 0.04 : 0.12)
      // Bytes hold sqrt(linear colour) for precision in the darks; the shader squares it back.
      // With an aerial photo values can exceed 1, so those are scaled by 1/2 and doubled in the shader.
      const scale = hasAerial ? 0.5 : 1
      out[i * 3] = Math.min(255, Math.sqrt(col[0] * k * scale) * 255)
      out[i * 3 + 1] = Math.min(255, Math.sqrt(col[1] * k * scale) * 255)
      out[i * 3 + 2] = Math.min(255, Math.sqrt(col[2] * k * scale) * 255)
    }
  }
  return { colors: out, surface }
}
