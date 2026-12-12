/**
 * Sizes, collision boxes and hay stacking for the two big farm buildings modelled at their
 * real size (Ivan, 2026-12-07): the open hay barn northwest of the house and the workshop.
 * Footprints measured on the sharp aerial (data/sharp-aerial-0.4m.jpg) to the roof edges.
 * Pure data (no three.js) so physics and tests share it with scene/BigBuildings.tsx.
 *
 * Local frame of each: x across the building, z along the ridge, +z = the open/door end.
 */

/**
 * Both are pole buildings (Ivan's photos, 2026-12-07): an enclosed steel core under one long
 * gable roof whose slopes run on down over open lean-to bays either side. `width` is the whole
 * roof width at the outer posts, `core` the enclosed middle, `eave` the low outer eave over the
 * lean-tos, `ridge` the peak. Doors are in the +z gable end of the core.
 */

/** Hay barn: dark steel core with sliding doors (rolled open), open lean-to hay bays either side. */
export const HAY_BARN = {
  /** Metres: across at the outer posts (x) and along the ridge (z). The roof adds OVERHANG all round. */
  width: 15.6,
  length: 14.6,
  core: 8.8,
  eave: 4.0,
  ridge: 7.6,
  overhang: 0.4,
  /** The doorway in the +z (southeast) end of the core: width and height, centred. */
  door: { width: 4.4, height: 4.2 },
  /** Round bales: diameter and length (they lie on their sides, rolling axis along x). */
  bale: { d: 1.55, l: 1.25 },
}

/** Workshop: brown woodgrain steel core, roll-up door in its west gable end, open lean-tos. */
export const WORKSHOP = {
  width: 16.2,
  length: 15.2,
  core: 10.8,
  eave: 3.4,
  ridge: 6.4,
  overhang: 0.35,
  /** The door opening in the +z (west) end: width and height, centred. */
  door: { width: 5.2, height: 4.2 },
}

type PoleBuilding = typeof WORKSHOP

/** Height of the roof's underside at x across the building (local frame). */
export function roofY(b: PoleBuilding, x: number) {
  return b.ridge - (Math.abs(x) * (b.ridge - b.eave)) / (b.width / 2)
}

/** Lean-to post lines along z: three bays, so the middle of each long side stays open. */
export function postZs(b: PoleBuilding) {
  return [0, 1, 2, 3].map(i => -b.length / 2 + 0.15 + (i * (b.length - 0.3)) / 3)
}

const T = 0.12 // wall half thickness for colliders (m)

type Box = number[] // [cx, cy, cz, hx, hy, hz] or with a tilt [.., rx, ry, rz]

/** Hay bales stacked across the back of the barn, as [x, y, z] centres (local frame). */
export function hayStack(): [number, number, number][] {
  const { width, length, bale } = HAY_BARN
  const out: [number, number, number][] = []
  // Bales lie with their round faces to the sides (axis along x), in rows along z from the back wall.
  const { core } = HAY_BARN
  const across = Math.floor((core - 0.6) / bale.l) // bales per row inside the core
  const rows = 4
  const layers = 3
  for (let layer = 0; layer < layers; layer++) {
    const nRows = rows - layer // each layer stands a row further back: a stepped stack you can climb
    const n = across - layer // and narrower, to keep head room under the roof slopes
    for (let r = 0; r < nRows; r++) {
      for (let i = 0; i < n; i++) {
        const x = -((n - 1) * bale.l) / 2 + i * bale.l
        const z = -length / 2 + 0.4 + bale.d / 2 + r * bale.d * 0.98
        const y = bale.d / 2 + layer * bale.d * 0.94
        out.push([x, y, z])
      }
    }
  }
  // A long row two bales high in the west (-x) lean-to, as in the photos.
  for (const [layer, n] of [[0, 8], [1, 7]]) {
    for (let r = 0; r < n; r++) {
      for (const lx of [1.0, 2.25]) {
        out.push([-width / 2 + lx, bale.d / 2 + layer * bale.d * 0.94, -((n - 1) * bale.d) / 2 + r * bale.d])
      }
    }
  }
  return out
}

/** Colliders shared by both pole buildings: core walls round the door, lean-to posts, roof slopes. */
function poleBoxes(b: PoleBuilding): Box[] {
  const { width: W, length: L, core: C, ridge: R, overhang: O, door } = b
  const hc = roofY(b, C / 2)
  const side = (C - door.width) / 2
  const boxes: Box[] = [
    [-C / 2, hc / 2, 0, T, hc / 2, L / 2], // core side walls
    [C / 2, hc / 2, 0, T, hc / 2, L / 2],
    [0, hc / 2, -L / 2, C / 2, hc / 2, T], // closed back end
    [-(door.width / 2 + side / 2), hc / 2, L / 2, side / 2, hc / 2, T], // front, either side of the door
    [door.width / 2 + side / 2, hc / 2, L / 2, side / 2, hc / 2, T],
    [0, (hc + door.height) / 2, L / 2, door.width / 2, (hc - door.height) / 2, T], // over the door
  ]
  for (const sx of [-1, 1]) for (const z of postZs(b)) boxes.push([sx * (W / 2 - 0.15), b.eave / 2, z, 0.12, b.eave / 2, 0.12])
  // Roof: one tilted slab per slope, its underside on the roof line.
  const run = W / 2 + O
  const a = Math.atan((R - b.eave) / (W / 2))
  for (const sx of [-1, 1]) {
    const x = (sx * run) / 2
    boxes.push([x, roofY(b, x) + 0.15, 0, run / 2 / Math.cos(a), 0.12, L / 2 + O, 0, 0, sx * -a])
  }
  return boxes
}

/** Collision boxes, [cx, cy, cz, hx, hy, hz(, rx, ry, rz)], local frame. */
export function hayBarnBoxes(): Box[] {
  const { width: W, length: L, core, bale } = HAY_BARN
  const boxes = poleBoxes(HAY_BARN)
  // The bale stack in the core: one stepped box per layer.
  const across = Math.floor((core - 0.6) / bale.l)
  for (let layer = 0; layer < 3; layer++) {
    const rows = 4 - layer
    const depth = rows * bale.d * 0.98
    const half = ((across - layer) * bale.l) / 2
    boxes.push([0, layer * bale.d * 0.94 + bale.d / 2, -L / 2 + 0.4 + depth / 2, half, bale.d / 2, depth / 2])
  }
  // The lean-to row, two bales high.
  for (const [layer, n] of [[0, 8], [1, 7]]) {
    boxes.push([-W / 2 + 1.625, layer * bale.d * 0.94 + bale.d / 2, 0, 1.25, bale.d / 2, (n * bale.d) / 2])
  }
  return boxes
}

export function workshopBoxes(): Box[] {
  return poleBoxes(WORKSHOP)
}
