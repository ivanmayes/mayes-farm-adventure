import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { computeTerrainColors } from '../terrain/terrainColors'
import { makeGroundDetailTexture } from '../world/textures'

// Kept here so existing imports (Trees, Bluffs, Water) keep working.
export { BLUFF_FULL, BLUFF_START, creekHalfWidth } from '../terrain/terrainColors'

/**
 * Chunked terrain with distance LOD.
 *
 * The heightmap (2 m samples) is cut into square chunks. Each chunk builds a
 * mesh at 1x, 2x, 4x or 8x sample spacing on demand and shows the one that
 * fits its distance to the camera. Skirts (short walls hanging down from each
 * chunk edge) hide cracks where neighbours use different levels. Normals and
 * colours always come from the full-resolution data, so lighting stays crisp
 * even on coarse chunks. Close-up detail is added per pixel in the shader.
 */

/** Cells per chunk side. Must divide (width - 1). */
const CHUNK_CELLS = 80
/** Distance thresholds (m) for each LOD step: 1, 2, 4, 8 samples per vertex. */
const LOD_DISTANCES = [260, 600, 1200]
const LOD_STEPS = [1, 2, 4, 8]

interface Shared {
  hm: Heightmap
  colors: Uint8Array
  material: THREE.MeshStandardMaterial
}

/** Full-resolution normal at a sample, from central differences. */
function normalAt(hm: Heightmap, c: number, r: number, out: Float32Array, o: number) {
  const { width: W, depth: D, sizeX, sizeZ } = hm.meta
  const h = hm.heights
  const cx = sizeX / (W - 1), cz = sizeZ / (D - 1)
  const l = h[r * W + Math.max(0, c - 1)], rr = h[r * W + Math.min(W - 1, c + 1)]
  const u = h[Math.max(0, r - 1) * W + c], d = h[Math.min(D - 1, r + 1) * W + c]
  const nx = (l - rr) / (2 * cx), nz = (u - d) / (2 * cz)
  const len = Math.hypot(nx, 1, nz)
  out[o] = nx / len
  out[o + 1] = 1 / len
  out[o + 2] = nz / len
}

function buildChunkGeometry(s: Shared, c0: number, r0: number, step: number) {
  const { hm, colors } = s
  const { width: W, sizeX, sizeZ } = hm.meta
  const cx = sizeX / (W - 1), cz = sizeZ / (hm.meta.depth - 1)
  const n = CHUNK_CELLS / step // quads per side
  const vSide = n + 1
  const count = vSide * vSide + 4 * vSide
  const pos = new Float32Array(count * 3)
  const nrm = new Float32Array(count * 3)
  const col = new Uint8Array(count * 3)
  const uv = new Float32Array(count * 2)

  const put = (v: number, c: number, r: number, drop: number) => {
    const i = r * W + c
    const x = -sizeX / 2 + c * cx, z = -sizeZ / 2 + r * cz
    pos[v * 3] = x
    pos[v * 3 + 1] = hm.heights[i] - drop
    pos[v * 3 + 2] = z
    normalAt(hm, c, r, nrm, v * 3)
    col[v * 3] = colors[i * 3]
    col[v * 3 + 1] = colors[i * 3 + 1]
    col[v * 3 + 2] = colors[i * 3 + 2]
    uv[v * 2] = x / 6
    uv[v * 2 + 1] = z / 6
  }

  for (let j = 0; j < vSide; j++) for (let k = 0; k < vSide; k++) put(j * vSide + k, c0 + k * step, r0 + j * step, 0)

  const index: number[] = []
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < n; k++) {
      const a = j * vSide + k, b = a + 1, c = a + vSide, d = c + 1
      index.push(a, c, b, b, c, d)
    }
  }

  // Skirts: one strip per edge, hanging below the surface to hide LOD cracks.
  const drop = 2 + step * 2
  let v = vSide * vSide
  const edges: [number, number][][] = [
    Array.from({ length: vSide }, (_, k) => [k, 0]),
    Array.from({ length: vSide }, (_, k) => [k, n]),
    Array.from({ length: vSide }, (_, j) => [0, j]),
    Array.from({ length: vSide }, (_, j) => [n, j]),
  ]
  for (const edge of edges) {
    const start = v
    for (const [k, j] of edge) put(v++, c0 + k * step, r0 + j * step, drop)
    for (let e = 0; e < edge.length - 1; e++) {
      const [k1, j1] = edge[e], [k2, j2] = edge[e + 1]
      const top1 = j1 * vSide + k1, top2 = j2 * vSide + k2
      const bot1 = start + e, bot2 = start + e + 1
      // Both windings, so the skirt shows from either side.
      index.push(top1, bot1, top2, top2, bot1, bot2, top1, top2, bot1, top2, bot2, bot1)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3, true))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setIndex(index)
  geo.computeBoundingSphere()
  return geo
}

function Chunk({ shared, c0, r0 }: { shared: Shared; c0: number; r0: number }) {
  const mesh = useRef<THREE.Mesh>(null)
  const cache = useRef(new Map<number, THREE.BufferGeometry>())
  const level = useRef(-1)
  const { center, half } = useMemo(() => {
    const { width: W, sizeX, sizeZ, depth } = shared.hm.meta
    const mid = c0 + CHUNK_CELLS / 2, midR = r0 + CHUNK_CELLS / 2
    return {
      center: new THREE.Vector3(
        -sizeX / 2 + (mid * sizeX) / (W - 1),
        shared.hm.heights[midR * W + mid],
        -sizeZ / 2 + (midR * sizeZ) / (depth - 1),
      ),
      half: (CHUNK_CELLS * sizeX) / (W - 1) / 2,
    }
  }, [shared, c0, r0])

  useEffect(() => {
    const geos = cache.current
    level.current = -1
    return () => {
      geos.forEach((g) => g.dispose())
      geos.clear()
    }
  }, [shared])

  useFrame(({ camera }) => {
    const m = mesh.current
    if (!m) return
    // Rough distance to the chunk's nearest edge.
    const d = Math.max(0, camera.position.distanceTo(center) - half)
    let want = LOD_DISTANCES.findIndex((t) => d < t)
    if (want === -1) want = LOD_STEPS.length - 1
    // Hysteresis: only go coarser once clearly past the threshold.
    if (level.current >= 0 && want > level.current && d < LOD_DISTANCES[level.current] + 30) want = level.current
    if (want === level.current) return
    level.current = want
    let g = cache.current.get(want)
    if (!g) {
      g = buildChunkGeometry(shared, c0, r0, LOD_STEPS[want])
      cache.current.set(want, g)
    }
    m.geometry = g
  })

  return <mesh ref={mesh} material={shared.material} receiveShadow castShadow />
}

/** Adds the aerial photo, per-pixel detail bumps and rock strata to the standard material. */
function patchMaterial(mat: THREE.MeshStandardMaterial, hm: Heightmap, aerial: THREE.Texture | null) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.aerialMap = { value: aerial }
    shader.uniforms.tileSize = { value: new THREE.Vector2(hm.meta.sizeX, hm.meta.sizeZ) }
    shader.defines = { ...shader.defines, USE_AERIAL: aerial ? 1 : 0 }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNormal = normalize(mat3(modelMatrix) * objectNormal);',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb * vColor.rgb * (USE_AERIAL == 1 ? 2.0 : 1.0);')
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNormal;
        uniform sampler2D aerialMap;
        uniform vec2 tileSize;
        float th(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tn(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(th(i), th(i + vec2(1, 0)), u.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), u.x), u.y);
        }
        float tfbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * tn(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float camDist = length(vWPos - cameraPosition);
        float rock = smoothstep(0.88, 0.79, vWNormal.y); // ~28-38 degrees
        // Broad per-pixel colour variation so big pastures aren't flat.
        diffuseColor.rgb *= 0.86 + 0.28 * tfbm(vWPos.xz * 0.08);
        // Limestone strata: thin horizontal beds, sharper than the 2 m vertex colours.
        float beds = sin(vWPos.y * 3.1 + tfbm(vWPos.xz * 0.15) * 4.0);
        diffuseColor.rgb *= mix(1.0, 0.8 + 0.2 * smoothstep(-0.3, 0.6, beds), rock);
        #if USE_AERIAL
          vec2 auv = vec2((vWPos.x + tileSize.x * 0.5) / tileSize.x, 1.0 - (vWPos.z + tileSize.y * 0.5) / tileSize.y);
          diffuseColor.rgb *= texture2D(aerialMap, auv).rgb * 1.3;
        #endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Close-up relief: tufts and dips on grass, chunky ledges on rock. Fades out with distance.
          float fade = 1.0 - smoothstep(40.0, 220.0, camDist);
          if (fade > 0.0) {
            vec2 p = vWPos.xz * mix(0.9, 0.45, rock);
            float e = 0.08;
            float h0 = tfbm(p);
            vec3 bumpW = vec3(h0 - tfbm(p + vec2(e, 0.0)), 0.0, h0 - tfbm(p + vec2(0.0, e))) / e;
            bumpW.y += rock * cos(vWPos.y * 3.1) * 0.6;
            float strength = mix(0.18, 0.45, rock) * fade;
            normal = normalize(normal + (viewMatrix * vec4(bumpW, 0.0)).xyz * strength);
          }
        }`,
      )
  }
  mat.needsUpdate = true
}

export function Terrain({ hm }: { hm: Heightmap }) {
  const aerial = useMemo(() => {
    if (!hm.aerialUrl) return null
    const tex = new THREE.TextureLoader().load(hm.aerialUrl)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    return tex
  }, [hm])

  const shared = useMemo<Shared>(() => {
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: makeGroundDetailTexture(),
      roughness: 0.95,
      metalness: 0,
    })
    patchMaterial(material, hm, aerial)
    return { hm, colors: computeTerrainColors(hm), material }
  }, [hm, aerial])

  const chunks = useMemo(() => {
    const out: [number, number][] = []
    const { width: W, depth: D } = hm.meta
    for (let r = 0; r + CHUNK_CELLS < D; r += CHUNK_CELLS) for (let c = 0; c + CHUNK_CELLS < W; c += CHUNK_CELLS) out.push([c, r])
    return out
  }, [hm])

  return (
    <group>
      {chunks.map(([c, r]) => (
        <Chunk key={`${c},${r}`} shared={shared} c0={c} r0={r} />
      ))}
    </group>
  )
}
