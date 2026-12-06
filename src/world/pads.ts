/**
 * Level building pads. The survey terrain slopes under most farm buildings
 * (the DEM smooths the real cut-and-fill pads away), so each building used to
 * sit at the lowest corner with its uphill side buried. Like the pond bowls in
 * water.ts this edits the loaded heights only (nothing on disk): the ground
 * under each footprint is set to its average height and blended back to the
 * survey terrain over a few metres.
 */
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout } from './layout'
import { buildingScale, footprint } from '../scene/Buildings'
import { gradeRoads } from './roads'

const BLEND = 7

/** Level the building pads, then grade the roads across (roads.ts), so every caller gets both. */
export function levelBuildingPads(hm: Heightmap) {
  const { width: W, depth: D, sizeX, sizeZ } = hm.meta
  const cx = sizeX / (W - 1), cz = sizeZ / (D - 1)
  for (const b of layout.buildings) {
    const [sx, , sz] = buildingScale(b)
    const halfU = (footprint[b.kind] * 1.3 * sx) / 2 + 1.5, halfV = (footprint[b.kind] * 1.3 * sz) / 2 + 1.5
    const half = Math.max(halfU, halfV)
    const cos = Math.cos(b.rotation), sin = Math.sin(b.rotation)
    // Pad level: average of the footprint.
    let sum = 0, n = 0
    for (let u = -halfU; u <= halfU; u += 2) {
      for (let v = -halfV; v <= halfV; v += 2) {
        sum += sampleHeight(hm, b.position[0] + u * cos + v * sin, b.position[1] - u * sin + v * cos)
        n++
      }
    }
    const level = sum / n
    const reach = half + BLEND
    const c0 = Math.max(0, Math.floor((b.position[0] - reach * 1.5 + sizeX / 2) / cx)), c1 = Math.min(W - 1, Math.ceil((b.position[0] + reach * 1.5 + sizeX / 2) / cx))
    const r0 = Math.max(0, Math.floor((b.position[1] - reach * 1.5 + sizeZ / 2) / cz)), r1 = Math.min(D - 1, Math.ceil((b.position[1] + reach * 1.5 + sizeZ / 2) / cz))
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const ox = -sizeX / 2 + c * cx - b.position[0], oz = -sizeZ / 2 + r * cz - b.position[1]
        // Into the building's frame (rotation about y, matching three's rotation.y).
        const u = ox * cos - oz * sin, v = ox * sin + oz * cos
        const d = Math.max(Math.abs(u) - halfU, Math.abs(v) - halfV)
        if (d > BLEND) continue
        const t = d <= 0 ? 1 : 1 - (d / BLEND) * (d / BLEND) * (3 - 2 * (d / BLEND))
        const i = r * W + c
        hm.heights[i] += (level - hm.heights[i]) * t
      }
    }
  }
  gradeRoads(hm)
}
