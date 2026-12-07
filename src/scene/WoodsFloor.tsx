import { useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { makeRockMaterial } from './rockMaterial'
import type { Heightmap } from '../terrain/heightmap'
import { sampleCreekBed, sampleHeight, slopeDegrees } from '../terrain/heightmap'
import { waterLevelAt } from '../world/water'
import { layout, type Vec2 } from '../world/layout'
import { distToPolyline, mulberry32, pointInPolygon } from '../world/geometry'
import { useTime } from '../world/time'
import { registerGameState } from '../debug/testHooks'
import { BLUFF_FULL } from './Terrain'
import { treeSpots, gladeAt } from './Trees'
import { NATURE_URL, extractModels, type ModelPart } from './natureModels'
import { NearInstances, type Placed } from './NearInstances'
import { marksAt } from '../world/groundMarks'

/**
 * Ozark woods dressing, scattered once over the whole map and drawn near the
 * camera only (NearInstances):
 *   mossy fallen logs and stumps, with shelf fungus on some
 *   mushrooms, clover and low plants on the forest floor
 *   rock piles, and in the cedar glades loose limestone
 *   old dry-stone walls along the wooded stretches of the property line
 *   wildflower meadows in patches of the pastures (not in winter)
 *   vines draped over the bluff faces
 * Nothing here has colliders: logs are low enough to step over.
 */

const CELL = 6
const COVER = 10

const hash = (x: number, z: number, k: number) => {
  const s = Math.sin(x * 91.3 + z * 47.9 + k * 13.1) * 43758.5453
  return s - Math.floor(s)
}

export function coverGrid(hm: Heightmap) {
  const { sizeX, sizeZ } = hm.meta
  const w = Math.ceil(sizeX / COVER), d = Math.ceil(sizeZ / COVER)
  const grid = new Uint8Array(w * d)
  for (const t of treeSpots(hm)) {
    const c = Math.floor((t.x + sizeX / 2) / COVER), r = Math.floor((t.z + sizeZ / 2) / COVER)
    if (c >= 0 && r >= 0 && c < w && r < d) grid[r * w + c] = Math.min(255, grid[r * w + c] + 1)
  }
  return (x: number, z: number) => {
    const c = Math.floor((x + sizeX / 2) / COVER), r = Math.floor((z + sizeZ / 2) / COVER)
    return c >= 0 && r >= 0 && c < w && r < d ? grid[r * w + c] : 0
  }
}

/** Log or stump: open bark tube (moss on top via vertex colour) and cut-wood ends. */
function woodGeometry(kind: 'log' | 'stump') {
  const bark = new THREE.CylinderGeometry(1, 1.08, 1, 9, 2, true)
  const ends = new THREE.CircleGeometry(1, 9).rotateX(-Math.PI / 2).translate(0, 0.5, 0)
  if (kind === 'log') {
    // Lie along x; both ends get a cut face.
    bark.rotateZ(Math.PI / 2)
    const other = ends.clone().rotateZ(Math.PI)
    ends.rotateZ(-Math.PI / 2)
    const merged = new THREE.BufferGeometry()
    const pos = [...(ends.attributes.position.array as Float32Array), ...(other.attributes.position.array as Float32Array)]
    const nrm = [...(ends.attributes.normal.array as Float32Array), ...(other.attributes.normal.array as Float32Array)]
    const n = ends.attributes.position.count
    const idx = Array.from(ends.index!.array).concat(Array.from(other.index!.array).map((i) => i + n))
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
    merged.setIndex(idx)
    return { bark: mossy(bark, 'y'), ends: merged }
  }
  bark.translate(0, 0.5, 0)
  return { bark: mossy(bark, 'y'), ends: ends.translate(0, 0.5, 0) }
}

/** Vertex colours: moss green where the surface faces up, plain bark elsewhere. */
function mossy(g: THREE.BufferGeometry, up: 'y') {
  const n = g.attributes.normal
  const col = new Float32Array(n.count * 3)
  for (let i = 0; i < n.count; i++) {
    const t = Math.max(0, Math.min(1, (n.getY(i) - 0.2) / 0.6)) * (up === 'y' ? 1 : 0)
    col.set([1 - t * 0.55, 1 - t * 0.2, 1 - t * 0.7], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}

/** A hanging vine mat: wandering stems with heart-shaped leaves, on transparent. */
function vineTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 512
  const g = c.getContext('2d')!
  const rand = mulberry32(19)
  for (let s = 0; s < 9; s++) {
    let x = 20 + rand() * 216, y = 0
    g.strokeStyle = '#4b3a22'
    g.lineWidth = 2
    while (y < 512) {
      const nx = x + (rand() - 0.5) * 30, ny = y + 20 + rand() * 25
      g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke()
      for (let k = 0; k < 2; k++) {
        const lx = nx + (rand() - 0.5) * 26, ly = ny - rand() * 20
        g.fillStyle = ['#3f6b2a', '#4f7d30', '#5b8a36', '#355e25'][Math.floor(rand() * 4)]
        g.beginPath()
        g.ellipse(lx, ly, 7 + rand() * 4, 6 + rand() * 3, rand() * Math.PI, 0, Math.PI * 2)
        g.fill()
      }
      x = nx
      y = ny
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

interface Scatter {
  logs: Placed[]
  stumps: Placed[]
  fungus: Placed[]
  mushrooms: Placed[]
  clover: Placed[]
  plants: Placed[]
  rocks: Placed[][]
  wall: Placed[][]
  flowers: Placed[][]
  vines: Placed[]
}

function scatter(hm: Heightmap): Scatter {
  const out: Scatter = { logs: [], stumps: [], fungus: [], mushrooms: [], clover: [], plants: [], rocks: [[], [], []], wall: [[], [], []], flowers: [[], []], vines: [] }
  const { sizeX, sizeZ } = hm.meta
  const cover = coverGrid(hm)
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)
  const put = (list: Placed[], x: number, y: number, z: number, rot: THREE.Quaternion, sc: THREE.Vector3) =>
    list.push({ x, z, matrix: new THREE.Matrix4().compose(v.set(x, y, z), rot, sc) })
  const onPath = (x: number, z: number) => layout.paths.some((p) => distToPolyline([x, z], p.points) < p.width / 2 + 1.5)
  const inPond = (x: number, z: number) => layout.ponds.some((p) => Math.hypot((x - p.center[0]) / p.radius[0], (z - p.center[1]) / p.radius[1]) < 1.4)
  const nearBuilding = (x: number, z: number) => layout.buildings.some((b) => Math.hypot(x - b.position[0], z - b.position[1]) < 20)
  // In the creek, or on its bed and gravel bars (2019 winter photo): nothing grows there.
  const wet = (x: number, z: number) => {
    if (waterLevelAt(x, z) > sampleHeight(hm, x, z) - 0.1) return true
    const cb = sampleCreekBed(hm, x, z)
    return cb.bed + cb.bar > 0.25
  }

  for (let gz = -sizeZ / 2 + CELL; gz < sizeZ / 2 - CELL; gz += CELL) {
    for (let gx = -sizeX / 2 + CELL; gx < sizeX / 2 - CELL; gx += CELL) {
      const x = gx + hash(gx, gz, 1) * CELL, z = gz + hash(gx, gz, 2) * CELL
      const roll = hash(gx, gz, 3)
      const trees = cover(x, z)
      const slope = slopeDegrees(hm, x, z)
      // Vines on the bluff faces.
      if (slope > BLUFF_FULL) {
        if (roll < 0.22) {
          const gxh = sampleHeight(hm, x + 1, z) - sampleHeight(hm, x - 1, z), gzh = sampleHeight(hm, x, z + 1) - sampleHeight(hm, x, z - 1)
          const n = new THREE.Vector3(-gxh / 2, 1, -gzh / 2).normalize()
          // Lay the card flat on the rock face: its local +z is the face normal, local y points up the slope.
          const tangentUp = new THREE.Vector3(0, 1, 0).sub(n.clone().multiplyScalar(n.y)).normalize()
          const side = new THREE.Vector3().crossVectors(tangentUp, n)
          const basis = new THREE.Matrix4().makeBasis(side, tangentUp, n)
          q.setFromRotationMatrix(basis)
          const h = 3 + hash(gx, gz, 4) * 4
          const y = sampleHeight(hm, x, z)
          put(out.vines, x + n.x * 0.25, y + n.y * 0.25, z + n.z * 0.25, q, s.set(1.5 + hash(gx, gz, 5) * 1.5, h, 1))
        }
        continue
      }
      if (slope > 32 || onPath(x, z) || inPond(x, z) || nearBuilding(x, z) || wet(x, z)) continue
      const y = sampleHeight(hm, x, z)
      const h4 = hash(gx, gz, 4), h5 = hash(gx, gz, 5), h6 = hash(gx, gz, 6)
      const yaw = h4 * Math.PI * 2
      if (trees >= 2) {
        const glade = gladeAt(hm, x, z)
        if (roll < 0.05) {
          // Fallen log, lying along the slope's contour so it rests on the ground.
          const len = 3 + h5 * 5, r = 0.18 + h6 * 0.22
          const ax = Math.cos(yaw), az = Math.sin(yaw)
          const y0 = sampleHeight(hm, x - (ax * len) / 2, z - (az * len) / 2), y1 = sampleHeight(hm, x + (ax * len) / 2, z + (az * len) / 2)
          const pitch = Math.atan2(y1 - y0, len)
          q.setFromEuler(e.set(0, -yaw, pitch, 'YZX'))
          put(out.logs, x, (y0 + y1) / 2 + r * 0.6, z, q, s.set(len, r, r))
          if (h6 > 0.55) {
            q.setFromAxisAngle(up, -yaw + Math.PI / 2)
            put(out.fungus, x + ax * len * 0.2, (y0 + y1) / 2 + r * 0.6, z + az * len * 0.2, q, s.setScalar(0.35 + r))
          }
        } else if (roll < 0.08) {
          const r = 0.25 + h5 * 0.25
          q.setFromAxisAngle(up, yaw)
          put(out.stumps, x, y - 0.1, z, q, s.set(r, 0.35 + h6 * 0.5, r))
          if (h6 > 0.6) put(out.fungus, x + r * 0.9, y + 0.15, z, q.setFromAxisAngle(up, 0), s.setScalar(0.4))
        } else if (roll < 0.12) {
          // Mushroom cluster.
          for (let k = 0; k < 3; k++) {
            q.setFromAxisAngle(up, hash(gx, gz, 10 + k) * 6.28)
            const mx = x + (hash(gx, gz, 20 + k) - 0.5) * 1.2, mz = z + (hash(gx, gz, 30 + k) - 0.5) * 1.2
            put(out.mushrooms, mx, sampleHeight(hm, mx, mz) - 0.02, mz, q, s.setScalar(0.35 + hash(gx, gz, 40 + k) * 0.4))
          }
        } else if (roll < (glade > 0.3 ? 0.2 : 0.14)) {
          // Rock pile (more of them, loose and bigger, in the glades).
          const n = 3 + Math.floor(h5 * 4)
          for (let k = 0; k < n; k++) {
            const rx = x + (hash(gx, gz, 50 + k) - 0.5) * 2.4, rz = z + (hash(gx, gz, 60 + k) - 0.5) * 2.4
            q.setFromEuler(e.set(hash(gx, gz, 70 + k) * 0.6, hash(gx, gz, 80 + k) * 6.28, 0))
            const sc = (0.18 + hash(gx, gz, 90 + k) * 0.3) * (glade > 0.3 ? 1.5 : 1)
            put(out.rocks[k % 3], rx, sampleHeight(hm, rx, rz) - sc * 0.3, rz, q, s.setScalar(sc))
          }
        } else if (roll < 0.24) {
          q.setFromAxisAngle(up, yaw)
          put(out.clover, x, y - 0.02, z, q, s.setScalar(0.6 + h5 * 0.5))
        } else if (roll < 0.3) {
          q.setFromAxisAngle(up, yaw)
          put(out.plants, x, y - 0.02, z, q, s.setScalar(0.8 + h5 * 0.8))
        }
      } else if (trees === 0 && pointInPolygon([x, z], layout.boundary)) {
        // Wildflower meadows: drifts in the pastures where a slow noise is high.
        const drift = Math.sin(x * 0.013 + Math.sin(z * 0.009) * 2) * Math.sin(z * 0.011 + Math.cos(x * 0.007) * 1.5)
        if (drift > 0.35 && roll < 0.55 * (drift - 0.35) / 0.65 + 0.1) {
          for (let k = 0; k < 3; k++) {
            const fx = x + (hash(gx, gz, 100 + k) - 0.5) * CELL, fz = z + (hash(gx, gz, 110 + k) - 0.5) * CELL
            const mk = marksAt(hm, fx, fz)
            if (mk.dirt > 0.3 || mk.mud > 0.3 || wet(fx, fz)) continue
            q.setFromAxisAngle(up, hash(gx, gz, 120 + k) * 6.28)
            put(out.flowers[k % 2], fx, sampleHeight(hm, fx, fz) - 0.03, fz, q, s.setScalar(0.5 + hash(gx, gz, 130 + k) * 0.35))
          }
        }
      }
    }
  }

  // Old dry-stone walls: along the property line where it runs through the woods, a few metres outside.
  const b = layout.boundary
  const rand = mulberry32(8)
  for (let i = 0; i < b.length; i++) {
    const a: Vec2 = b[i], c: Vec2 = b[(i + 1) % b.length]
    const len = Math.hypot(c[0] - a[0], c[1] - a[1])
    const dx = (c[0] - a[0]) / len, dz = (c[1] - a[1]) / len
    // Outward normal guess: test which side is outside the polygon.
    let nx = -dz, nz = dx
    const mid: Vec2 = [(a[0] + c[0]) / 2 + nx * 3, (a[1] + c[1]) / 2 + nz * 3]
    if (pointInPolygon(mid, b)) { nx = -nx; nz = -nz }
    for (let d = 0; d < len; d += 0.55) {
      const x = a[0] + dx * d + nx * 4, z = a[1] + dz * d + nz * 4
      if (cover(x, z) < 2 || slopeDegrees(hm, x, z) > 26 || onPath(x, z)) continue
      // Tumbled in places: gaps and lower runs.
      const decay = Math.sin(d * 0.07 + i) * 0.5 + 0.5
      if (decay < 0.25) continue
      const courses = decay > 0.6 ? 2 : 1
      for (let k = 0; k < courses; k++) {
        const sc = 0.32 + rand() * 0.14
        q.setFromEuler(e.set(rand() * 0.4, Math.atan2(-dz, dx) + (rand() - 0.5) * 0.8, rand() * 0.4))
        const jx = x + (rand() - 0.5) * 0.25, jz = z + (rand() - 0.5) * 0.25
        put(out.wall[Math.floor(rand() * 3)], jx, sampleHeight(hm, jx, jz) + k * sc * 0.75 - sc * 0.15, jz, q, s.set(sc * 1.3, sc * 0.75, sc))
      }
    }
  }
  return out
}

const cache = new WeakMap<Heightmap, Scatter>()
const woodsScatter = (hm: Heightmap) => {
  let s = cache.get(hm)
  if (!s) cache.set(hm, (s = scatter(hm)))
  return s
}

export function WoodsFloor({ hm }: { hm: Heightmap }) {
  const { scene } = useGLTF(NATURE_URL)
  const season = useTime((s) => s.season)
  const models = useMemo(() => extractModels(scene), [scene])
  const s = useMemo(() => woodsScatter(hm), [hm])
  useEffect(
    () =>
      registerGameState('woodsFloor', () => ({
        logs: s.logs.length, stumps: s.stumps.length, mushrooms: s.mushrooms.length, rocks: s.rocks.flat().length,
        wallStones: s.wall.flat().length, flowers: s.flowers.flat().length, vines: s.vines.length,
        firstLog: s.logs[0] ? [Math.round(s.logs[0].x), Math.round(s.logs[0].z)] : null,
      })),
    [s],
  )

  const mats = useMemo(() => {
    const dead = models.get('DeadTree_1')!.near.find((p) => !p.leaf)!.material as THREE.MeshStandardMaterial
    const bark = dead.clone()
    bark.vertexColors = true
    bark.side = THREE.FrontSide
    const cut = new THREE.MeshStandardMaterial({ color: '#b39469', roughness: 0.9, flatShading: true })
    const rock = makeRockMaterial({ color: '#aaa498', moss: 0.75 })
    const vine = new THREE.MeshStandardMaterial({ map: vineTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 })
    return { bark, cut, rock, vine }
  }, [models])
  useEffect(() => {
    mats.vine.color.set(season === 'winter' ? '#8a7457' : season === 'fall' ? '#c98a4a' : '#ffffff')
  }, [season, mats])
  useEffect(() => () => { mats.vine.map?.dispose(); Object.values(mats).forEach((m) => m.dispose()) }, [mats])

  const geo = useMemo(() => ({ log: woodGeometry('log'), stump: woodGeometry('stump'), card: new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0) }), [])

  /** A kit model's near parts, or its rock-like parts re-materialled in plain limestone. */
  const parts = (name: string): ModelPart[] => models.get(name)?.near ?? []
  const rockParts = (name: string) => (models.get(name)?.mid ?? []).map((p) => ({ geometry: p.geometry, material: mats.rock }))

  return (
    <group>
      <NearInstances items={s.logs} parts={[{ geometry: geo.log.bark, material: mats.bark }, { geometry: geo.log.ends, material: mats.cut }]} radius={150} />
      <NearInstances items={s.stumps} parts={[{ geometry: geo.stump.bark, material: mats.bark }, { geometry: geo.stump.ends, material: mats.cut }]} radius={150} />
      <NearInstances items={s.fungus} parts={parts('Mushroom_Laetiporus')} radius={85} castShadow={false} />
      <NearInstances items={s.mushrooms} parts={parts('Mushroom_Common')} radius={75} castShadow={false} visible={season !== 'winter'} />
      <NearInstances items={s.clover} parts={parts('Clover_1')} radius={75} castShadow={false} visible={season !== 'winter'} />
      <NearInstances items={s.plants} parts={parts('Plant_1')} radius={85} castShadow={false} />
      {['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'].map((r, i) => (
        <NearInstances key={r} items={s.rocks[i]} parts={rockParts(r)} radius={160} />
      ))}
      {['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'].map((r, i) => (
        <NearInstances key={`wall-${r}`} items={s.wall[i]} parts={rockParts(r)} radius={140} />
      ))}
      {['Flower_3_Group', 'Flower_4_Group'].map((f, i) => (
        <NearInstances key={f} items={s.flowers[i]} parts={parts(f)} radius={110} castShadow={false} visible={season !== 'winter'} />
      ))}
      <NearInstances items={s.vines} parts={[{ geometry: geo.card, material: mats.vine }]} radius={220} castShadow={false} />
    </group>
  )
}
