/**
 * Headless check of the farmstead chickens, coop and fences on the real farm data:
 * the coop's spot (on open ground, off the roads and fences, clear of trees and buildings),
 * the flock keeping to its yard, scattering from you and from a moving truck, roosting at
 * dusk and coming out at dawn, claim/release for mini games, and the farmstead fence runs
 * with gates where the tracks cross.
 *   npm run check:chickens
 */
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight, slopeDegrees } from '../src/terrain/heightmap.ts'
import { prepareWater } from '../src/world/water.ts'
import { levelBuildingPads } from '../src/world/pads.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { layout } from '../src/world/layout.ts'
import { fenceLayout } from '../src/world/fences.ts'
import { COOP, RANGE, RAMP_FOOT, inRange, insideCoop, nestBoxesWorld, coopToWorld, worldToCoop } from '../src/world/chickens/coop.ts'
import { Flock, FLOCK_SIZE, DUSK } from '../src/world/chickens/flock.ts'
import { FARMSTEAD_FENCES, COW_PENS } from '../src/world/farmsteadFences.ts'
import { pointInPolygon } from '../src/world/geometry.ts'

const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) } as Parameters<typeof sampleHeight>[0]
hm.treeCover = Float32Array.from(readFileSync('public/terrain/trees.bin'), (v) => v / 255)
const trees = treeSpots(hm); bluffRocks(hm); prepareWater(hm); levelBuildingPads(hm)

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const dt = 1 / 30
const run = (f: Flock, secs: number, hour: number, threats: { x: number; z: number; speed: number }[] = []) => { for (let t = 0; t < secs; t += dt) f.update(dt, hour, threats) }
const segDist = (p: [number, number], a: [number, number], c: [number, number]) => {
  const vx = c[0] - a[0], vz = c[1] - a[1]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / (vx * vx + vz * vz || 1)))
  return Math.hypot(p[0] - a[0] - vx * t, p[1] - a[1] - vz * t)
}
const polyDist = (p: [number, number], pts: [number, number][]) => Math.min(...pts.slice(1).map((c, i) => segDist(p, pts[i], c)))

// --- The coop's spot.
const [cx, cz] = COOP.position
check(Math.abs(cx + 168.2) < 0.5 && Math.abs(cz + 535.2) < 0.5, `coop at Ivan's pin (${cx}, ${cz})`)
check(slopeDegrees(hm, cx, cz) < 12, `coop ground slope ${slopeDegrees(hm, cx, cz).toFixed(1)} deg < 12`)
const roadGap = Math.min(...layout.paths.map((p) => polyDist([cx, cz], p.points) - p.width / 2))
check(roadGap > 2.5, `coop ${roadGap.toFixed(1)} m clear of every road/track edge`)
const fenceGap = Math.min(...fenceLayout().runs.map((r) => polyDist([cx, cz], r)))
check(fenceGap > 2, `coop ${fenceGap.toFixed(1)} m from the nearest fence`)
const bGap = Math.min(...layout.buildings.map((bb) => Math.hypot(bb.position[0] - cx, bb.position[1] - cz)))
check(bGap > 8, `coop ${bGap.toFixed(1)} m from the nearest building centre`)
const tGap = Math.min(...trees.map((t) => Math.hypot(t.x - cx, t.z - cz)))
check(tGap > 2, `coop ${tGap.toFixed(1)} m from the nearest tree`)
const [lx, lz] = worldToCoop(...coopToWorld(1.1, -0.4))
check(Math.abs(lx - 1.1) < 1e-9 && Math.abs(lz + 0.4) < 1e-9, 'coopToWorld / worldToCoop round trip')
const nests = nestBoxesWorld(hm)
check(nests.length === 3 && nests.every(([, y]) => y > sampleHeight(hm, cx, cz) + 0.6), '3 nest boxes, up off the ground')
const ramp = RAMP_FOOT()
check(inRange(...ramp) && !insideCoop(...ramp), 'ramp foot is in the yard and outside the coop')

// --- Daytime: they potter about inside their yard.
const f = new Flock(11)
check(f.birds.length === FLOCK_SIZE && f.birds.filter((x) => x.kind === 'rooster').length === 1, `${FLOCK_SIZE} birds, one rooster`)
run(f, 120, 10)
const strays = f.birds.filter((x) => !inRange(x.x, x.z) && polyDist([x.x, x.z], RANGE) > 1.5)
check(strays.length === 0, `after 2 min, all birds within 1.5 m of their yard (${strays.length} out)`)
check(f.birds.every((x) => !insideCoop(x.x, x.z, 0)), 'no bird inside the coop walls')
const moved = new Set<number>()
const before = f.birds.map((x) => [x.x, x.z])
run(f, 30, 10)
f.birds.forEach((x, i) => { if (Math.hypot(x.x - before[i][0], x.z - before[i][1]) > 0.3) moved.add(i) })
check(moved.size >= 8, `${moved.size}/${FLOCK_SIZE} birds moved in 30 s (they wander)`)
let minGap = Infinity
for (let i = 0; i < f.birds.length; i++) for (let j = i + 1; j < f.birds.length; j++) minGap = Math.min(minGap, Math.hypot(f.birds[i].x - f.birds[j].x, f.birds[i].z - f.birds[j].z))
check(minGap > 0.25, `birds keep apart (closest pair ${minGap.toFixed(2)} m)`)

// --- You walk up to a hen: she runs.
const hen = f.birds[5]
const me = { x: hen.x + 1.5, z: hen.z, speed: 1.4 }
const d0 = Math.hypot(hen.x - me.x, hen.z - me.z)
let fled = false
for (let t = 0; t < 1.5; t += dt) { f.update(dt, 10, [me]); if (hen.state === 'flee') fled = true }
check(fled && Math.hypot(hen.x - me.x, hen.z - me.z) > d0 + 1, `hen flees a walker (${d0.toFixed(1)} -> ${Math.hypot(hen.x - me.x, hen.z - me.z).toFixed(1)} m)`)
// A truck rolling through scatters everyone near it.
const truck = { x: -170, z: -545, speed: 6 }
const nearTruck = f.birds.filter((x) => Math.hypot(x.x - truck.x, x.z - truck.z) < 6)
f.update(dt, 10, [truck])
check(nearTruck.every((x) => x.state === 'flee'), `${nearTruck.length} birds near a moving truck all scatter`)
check(f.scared.length > 0 || nearTruck.length === 0, 'scared birds are reported (for the squawk)')
run(f, 20, 10)
check(f.birds.every((x) => x.state !== 'flee'), 'they settle down again')

// --- Dusk: up the ramp and in. Dawn: out again.
run(f, 150, DUSK + 0.2)
check(f.birds.every((x) => x.hidden), `by 2.5 min after dusk all roosting (${f.birds.filter((x) => x.hidden).length}/${FLOCK_SIZE})`)
run(f, 90, 7)
check(f.visible.length >= FLOCK_SIZE - 2, `90 s after dawn ${f.visible.length}/${FLOCK_SIZE} out`)

// --- A game takes birds over and gives them back.
const g = f.claim('eggs', 3, { near: ramp })
const r = f.claim('eggs', 1, { rooster: true })
check(g.length === 3 && g.every((x) => x.kind === 'hen' && x.claimedBy === 'eggs') && r.length === 1 && r[0].kind === 'rooster', 'claim 3 hens + the rooster')
g[0].x = -175; g[0].z = -540
run(f, 5, 10, [{ x: -175.5, z: -540, speed: 1 }])
check(g[0].x === -175 && g[0].z === -540, 'claimed birds are left where the game puts them (no fleeing)')
run(f, 5, DUSK + 1)
check(g.every((x) => !x.hidden), 'claimed birds do not go to roost')
f.release('eggs')
check(f.birds.every((x) => !x.claimedBy), 'release gives them all back')
const night = new Flock(3)
run(night, 200, 22)
const out = night.claim('eggs', 2)
check(out.every((x) => !x.hidden), 'claiming at night brings roosting hens out')

// --- Farmstead fences.
const fl = fenceLayout()
const near = (p: [number, number], r: number) => fl.runs.some((run) => polyDist(p, run) < r)
for (const fence of FARMSTEAD_FENCES) check(near(fence.points[Math.floor(fence.points.length / 2)], 0.6) || fence.points.some((p) => near(p, 0.6)), `fence ${fence.id} is built`)
const laneGates = fl.gaps.filter((gp) => gp.kind === 'gate' && Math.hypot(gp.at[0] + 140, gp.at[1] + 597) < 12)
check(laneGates.length >= 1, `pasture lane gets a gate through the barn/pond fences (${laneGates.length})`)
const houseRuns = fl.runs.filter((rr) => rr.some((p) => Math.hypot(p[0] + 128.7, p[1] + 490.8) < 1))
check(houseRuns.length === 1, 'house yard fence runs round the south side of the house')
const yb = layout.buildings.find((x) => x.id === 'house')!
check(polyDist(yb.position, FARMSTEAD_FENCES.find((x) => x.id === 'yard-house')!.points) > 9, 'house yard fence keeps clear of the house walls')
check(!near([-204.4, -573], 1.5) && !near([-204.6, -578.6], 1.5), 'no fence through the snake den or its start ring')

// --- Cows in the two pens by the big barn: there's room for them to stand inside each one.
for (const pen of COW_PENS) {
  let room = 0
  const xs = pen.outline.map((p) => p[0]), zs = pen.outline.map((p) => p[1])
  for (let x = Math.min(...xs); x < Math.max(...xs); x += 1) for (let z = Math.min(...zs); z < Math.max(...zs); z += 1) {
    if (pointInPolygon([x, z], pen.outline) && polyDist([x, z], [...pen.outline, pen.outline[0]]) > 1.8 && slopeDegrees(hm, x, z) < 22) room++
  }
  check(room > 40, `cow pen ${pen.id} has ${room} m² of standing room`)
}

if (failed) process.exitCode = 1
console.log(failed ? `${failed} FAILED` : 'all ok')
