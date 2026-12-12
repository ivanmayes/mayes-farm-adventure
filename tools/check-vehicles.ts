/**
 * Headless check of the vehicles against the real farm data: parking, acceleration
 * and top speed, steering, braking, a bluff face, a pond, flipping and recovery.
 *   npm run check:vehicles
 */
import R from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { decodeHeights, sampleHeight, slopeDegrees } from '../src/terrain/heightmap.ts'
import { prepareWater, getWater } from '../src/world/water.ts'
import { stretchBluffs } from '../src/world/bluffStretch.ts'
import { creekFeatures } from '../src/world/creekFeatures.ts'
import { buildStaticColliders } from '../src/physics/colliders.ts'
import { treeSpots } from '../src/scene/Trees.tsx'
import { bluffRocks } from '../src/scene/Bluffs.tsx'
import { VehicleSim, NO_CONTROLS, type DriveControls } from '../src/vehicles/sim.ts'
import { SPECS, PARKED, type VehicleKind } from '../src/vehicles/specs.ts'
import { layout } from '../src/world/layout.ts'
import { COURSES, startPose } from '../src/games/race/courses.ts'

await R.init()
const meta = JSON.parse(readFileSync('public/terrain/meta.json', 'utf8'))
const b = readFileSync('public/terrain/heights.bin')
const hm = { meta, heights: decodeHeights(meta, new Uint16Array(b.buffer, b.byteOffset, b.length / 2)) }
treeSpots(hm)
bluffRocks(hm)
stretchBluffs(hm)
prepareWater(hm)
const world = new R.World({ x: 0, y: -9.81, z: 0 })
world.timestep = 1 / 60
buildStaticColliders(R, world, hm)
world.step()

const only = process.argv[3]
const failures: string[] = []
const check = (ok: boolean, what: string) => { console.log(ok ? '  ok  ' : '  FAIL', what); if (!ok) failures.push(what) }

const run = (v: VehicleSim, secs: number, ctl: Partial<DriveControls>, each?: (t: number) => void) => {
  for (let i = 0; i < secs * 60; i++) { v.step(1 / 60, { ...NO_CONTROLS, ...ctl }); world.step(); each?.(i / 60) }
}
const fmt = (v: VehicleSim) =>
  `pos ${v.pos.x.toFixed(1)},${v.pos.y.toFixed(2)},${v.pos.z.toFixed(1)} v=${v.speed.toFixed(1)} up=${v.up.y.toFixed(2)} wheels=${v.wheelsInContact} ` +
  `surf=${v.surface} slope=${v.slope.toFixed(0)} stuck=${v.stuck || '-'} flooded=${v.flooded}`

const sims: Partial<Record<VehicleKind, VehicleSim>> = {}
for (const p of PARKED) sims[p.kind] = new VehicleSim(R, world, hm, SPECS[p.kind], p.x, p.z, p.heading)

console.log('\n== parked ==')
for (let i = 0; i < 120; i++) { for (const v of Object.values(sims)) v!.step(1 / 60, NO_CONTROLS); world.step() }
for (const v of Object.values(sims)) {
  console.log(v!.spec.kind, fmt(v!))
  // The mower's short wheelbase sits ~15 degrees off level on the yard's slope: 0.95 still means parked flat.
  check(v!.up.y > 0.95 && v!.wheelsInContact === 4 && Math.abs(v!.speed) < 0.2, `${v!.spec.kind} parks on its wheels`)
}

// Each one can drive straight off from where it's parked without hitting anything.
console.log('\n== clear run from parking ==')
for (const v of Object.values(sims)) {
  const start = v!.pos.clone()
  run(v!, 4, { throttle: 1 })
  const d = v!.pos.distanceTo(start)
  console.log(`  ${v!.spec.kind} drove ${d.toFixed(0)} m`, fmt(v!))
  // The slow ones (mower, skid steer, golf cart) can't cover 18 m in 4 s: ask for most of their top speed.
  const top = v!.spec.engine.topSpeed
  check(d > Math.min(18, top * 2.6) && v!.speed > Math.min(6, top * 0.8), `${v!.spec.kind} has a clear run from where it's parked`)
  const park = PARKED.find((p) => p.kind === v!.spec.kind)!
  v!.place(park.x, park.z, park.heading) // back, so the next one has a clear run too
}

// Race starts: every ride lines up on the start point facing the first leg; nothing built may be there
// (the Farm Tour started inside the new lodge's corner once).
console.log('\n== race starts clear ==')
for (const c of COURSES) {
  const s0 = startPose(c)
  const hits: string[] = []
  for (const kind of ['atv', 'utv', 'pickup', 'truck', 'flatbed', 'tractor'] as VehicleKind[]) {
    const b = SPECS[kind].boxes
    const hx = Math.max(...b.map(([cx, , , x]) => Math.abs(cx) + x)), hz = Math.max(...b.map(([, , cz, , , z]) => Math.abs(cz) + z))
    const gy = sampleHeight(hm, s0.x, s0.z)
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s0.heading + Math.PI)
    const hit = world.intersectionWithShape({ x: s0.x, y: gy + 1.4, z: s0.z }, q, new R.Cuboid(hx, 1, hz), undefined, undefined, undefined, undefined,
      (col) => col.shapeType() !== R.ShapeType.HeightField && !col.parent()?.isDynamic())
    if (hit) { const t = hit.translation(); hits.push(`${kind} hits something at ${t.x.toFixed(1)},${t.z.toFixed(1)}`) }
  }
  console.log(`  ${c.id} start ${s0.x},${s0.z}`, hits.join('; ') || 'clear')
  check(!hits.length, `${c.name} start is clear for every ride`)
}

const summary = () => {
  console.log(failures.length ? `\n${failures.length} FAILED:\n - ${failures.join('\n - ')}` : '\nall vehicle checks passed')
  if (failures.length) process.exitCode = 1
}
// The new rides (2026-12-12): the dirt bike keeps its wheels under it (full throttle, then a hard
// turn at speed) and leans into the turn; the skid steer turns on the spot.
// `npm run check:vehicles -- rides` runs just this.
if (!only || only === 'rides' || only === 'park') {
  console.log('\n== new rides ==')
  const open: [number, number, number] = [-10, -420, -Math.PI / 2 + 0.45] // the north hay field
  const bike = sims.dirtbike!
  bike.place(...open)
  bike.occupied = true
  run(bike, 1, {})
  let minUp = 1, maxPitch = 0
  run(bike, 2, { throttle: 1 }, () => { minUp = Math.min(minUp, bike.up.y); maxPitch = Math.max(maxPitch, bike.forward.y) })
  const fast = bike.speed
  let maxLean = 0
  const h0 = bike.heading
  run(bike, 1.5, { throttle: 1, steer: 1 }, () => { minUp = Math.min(minUp, bike.up.y); maxLean = Math.max(maxLean, Math.abs(bike.lean)) })
  const turned = Math.abs(bike.heading - h0) * 57.3
  console.log(`  dirtbike ${fast.toFixed(1)} m/s after 2 s, nose up at most ${(Math.asin(maxPitch) * 57.3).toFixed(0)} deg, turned ${turned.toFixed(0)} deg, lean ${(maxLean * 57.3).toFixed(0)} deg, lowest up ${minUp.toFixed(2)}`, fmt(bike))
  check(fast > 14 && maxPitch < 0.45, 'dirtbike pulls hard without looping over backwards')
  check(minUp > 0.9 && turned > 20 && maxLean > 0.2, 'dirtbike stays on its wheels through a fast turn and leans into it')
  bike.occupied = false
  const skid = sims.skidsteer!
  skid.place(...open)
  skid.occupied = true
  run(skid, 1, {})
  const s0 = skid.pos.clone(), k0 = skid.heading
  run(skid, 2, { steer: 1 })
  const spun = (skid.heading - k0) * 57.3
  console.log(`  skidsteer spun ${spun.toFixed(0)} deg, moved ${skid.pos.distanceTo(s0).toFixed(2)} m`, fmt(skid))
  check(spun < -60 && skid.pos.distanceTo(s0) < 1.5, 'skid steer turns right on the spot')
  skid.occupied = false
  for (const k of ['dirtbike', 'skidsteer'] as VehicleKind[]) {
    const park = PARKED.find((p) => p.kind === k)!
    sims[k]!.place(park.x, park.z, park.heading)
  }
}
if (only === 'rides') { summary(); process.exit() }

// `npm run check:vehicles -- park` stops here: just the parking spots.
if (only === 'park') { summary(); process.exit() }

// Fording the big creek west of the house (~16 m wide, ~1.3 m deep): deeper than any of
// them can wade, but short enough to push across before the engine drowns.
// `npm run check:vehicles -- ford` runs just this.
console.log('\n== ford the big creek ==')
// Where the county road meets it (the environment thread's low-water crossing), along the road.
const ford = creekFeatures(hm).crossings.reduce((a, c) => (Math.hypot(c.at[0] + 684, c.at[1] + 748) < Math.hypot(a.at[0] + 684, a.at[1] + 748) ? c : a))
console.log('  crossing', ford.at.map(Math.round), 'width', ford.width.toFixed(1), 'slab length', ford.length.toFixed(1))
for (const kind of ['tractor', 'truck', 'atv'] as VehicleKind[]) {
  if (only && only !== 'ford' && only !== kind) continue
  const v = sims[kind]!
  const [cx, cz] = ford.at
  const [ax, az] = [Math.cos(ford.angle), Math.sin(ford.angle)] // along the road, across the creek
  v.place(cx - ax * 25, cz - az * 25, Math.atan2(-ax, -az))
  if (v.spec.switchable4wd) v.fourWD = true
  run(v, 1, {})
  let maxDepth = 0, deepFor = 0
  run(v, 20, { throttle: 1 }, () => { maxDepth = Math.max(maxDepth, v.waterDepth); deepFor = Math.max(deepFor, v.deepFor) })
  const across = (v.pos.x - cx) * ax + (v.pos.z - cz) * az
  console.log(`  ${kind}: ${across.toFixed(0)} m past the middle, deepest ${maxDepth.toFixed(2)} m over the floor, ${deepFor.toFixed(1)} s too deep`, fmt(v))
  check(across > 10 && !v.flooded, `${kind} fords the creek`)
  v.fourWD = !v.spec.switchable4wd
  const park = PARKED.find((p) => p.kind === kind)!
  v.place(park.x, park.z, park.heading)
}
if (only === 'ford') { summary(); process.exit() }

// A long open stretch: the north hay field, driving along its length (heading ~ east-north-east).
// The longest straight of the county road, west past the low-water crossing, for top speed and braking.
const ROAD: [number, number, number] = [-690, -749.5, Math.atan2(217, 42)]
const FLAT: [number, number, number] = [-10, -420, -Math.PI / 2 + 0.45]

for (const kind of ['atv', 'truck', 'tractor'] as VehicleKind[]) {
  if (only && only !== kind) continue
  const v = sims[kind]!
  console.log(`\n== ${kind} ==`)
  v.place(...ROAD)
  run(v, 1, {})
  // Acceleration and top speed.
  let t60 = -1, vmax = 0
  const start = v.pos.clone()
  // Keep to the road: a gentle hand on the wheel (fences along it have colliders, and a truck drifts at 30 m/s).
  const [rx, rz, rh] = ROAD
  for (let i = 0; i < 16 * 60; i++) {
    const off = (v.pos.x - rx) * -Math.cos(rh) + (v.pos.z - rz) * Math.sin(rh) // + is left of the line
    const e = Math.atan2(Math.sin(rh - v.heading), Math.cos(rh - v.heading))
    const steer = THREE.MathUtils.clamp(0.12 * off - 1.2 * e, -0.3, 0.3)
    v.step(1 / 60, { ...NO_CONTROLS, throttle: 1, steer }); world.step()
    vmax = Math.max(vmax, v.speed); if (t60 < 0 && v.speed > SPECS[kind].engine.topSpeed * 0.6) t60 = i / 60
  }
  console.log(`  0-60% top in ${t60.toFixed(1)} s, max ${vmax.toFixed(1)} m/s (${(vmax * 2.237).toFixed(0)} mph), moved ${v.pos.distanceTo(start).toFixed(0)} m`, fmt(v))
  check(vmax > SPECS[kind].engine.topSpeed * 0.8 && vmax < SPECS[kind].engine.topSpeed * 1.08, `${kind} tops out near ${SPECS[kind].engine.topSpeed} m/s`)
  check(v.up.y > 0.9, `${kind} stays upright driving straight`)
  // Braking, on the open hay field (the road bends away after a few hundred metres).
  v.place(...FLAT)
  run(v, 1, {})
  run(v, 4, { throttle: 1 })
  const vb = v.speed, pb = v.pos.clone()
  let tStop = 0
  run(v, 6, { brake: 1 }, (t) => { if (!tStop && v.speed < 0.5) tStop = t })
  console.log(`  braking from ${vb.toFixed(1)} m/s: stopped in ${tStop.toFixed(1)} s / ${v.pos.distanceTo(pb).toFixed(0)} m`)
  check(tStop > 0, `${kind} brakes to a stop`)
  // Reverse.
  run(v, 3, { brake: 1 })
  console.log('  reversing', v.speed.toFixed(1))
  check(v.speed < -1, `${kind} reverses`)
  // Steering at moderate speed: a turn.
  v.place(...FLAT)
  run(v, 1, {})
  const h0 = v.heading
  run(v, 4, { throttle: 0.6 })
  run(v, 3, { throttle: 0.5, steer: -1 })
  const turned = THREE.MathUtils.radToDeg(Math.atan2(Math.sin(v.heading - h0), Math.cos(v.heading - h0)))
  console.log(`  turned left ${turned.toFixed(0)}° in 3 s`, fmt(v))
  check(turned > 30 && v.up.y > 0.8, `${kind} steers left (heading grows) and stays up`)
}

// Bluff: a clear (tree-free) run at a bluff face west of the farmstead, found with
// tools/find-bluff-approach.ts, driven straight up in the best gear.
console.log('\n== bluff ==')
for (const kind of ['tractor', 'atv', 'truck'] as VehicleKind[]) {
  if (only && only !== kind) continue
  const v = sims[kind]!
  const yaw = THREE.MathUtils.degToRad(123.4)
  const fx = -610.3, fz = -561.1 // foot of the face
  const sx = fx + Math.sin(yaw) * 20, sz = fz + Math.cos(yaw) * 20
  v.place(sx, sz, yaw)
  if (v.spec.switchable4wd) v.fourWD = true
  if (v.spec.lowRange) v.lowRange = true
  run(v, 1, {})
  const y0 = v.pos.y
  let maxY = y0, maxSlope = 0
  run(v, 25, { throttle: 1 }, () => { maxY = Math.max(maxY, v.pos.y); maxSlope = Math.max(maxSlope, slopeDegrees(hm, v.pos.x, v.pos.z, 2)) })
  const top = Math.max(...[0, 5, 10, 15, 20, 25, 30].map((d) => sampleHeight(hm, fx - Math.sin(yaw) * d, fz - Math.cos(yaw) * d)))
  console.log(`  ${kind}: climbed ${(maxY - y0).toFixed(1)} m, steepest ground ${maxSlope.toFixed(0)}°, bluff top ${(top - y0).toFixed(1)} m above start`, fmt(v))
  check(maxY < top - 3, `${kind} can't drive up the bluff face`)
  run(v, 3, { throttle: 1 })
  console.log('  stuck reason', v.stuck)
  check(v.stuck === 'too-steep', `${kind} says it's too steep`)
  v.fourWD = !v.spec.switchable4wd
  v.lowRange = false
  const park = PARKED.find((p) => p.kind === kind)!
  v.place(park.x, park.z, park.heading) // out of the way of the next one
}

// Fords: each vehicle follows the track across the creek (the raised creek water must stay
// shallow where a track crosses: water.ts fillFords) and comes out the other side driving.
console.log('\n== fords ==')
{
  const along = (id: string, from: number, to: number) => {
    const pts = layout.paths.find((p) => p.id === id)!.points
    return pts.slice(from, to + 1)
  }
  const fords: [string, [number, number][]][] = [
    ['west ford', along('west-ford', 2, 7)],
    ['hay-track ford', along('hay-track', 1, 6)],
    ['east ford', along('east-ford', 0, 7)],
  ]
  for (const [name, route] of fords) {
    for (const kind of ['atv', 'truck', 'tractor'] as VehicleKind[]) {
      if (only && only !== kind) continue
      const v = sims[kind]!
      const [a, b] = route
      v.place(a[0], a[1], Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])))
      run(v, 1, {})
      let k = 1, deepest = 0, wasFlooded = false
      const end = route[route.length - 1]
      for (let t = 0; t < 60 * 40 && k < route.length; t++) {
        const [tx, tz] = route[k]
        if (Math.hypot(tx - v.pos.x, tz - v.pos.z) < 4) { k++; continue }
        const want = Math.atan2(-(tx - v.pos.x), -(tz - v.pos.z))
        const err = Math.atan2(Math.sin(want - v.heading), Math.cos(want - v.heading))
        v.step(1 / 60, { ...NO_CONTROLS, throttle: 0.6, steer: Math.max(-1, Math.min(1, -err * 2)) })
        world.step()
        deepest = Math.max(deepest, v.waterDepth)
        wasFlooded ||= v.flooded
      }
      const left = Math.hypot(end[0] - v.pos.x, end[1] - v.pos.z)
      console.log(`  ${name} ${kind}: deepest water ${deepest.toFixed(2)} m, ${left.toFixed(0)} m from the far end`, fmt(v))
      check(k >= route.length && !wasFlooded, `${kind} drives across the ${name} without flooding`)
      const park = PARKED.find((p) => p.kind === kind)!
      v.place(park.x, park.z, park.heading)
    }
  }
}

// Pond: drive the truck into the house pond. It floods, then recovery tows it back out.
console.log('\n== pond ==')
{
  const v = sims.truck!
  const p = getWater().ponds.find((p) => p.id === 'house-pond')!
  v.place(p.center[0] - 40, p.center[1], -Math.PI / 2) // west of it (the open bank; trees line the east), facing east
  run(v, 1, {})
  run(v, 4, { throttle: 0.6 })
  v.rememberHere()
  run(v, 12, { throttle: 0.6 })
  console.log('  in the pond?', fmt(v), 'water', v.waterDepth.toFixed(2))
  check(v.flooded && v.stuck === 'flooded', 'truck floods in deep water')
  const how = v.recover()
  run(v, 2, {})
  console.log('  recover:', how, fmt(v))
  check(!v.flooded && v.waterDepth === 0 && v.up.y > 0.95, 'recover tows it back to dry ground')
}

// Flip: put the ATV on its roof.
console.log('\n== flip ==')
{
  const v = sims.atv!
  v.place(...FLAT)
  v.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI * 0.95), true)
  v.body.setTranslation({ x: v.pos.x, y: v.pos.y + 1.5, z: v.pos.z }, true)
  run(v, 3, { throttle: 1 })
  console.log('  upside down', fmt(v))
  check(v.stuck === 'flipped', 'ATV knows it is flipped')
  const how = v.recover()
  run(v, 1.5, {})
  console.log('  recover:', how, fmt(v))
  check(how === 'righted' && v.up.y > 0.95 && v.wheelsInContact === 4, 'recover puts it back on its wheels')
}

summary()
