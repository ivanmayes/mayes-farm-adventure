/**
 * Headless check of the bear climbing trees (src/animals/treeClimb.ts) on the real farm:
 * trunks are found next to the bear den, the bear grabs one, climbs to the top, goes
 * round it, comes back down and jumps off.
 *   npm run check:treeclimb
 */
import { readFileSync } from 'node:fs'

const mem = new Map<string, string>()
;(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
}
const { decodeHeights, sampleHeight } = await import('../src/terrain/heightmap.ts')
const { treeSpots } = await import('../src/scene/Trees.tsx')
const { TREE_CLIMB, treeClimb, trunkNear, grabTrunk, tickTreeClimb, climbPose, resetTreeClimb } = await import('../src/animals/treeClimb.ts')

const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
treeSpots(hm)

let failed = 0
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++ }
const none = { x: 0, y: 0, fast: false, jump: false, letGo: false }
const run = (secs: number, inp: Partial<typeof none>) => { for (let i = 0; i < secs * 60; i++) tickTreeClimb(1 / 60, { ...none, ...inp }) }

// The nearest broad tree to the bear den (-120, 450).
let near = null as ReturnType<typeof trunkNear>
for (let r = 1; r < 60 && !near; r += 1) {
  for (let a = 0; a < 16 && !near; a++) {
    const t = trunkNear(hm, -120 + Math.cos(a / 16 * Math.PI * 2) * r, 450 + Math.sin(a / 16 * Math.PI * 2) * r, 0.2)
    if (t && t.r > 0.5) near = t
  }
}
check(!!near, 'a climbable trunk near the bear den')
const t = near!
console.log(`     trunk at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) r ${t.r.toFixed(2)} top ${t.top.toFixed(1)} m`)
check(t.top >= TREE_CLIMB.minTop && t.top <= TREE_CLIMB.maxTop, 'its top is within the climbable range')

// Standing beside it, facing it.
const sx = t.x + t.r + 0.7, sz = t.z
check(trunkNear(hm, sx, sz)?.x === t.x, 'E range finds that trunk from beside it')
check(trunkNear(hm, t.x + t.r + 2.5, sz) === null || trunkNear(hm, t.x + t.r + 2.5, sz)!.x !== t.x, '...but not from 2 m away')
grabTrunk(t, sx, sampleHeight(hm, sx, sz), sz)
check(treeClimb.on && treeClimb.h < 0.6, 'grabbing starts at the bottom')
const pose = { x: 0, y: 0, z: 0, rootX: 0, rootZ: 0, facing: 0 }
climbPose(pose)
check(Math.abs(Math.atan2(t.x - pose.x, t.z - pose.z) - Math.atan2(Math.sin(pose.facing), Math.cos(pose.facing))) < 0.01, 'the bear faces the trunk')
check(Math.abs(Math.hypot(pose.x - t.x, pose.z - t.z) - (t.r + 0.45)) < 0.01, 'its body sits just off the bark')

run(t.top / TREE_CLIMB.up + 1, { y: 1 })
check(treeClimb.atTop && Math.abs(treeClimb.h - t.top) < 0.01 && treeClimb.tops === 1, `climbs to the top in ${(t.top / TREE_CLIMB.up).toFixed(1)} s and stops there`)
const a0 = treeClimb.angle
run(2, { x: 1 })
check(Math.abs(treeClimb.angle - a0) > 0.5 && treeClimb.atTop, 'A / D goes round the trunk')
run(1, { y: -1 })
check(!treeClimb.atTop && treeClimb.h < t.top - 1, 'S climbs down')
run(t.top, { y: -1 })
check(!treeClimb.on && !!treeClimb.release && treeClimb.release.vy === 0, 'at the bottom it steps off')
resetTreeClimb()

grabTrunk(t, sx, sampleHeight(hm, sx, sz), sz)
run(2, { y: 1, fast: true })
check(treeClimb.h > 2 * TREE_CLIMB.up + 0.2 || treeClimb.atTop, 'Shift climbs faster')
tickTreeClimb(1 / 60, { ...none, jump: true })
const r = treeClimb.release!
check(!treeClimb.on && r.vy > 0 && Math.hypot(r.vx, r.vz) > 4 && Math.hypot(r.x - t.x, r.z - t.z) > t.r + 0.5, 'Space jumps off backwards, clear of the trunk')

if (failed) { console.log(`\n${failed} failed`); process.exit(1) }
console.log('\nall ok')
