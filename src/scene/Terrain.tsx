import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { createNoise2D } from 'simplex-noise'
import type { Heightmap } from '../terrain/heightmap'
import { sampleTreeCover } from '../terrain/heightmap'
import { CREEK_TREE_FLOW, layout } from '../world/layout'
import { distToSegment, mulberry32, pointInPolygon, smoothstep } from '../world/geometry'
import { makeGroundDetailTexture } from '../world/textures'

const grass = new THREE.Color('#7f8a45')
const grassDry = new THREE.Color('#a39a5e')
const grassLush = new THREE.Color('#5e7a35')
const forestFloor = new THREE.Color('#3d4a26')
const limestone = new THREE.Color('#b8b09c')
const limestoneDark = new THREE.Color('#6f6a5e')
const mud = new THREE.Color('#5a4a34')

/** Bluff faces start at this slope (degrees) and are fully rock past BLUFF_FULL. */
export const BLUFF_START = 28
export const BLUFF_FULL = 38

/** Distance to the nearest creek that is big enough to matter, and that creek's flow there. */
function nearestCreek(x: number, z: number) {
  let best = Infinity
  let flow = 0
  for (const c of layout.creeks) {
    for (let i = 0; i < c.points.length - 1; i++) {
      if (c.flow[i] < CREEK_TREE_FLOW) continue
      const a = c.points[i], b = c.points[i + 1]
      // Cheap reject before the exact test.
      if (Math.abs(x - a[0]) > 60 && Math.abs(x - b[0]) > 60) continue
      if (Math.abs(z - a[1]) > 60 && Math.abs(z - b[1]) > 60) continue
      const { dist } = distToSegment([x, z], a, b)
      if (dist < best) { best = dist; flow = c.flow[i] }
    }
  }
  return { dist: best, flow }
}

/** Creek channel half-width in meters for a given catchment. */
export function creekHalfWidth(flow: number) {
  return 1 + 2.2 * Math.max(0, Math.log10(flow / CREEK_TREE_FLOW))
}

/** The ground: one big mesh built straight from the heightmap grid. */
export function Terrain({ hm }: { hm: Heightmap }) {
  const aerial = useMemo(() => {
    if (!hm.aerialUrl) return null
    const tex = new THREE.TextureLoader().load(hm.aerialUrl)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    return tex
  }, [hm])

  const { geometry, material } = useMemo(() => {
    const { width, depth, sizeX, sizeZ } = hm.meta
    const geo = new THREE.PlaneGeometry(sizeX, sizeZ, width - 1, depth - 1)
    geo.rotateX(-Math.PI / 2) // row 0 ends up at z = -sizeZ/2 (north), matching the heightmap
    const pos = geo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) pos.setY(i, hm.heights[i])
    geo.computeVertexNormals()
    const nrm = geo.attributes.normal as THREE.BufferAttribute

    // Second UV set: 0..1 over the whole tile for the aerial photo (row 0 = north = v 1).
    const uv = geo.attributes.uv as THREE.BufferAttribute
    const uv1 = new Float32Array(uv.count * 2)
    for (let i = 0; i < uv.count; i++) {
      uv1[i * 2] = (pos.getX(i) + sizeX / 2) / sizeX
      uv1[i * 2 + 1] = 1 - (pos.getZ(i) + sizeZ / 2) / sizeZ
      // First UV set repeats every 6 m for the ground detail texture.
      uv.setXY(i, pos.getX(i) / 6, pos.getZ(i) / 6)
    }
    geo.setAttribute('aerialUv', new THREE.BufferAttribute(uv1, 2))

    const colors = new Float32Array(pos.count * 3)
    const noise = createNoise2D(mulberry32(42))
    const c = new THREE.Color()
    const hasAerial = !!hm.aerialUrl
    let minH = Infinity, maxH = -Infinity
    for (const h of hm.heights) { minH = Math.min(minH, h); maxH = Math.max(maxH, h) }

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const h = hm.heights[i]
      const slopeDeg = (Math.acos(Math.min(1, nrm.getY(i))) * 180) / Math.PI
      const n = noise(x / 40, z / 40) * 0.5 + noise(x / 9, z / 9) * 0.25

      if (hasAerial) {
        // The photo carries the colour; vertex colour is a multiplier (white = photo as-is).
        c.setRGB(1, 1, 1)
      } else {
        const t = (h - minH) / Math.max(maxH - minH, 1)
        const inside = pointInPolygon([x, z], layout.boundary)
        c.copy(grass).lerp(grassLush, smoothstep(0.4, 0.05, t) * 0.7)
        c.lerp(grassDry, smoothstep(0.55, 1, t + n * 0.2) * 0.5)
        // Pasture patchiness: dormant tan fescue vs. greener clover, mowed vs. grazed.
        const patch = noise(x / 70 + 11, z / 70 - 7) * 0.6 + noise(x / 18, z / 18) * 0.4
        c.lerp(grassDry, smoothstep(0.05, 0.6, patch) * 0.55)
        c.lerp(grassLush, smoothstep(-0.1, -0.6, patch) * 0.45)
        const cover = sampleTreeCover(hm, x, z) ?? (inside ? 0 : 1)
        c.lerp(forestFloor, cover)
      }

      // Bluffs: exposed limestone on the steep faces, with darker bands (bedding planes).
      const rock = smoothstep(BLUFF_START, BLUFF_FULL, slopeDeg + n * 6)
      if (rock > 0) {
        const band = 0.5 + 0.5 * Math.sin(h * 2.2 + n * 3)
        const rc = limestone.clone().lerp(limestoneDark, band * 0.6)
        if (hasAerial) rc.multiplyScalar(1.6) // undo the photo's darkness on cliffs
        c.lerp(rc, rock)
      }

      // Creek beds: gravel/mud along the channel.
      const creek = nearestCreek(x, z)
      if (creek.dist < 12) {
        const wet = 1 - smoothstep(creekHalfWidth(creek.flow) * 0.8, creekHalfWidth(creek.flow) * 2.5, creek.dist)
        const bed = hasAerial ? new THREE.Color(1.05, 1.0, 0.92) : mud
        c.lerp(bed, wet * 0.7)
      }

      const k = 1 + n * (hasAerial ? 0.04 : 0.12)
      colors[i * 3] = c.r * k
      colors[i * 3 + 1] = c.g * k
      colors[i * 3 + 2] = c.b * k
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: makeGroundDetailTexture(),
      roughness: 0.95,
      metalness: 0,
    })
    return { geometry: geo, material: mat }
  }, [hm])

  // Aerial photo goes on the second UV set and multiplies with the detail texture.
  useEffect(() => {
    if (!aerial) return
    material.onBeforeCompile = (shader) => {
      shader.uniforms.aerialMap = { value: aerial }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aerialUv;\nvarying vec2 vAerialUv;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvAerialUv = aerialUv;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D aerialMap;\nvarying vec2 vAerialUv;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          vec3 aerial = texture2D(aerialMap, vAerialUv).rgb;
          // Brighten a little: aerial photos already contain sunlight and look dull when lit again.
          diffuseColor.rgb *= aerial * 1.3;`,
        )
    }
    material.needsUpdate = true
  }, [aerial, material])

  return <mesh geometry={geometry} material={material} receiveShadow />
}
