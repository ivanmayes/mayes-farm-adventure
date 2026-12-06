/**
 * Where the cedars are: a cedar-probability grid made from a leaf-off (early spring) aerial,
 * where eastern red cedars are the only green trees in brown, bare hardwood woods.
 *
 * public/terrain/cedar.bin: Uint8 0-255 (255 = a tree here is almost surely a cedar),
 * row-major, rows run north to south (z), CEDAR_GRID.width x CEDAR_GRID.height cells of
 * CEDAR_GRID.cell metres, cell (c, r) covering x0 + c*cell .. x0 + (c+1)*cell (same for z).
 * Outside the grid, or off the woods, it is 0: fall back to the old random roll there.
 *
 * Made by scripts/cedar-map.py from Esri World Imagery Wayback release 23880 (spring 2015,
 * leaf-off) and the summer mosaic (project files farm-adventure/aerial-hi and aerial-leafoff).
 * Trees that grew up after 2015 read as hardwood.
 */
export const CEDAR_GRID = { x0: -740, z0: -960, cell: 4, width: 360, height: 480 } as const

export type CedarGrid = Uint8Array

/** Fetches cedar.bin; undefined if it's missing or the wrong size. */
export async function loadCedarGrid(baseUrl = `${import.meta.env.BASE_URL}terrain/`): Promise<CedarGrid | undefined> {
  try {
    const res = await fetch(`${baseUrl}cedar.bin`)
    if (!res.ok) return undefined
    const bytes = new Uint8Array(await res.arrayBuffer())
    return bytes.length === CEDAR_GRID.width * CEDAR_GRID.height ? bytes : undefined
  } catch {
    return undefined
  }
}

/** Chance 0-1 that a tree at x, z is a cedar (nearest cell); undefined outside the grid. */
export function cedarChance(grid: CedarGrid | undefined, x: number, z: number): number | undefined {
  if (!grid) return undefined
  const { x0, z0, cell, width, height } = CEDAR_GRID
  const c = Math.floor((x - x0) / cell)
  const r = Math.floor((z - z0) / cell)
  if (c < 0 || r < 0 || c >= width || r >= height) return undefined
  return grid[r * width + c] / 255
}
