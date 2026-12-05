/**
 * Finds the creeks in the heightmap by simulating where rain would run
 * (D8 flow accumulation), then traces the main channels as polylines.
 *
 *   npm run creeks [-- --min-area 60000]
 *
 *   --min-area  Upstream catchment (m²) a cell needs before it counts as a creek.
 *
 * Writes src/world/creeks.json: [{ id, points: [[x, z]...], flow: [...] }]
 * where flow is the catchment area at each point (used for creek width).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { decodeHeights, type HeightmapMeta } from '../src/terrain/heightmap.ts'

const { values } = parseArgs({ options: { 'min-area': { type: 'string', default: '60000' } } })
const minArea = Number(values['min-area'])

const dir = resolve(import.meta.dirname, '../public/terrain')
const meta: HeightmapMeta = JSON.parse(readFileSync(resolve(dir, 'meta.json'), 'utf8'))
const buf = readFileSync(resolve(dir, 'heights.bin'))
const h = decodeHeights(meta, new Uint16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))
const W = meta.width, D = meta.depth
const cellX = meta.sizeX / (W - 1), cellZ = meta.sizeZ / (D - 1)
const cellArea = cellX * cellZ

// Fill small pits so water can always flow out (priority-flood, Barnes 2014 epsilon variant).
const filled = Float32Array.from(h)
{
  const seen = new Uint8Array(W * D)
  const heap: number[] = []
  const push = (i: number) => {
    heap.push(i)
    let c = heap.length - 1
    while (c > 0) {
      const p = (c - 1) >> 1
      if (filled[heap[p]] <= filled[heap[c]]) break
      ;[heap[p], heap[c]] = [heap[c], heap[p]]
      c = p
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let c = 0
      for (;;) {
        const l = 2 * c + 1, r = l + 1
        let m = c
        if (l < heap.length && filled[heap[l]] < filled[heap[m]]) m = l
        if (r < heap.length && filled[heap[r]] < filled[heap[m]]) m = r
        if (m === c) break
        ;[heap[m], heap[c]] = [heap[c], heap[m]]
        c = m
      }
    }
    return top
  }
  for (let r = 0; r < D; r++) for (let c = 0; c < W; c++) {
    if (r === 0 || c === 0 || r === D - 1 || c === W - 1) { seen[r * W + c] = 1; push(r * W + c) }
  }
  while (heap.length) {
    const i = pop()
    const r = (i / W) | 0, c = i % W
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc
      if ((!dr && !dc) || rr < 0 || cc < 0 || rr >= D || cc >= W) continue
      const j = rr * W + cc
      if (seen[j]) continue
      seen[j] = 1
      if (filled[j] <= filled[i]) filled[j] = filled[i] + 1e-4
      push(j)
    }
  }
}

// D8 flow direction: steepest downhill neighbour.
const down = new Int32Array(W * D).fill(-1)
for (let r = 0; r < D; r++) for (let c = 0; c < W; c++) {
  const i = r * W + c
  let best = 0
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const rr = r + dr, cc = c + dc
    if ((!dr && !dc) || rr < 0 || cc < 0 || rr >= D || cc >= W) continue
    const j = rr * W + cc
    const drop = (filled[i] - filled[j]) / Math.hypot(dr * cellZ, dc * cellX)
    if (drop > best) { best = drop; down[i] = j }
  }
}

// Accumulate: visit cells from high to low.
const order = Array.from({ length: W * D }, (_, i) => i).sort((a, b) => filled[b] - filled[a])
const acc = new Float64Array(W * D).fill(cellArea)
for (const i of order) if (down[i] >= 0) acc[down[i]] += acc[i]

// Trace channels: start at channel heads, follow downstream until joining a traced channel.
const isChannel = (i: number) => acc[i] >= minArea
const upstreamChannels = new Uint8Array(W * D)
for (let i = 0; i < W * D; i++) if (isChannel(i) && down[i] >= 0) upstreamChannels[down[i]]++
const heads = []
for (let i = 0; i < W * D; i++) if (isChannel(i) && upstreamChannels[i] === 0) heads.push(i)
heads.sort((a, b) => filled[b] - filled[a])

const traced = new Uint8Array(W * D)
const toWorld = (i: number): [number, number] => {
  const r = (i / W) | 0, c = i % W
  return [+(-meta.sizeX / 2 + c * cellX).toFixed(1), +(-meta.sizeZ / 2 + r * cellZ).toFixed(1)]
}
const creeks: { id: string; points: [number, number][]; flow: number[] }[] = []
for (const head of heads) {
  const cells: number[] = []
  let i = head
  while (i >= 0) {
    cells.push(i)
    if (traced[i]) break // joined an existing channel; keep the junction point
    traced[i] = 1
    i = down[i]
  }
  if (cells.length < 8) continue
  // Thin to roughly one point every 4 cells, always keeping the ends.
  const keep = cells.filter((_, k) => k % 4 === 0 || k === cells.length - 1)
  creeks.push({ id: `creek-${creeks.length}`, points: keep.map(toWorld), flow: keep.map((c) => Math.round(acc[c])) })
}

writeFileSync(resolve(import.meta.dirname, '../src/world/creeks.json'), JSON.stringify(creeks) + '\n')
const maxFlow = Math.max(...creeks.flatMap((c) => c.flow))
console.log(`Traced ${creeks.length} creek segments (min catchment ${minArea} m², largest ${(maxFlow / 1e6).toFixed(2)} km²)`)
