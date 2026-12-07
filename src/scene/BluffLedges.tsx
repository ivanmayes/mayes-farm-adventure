import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { mulberry32 } from '../world/geometry'
import { makeRockMaterial } from './rockMaterial'
import { registerGameState } from '../debug/testHooks'
import { CLIMB_FACE } from '../world/bluffStretch'

/**
 * Bedded limestone on every bluff face: flat ledges stacked up the face, each one sticking out a
 * little over the one below, broken into blocks at the joints, with a thicker cap rock at the rim.
 *
 * The ledge lines come from 1 m lidar (scripts/bluff-ledges.py -> public/terrain/bluffs.json):
 * contour lines every ~1.1 m of height, kept where they cross a steep face, each point with its
 * outward (downhill) direction. Each slab's back is buried in the hillside, so only its top,
 * front and underside show. Visual only: the terrain and the outcrop rocks are what you collide with.
 */

interface Run {
  y: number
  top: boolean
  /** x, z, outward x, outward z, per point. */
  p: number[]
}

/** How far each slab reaches back into the hill (m). */
const BACK = 1.8
/** Chunk size for culling (m). */
const CHUNK = 160

const TOP = new THREE.Color(0.96, 0.94, 0.88)
const FRONT = new THREE.Color(0.8, 0.78, 0.72)
const UNDER = new THREE.Color(0.42, 0.4, 0.37)

function buildChunks(runs: Run[]) {
  const rand = mulberry32(31)
  const chunks = new Map<string, { pos: number[]; col: number[] }>()
  const chunkOf = (x: number, z: number) => {
    const k = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`
    let c = chunks.get(k)
    if (!c) chunks.set(k, (c = { pos: [], col: [] }))
    return c
  }
  const quad = (c: { pos: number[]; col: number[] }, a: number[], b: number[], d: number[], e: number[], col: THREE.Color, shade = 1) => {
    // a-b-d-e counter-clockwise seen from outside: two triangles a,b,d and a,d,e.
    for (const v of [a, b, d, a, d, e]) {
      c.pos.push(v[0], v[1], v[2])
      c.col.push(col.r * shade, col.g * shade, col.b * shade)
    }
  }
  // The climbing bluff (north woods) is stretched for the climbing game and has its own cliff mesh (games/climbing).
  const onClimbFace = (x: number, z: number) => CLIMB_FACE.some((s) => Math.hypot(x - s.x, z - s.z) < 16)
  for (const run of runs) {
    const n = run.p.length / 4
    if (onClimbFace(run.p[0], run.p[1]) || onClimbFace(run.p[run.p.length - 4], run.p[run.p.length - 3])) continue
    if (n < 2) continue
    let i = 0
    while (i < n - 1) {
      // One block: 2-5 segments (3-7.5 m), its own thickness, overhang and a small step in height.
      const len = 2 + Math.floor(rand() * 4)
      const j = Math.min(n - 1, i + len)
      const thick = run.top ? 0.8 + rand() * 0.7 : 0.3 + rand() * 0.5
      const over = run.top ? 0.6 + rand() * 0.6 : 0.15 + rand() * 0.55
      const yTop = run.y + (rand() - 0.5) * 0.16
      const shade = 0.85 + rand() * 0.25
      const c = chunkOf(run.p[i * 4], run.p[i * 4 + 1])
      // Corner positions for each point of the block: back-top, front-top, front-bottom, back-bottom.
      const rows: number[][][] = []
      for (let k = i; k <= j; k++) {
        const x = run.p[k * 4], z = run.p[k * 4 + 1], nx = run.p[k * 4 + 2], nz = run.p[k * 4 + 3]
        // Ragged front edge; the joints at the block ends pull back a little.
        const end = k === i || k === j
        const o = over * (end ? 0.75 : 0.85 + rand() * 0.3)
        const sag = end ? 0.04 : (rand() - 0.5) * 0.06
        const fx = x + nx * o, fz = z + nz * o
        const bx = x - nx * BACK, bz = z - nz * BACK
        // The underside is cut back under the overhang (undercut), so the ledge reads as a shelf.
        const ux = x + nx * o * 0.55, uz = z + nz * o * 0.55
        rows.push([
          [bx, yTop, bz],
          [fx, yTop - sag, fz],
          [ux, yTop - thick - sag, uz],
          [bx, yTop - thick - 0.2, bz],
        ])
      }
      for (let k = 0; k < rows.length - 1; k++) {
        const a = rows[k], b = rows[k + 1]
        // Which way round depends on the run's direction relative to its outward normal.
        const tx = b[1][0] - a[1][0], tz = b[1][2] - a[1][2]
        const ox = a[1][0] - a[0][0], oz = a[1][2] - a[0][2]
        const flip = tx * oz - tz * ox > 0
        const q = (p0: number[], p1: number[], p2: number[], p3: number[], col: THREE.Color, s: number) =>
          flip ? quad(c, p0, p3, p2, p1, col, s) : quad(c, p0, p1, p2, p3, col, s)
        q(a[0], b[0], b[1], a[1], TOP, shade) // top
        q(a[1], b[1], b[2], a[2], FRONT, shade) // front
        q(a[2], b[2], b[3], a[3], UNDER, shade) // underside
      }
      // End caps (the material is double-sided, so winding doesn't matter here).
      for (const r of [rows[0], rows[rows.length - 1]]) quad(c, r[0], r[1], r[2], r[3], FRONT, shade * 0.9)
      i = j
    }
  }
  return [...chunks.values()].map(({ pos, col }) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  })
}

export function BluffLedges() {
  const [runs, setRuns] = useState<Run[] | null>(null)
  useEffect(() => {
    let alive = true
    fetch(`${import.meta.env.BASE_URL}terrain/bluffs.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setRuns(d.runs))
      .catch(() => {})
    return () => { alive = false }
  }, [])
  const material = useMemo(() => {
    // Pale grey limestone, a little moss on the flat tops.
    const m = makeRockMaterial({ color: '#c9c3b4', moss: 0.35, scale: 2.6 })
    m.vertexColors = true
    // Double-sided: the run direction decides the winding, and a wrong guess must never punch a hole.
    m.side = THREE.DoubleSide
    return m
  }, [])
  const geos = useMemo(() => (runs ? buildChunks(runs) : []), [runs])
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos])
  useEffect(() => registerGameState('bluffLedges', () => ({ runs: runs?.length ?? 0, chunks: geos.length, triangles: geos.reduce((s, g) => s + g.attributes.position.count / 3, 0) })), [runs, geos])
  useEffect(() => () => material.dispose(), [material])
  return (
    <group>
      {geos.map((g, i) => (
        <mesh key={i} geometry={g} material={material} castShadow receiveShadow />
      ))}
    </group>
  )
}
