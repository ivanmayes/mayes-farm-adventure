import { useMemo } from 'react'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { layout, type Path, type Vec2 } from '../world/layout'
import { makePathTexture } from '../world/textures'

/** Resample a polyline every `step` meters (keeps corners smooth enough for draping). */
function resample(points: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [points[0]]
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n = Math.max(1, Math.ceil(len / step))
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  return out
}

/** A strip draped on the terrain, 3 vertices across so it bends over crowns and ditches. */
function ribbonGeometry(hm: Heightmap, path: Path) {
  const pts = resample(path.points, 2)
  const positions: number[] = []
  const uvs: number[] = []
  const index: number[] = []
  let along = 0
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    let dx = next[0] - prev[0], dz = next[1] - prev[1]
    const len = Math.hypot(dx, dz) || 1
    dx /= len; dz /= len
    if (i > 0) along += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    for (const [k, u] of [[-1, 0], [0, 0.5], [1, 1]] as const) {
      const off = (path.width / 2) * k
      const x = pts[i][0] - dz * off
      const z = pts[i][1] + dx * off
      positions.push(x, sampleHeight(hm, x, z) + 0.15, z)
      uvs.push(u, along / path.width)
    }
    if (i > 0) {
      const a = (i - 1) * 3
      const b = i * 3
      index.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(index)
  geo.computeVertexNormals()
  return geo
}

function PathMesh({ hm, path }: { hm: Heightmap; path: Path }) {
  const { geometry, material } = useMemo(() => {
    const map = makePathTexture(path.kind)
    return {
      geometry: ribbonGeometry(hm, path),
      material: new THREE.MeshStandardMaterial({
        map,
        roughness: 1,
        // Tracks are only the ruts: the grass between shows through.
        ...(path.kind === 'track' ? { transparent: true, depthWrite: false } : {}),
        // The strip's winding depends on travel direction; draw both sides.
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    }
  }, [hm, path])
  return <mesh geometry={geometry} material={material} receiveShadow />
}

export function Paths({ hm }: { hm: Heightmap }) {
  return (
    <group>
      {layout.paths.map((p) => (
        <PathMesh key={p.id} hm={hm} path={p} />
      ))}
    </group>
  )
}
