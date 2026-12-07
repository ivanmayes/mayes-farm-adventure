/**
 * Sizes, collision boxes and hay stacking for the two big farm buildings modelled at their
 * real size (Ivan, 2026-12-07): the open hay barn northwest of the house and the workshop.
 * Footprints measured on the sharp aerial (data/sharp-aerial-0.4m.jpg) to the roof edges.
 * Pure data (no three.js) so physics and tests share it with scene/BigBuildings.tsx.
 *
 * Local frame of each: x across the building, z along the ridge, +z = the open/door end.
 */

/** Hay barn: a tall metal pole barn, open on its southeast gable end, no loft or stalls inside. */
export const HAY_BARN = {
  /** Walls, metres: across (x) and along the ridge (z). The roof adds OVERHANG all round. */
  width: 15.6,
  length: 14.6,
  eave: 6.4,
  ridge: 8.9,
  overhang: 0.5,
  /** Round bales: diameter and length (they lie on their sides, rolling axis along x). */
  bale: { d: 1.55, l: 1.25 },
}

/** Workshop: an empty metal warehouse with a big roll-up door in its west gable end. */
export const WORKSHOP = {
  width: 16.2,
  length: 15.2,
  eave: 4.9,
  ridge: 6.6,
  overhang: 0.35,
  /** The door opening in the +z (west) end: width and height, centred. */
  door: { width: 5.2, height: 4.2 },
}

const T = 0.12 // wall half thickness for colliders (m)

type Box = [number, number, number, number, number, number]

/** Hay bales stacked across the back of the barn, as [x, y, z] centres (local frame). */
export function hayStack(): [number, number, number][] {
  const { width, length, bale } = HAY_BARN
  const out: [number, number, number][] = []
  // Bales lie with their round faces to the sides (axis along x), in rows along z from the back wall.
  const across = Math.floor((width - 0.6) / bale.l) // bales per row
  const rows = 4
  const layers = 3
  for (let layer = 0; layer < layers; layer++) {
    const nRows = rows - layer // each layer stands a row further back: a stepped stack you can climb
    const n = across - (layer % 2) // nested layers sit on the gaps
    for (let r = 0; r < nRows; r++) {
      for (let i = 0; i < n; i++) {
        const x = -((n - 1) * bale.l) / 2 + i * bale.l
        const z = -length / 2 + 0.4 + bale.d / 2 + r * bale.d * 0.98
        const y = bale.d / 2 + layer * bale.d * 0.94
        out.push([x, y, z])
      }
    }
  }
  return out
}

/** Collision boxes, [cx, cy, cz, hx, hy, hz], local frame. */
export function hayBarnBoxes(): Box[] {
  const { width: W, length: L, eave: H, ridge: R, bale } = HAY_BARN
  const boxes: Box[] = [
    [-W / 2, H / 2, 0, T, H / 2, L / 2], // west/left side wall
    [W / 2, H / 2, 0, T, H / 2, L / 2],
    [0, H / 2, -L / 2, W / 2, H / 2, T], // closed back end
    [0, (H + R) / 2 + 0.1, 0, W / 2 + 0.3, (R - H) / 2, L / 2 + 0.3], // roof
  ]
  // The bale stack: one stepped box per layer.
  for (let layer = 0; layer < 3; layer++) {
    const rows = 4 - layer
    const depth = rows * bale.d * 0.98
    boxes.push([0, layer * bale.d * 0.94 + bale.d / 2, -L / 2 + 0.4 + depth / 2, W / 2 - 0.4, bale.d / 2, depth / 2])
  }
  return boxes
}

export function workshopBoxes(): Box[] {
  const { width: W, length: L, eave: H, ridge: R, door } = WORKSHOP
  const side = (W - door.width) / 2
  return [
    [-W / 2, H / 2, 0, T, H / 2, L / 2],
    [W / 2, H / 2, 0, T, H / 2, L / 2],
    [0, H / 2, -L / 2, W / 2, H / 2, T], // east end
    [-(door.width / 2 + side / 2), H / 2, L / 2, side / 2, H / 2, T], // west end, either side of the door
    [door.width / 2 + side / 2, H / 2, L / 2, side / 2, H / 2, T],
    [0, (H + door.height) / 2, L / 2, door.width / 2, (H - door.height) / 2, T], // over the door
    [0, (H + R) / 2 + 0.1, 0, W / 2 + 0.3, (R - H) / 2, L / 2 + 0.3],
  ]
}
