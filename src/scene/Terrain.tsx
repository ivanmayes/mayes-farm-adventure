import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { GROUND_TINT, useTime } from '../world/time'
import type { Heightmap } from '../terrain/heightmap'
import { computeTerrainColors } from '../terrain/terrainColors'
import { groundMarks, MARKS_RES } from '../world/groundMarks'
import { roadField, ROAD_RES, EDGE_IN, EDGE_OUT, TRACK_MAX } from '../world/roads'
import { registerGameState } from '../debug/testHooks'
import { stretchBounds, useStretch } from '../world/bluffStretch'
import { WEATHER_UNIFORMS } from '../world/sky'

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
  /** Per-sample texture weights: forest floor, rock, creek gravel. */
  surface: Uint8Array
  material: THREE.MeshStandardMaterial
}

/**
 * Scanned ground materials (ambientCG, CC0). `mean` is each colour map's
 * average linear colour: the shader divides by it, so the photo adds texture
 * while the per-vertex colours keep deciding the overall hue. `scale` is the
 * tile size in meters.
 */
const GROUND = {
  grass: { scale: 2.5, mean: [0.1267, 0.1611, 0.0348] },
  forest: { scale: 3, mean: [0.3271, 0.1813, 0.0714] },
  rock: { scale: 4, mean: [0.24, 0.2061, 0.0502] },
  gravel: { scale: 1.6, mean: [0.7066, 0.6805, 0.6271] },
} as const
type GroundName = keyof typeof GROUND

function loadGroundTextures() {
  const loader = new THREE.TextureLoader()
  const base = import.meta.env.BASE_URL
  const load = (name: GroundName, kind: 'color' | 'normal') => {
    const t = loader.load(`${base}textures/${name}_${kind}.jpg`)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    t.colorSpace = kind === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace
    return t
  }
  const names = Object.keys(GROUND) as GroundName[]
  return Object.fromEntries(names.map((n) => [n, { color: load(n, 'color'), normal: load(n, 'normal') }])) as Record<
    GroundName,
    { color: THREE.Texture; normal: THREE.Texture }
  >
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
  const { hm, colors, surface } = s
  const { width: W, sizeX, sizeZ } = hm.meta
  const cx = sizeX / (W - 1), cz = sizeZ / (hm.meta.depth - 1)
  const n = CHUNK_CELLS / step // quads per side
  const vSide = n + 1
  const count = vSide * vSide + 4 * vSide
  const pos = new Float32Array(count * 3)
  const nrm = new Float32Array(count * 3)
  const col = new Uint8Array(count * 3)
  const surf = new Uint8Array(count * 3)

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
    surf[v * 3] = surface[i * 3]
    surf[v * 3 + 1] = surface[i * 3 + 1]
    surf[v * 3 + 2] = surface[i * 3 + 2]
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
  geo.setAttribute('surf', new THREE.BufferAttribute(surf, 3, true))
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

  // The climbing bluff rose or fell (world/bluffStretch.ts): chunks it touches build again.
  useEffect(() => {
    const b = stretchBounds()
    if (center.x + half < b.minX || center.x - half > b.maxX || center.z + half < b.minZ || center.z - half > b.maxZ) return
    return useStretch.subscribe(() => {
      const old = [...cache.current.values()]
      cache.current.clear()
      level.current = -1
      // Dispose after the mesh has moved to the new geometry (next frame).
      requestAnimationFrame(() => requestAnimationFrame(() => old.forEach((g) => g.dispose())))
    })
  }, [center, half])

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

/** Cattle trails and mud (world/groundMarks.ts) as an RG texture over the property. */
function makeMarksTexture(hm: Heightmap) {
  const m = groundMarks(hm)
  const tex = new THREE.DataTexture(m.data, m.width, m.depth, THREE.RGFormat, THREE.UnsignedByteType)
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 8
  tex.needsUpdate = true
  return {
    tex,
    origin: new THREE.Vector2(m.x0, m.z0),
    size: new THREE.Vector2(m.width * MARKS_RES, m.depth * MARKS_RES),
  }
}

/** Roads, lanes and tracks (world/roads.ts) as an RGBA distance texture. */
function makeRoadTexture(hm: Heightmap) {
  const f = roadField(hm)
  const tex = new THREE.DataTexture(f.data, f.width, f.depth, THREE.RGBAFormat, THREE.UnsignedByteType)
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 8
  tex.needsUpdate = true
  // Texel i's centre is at x0 + i * ROAD_RES, so the texture starts half a texel before it.
  return {
    tex,
    origin: new THREE.Vector2(f.x0 - ROAD_RES / 2, f.z0 - ROAD_RES / 2),
    size: new THREE.Vector2(f.width * ROAD_RES, f.depth * ROAD_RES),
  }
}

/** Road gravel and worn lane colours (linear). */
const ROAD_GRAVEL = new THREE.Color('#d2cfc6') // crushed limestone, near white in sun (Ivan's photos)
const LANE_DIRT = new THREE.Color('#86704f')

/** Worn dirt and mud colours (linear). */
const DIRT = new THREE.Color('#8a7357')
const MUD = new THREE.Color('#4a3a2a')

/**
 * Adds scanned ground textures (grass, leaf litter, limestone, creek gravel),
 * the optional aerial photo, close-up relief and rock strata, cattle trails and mud to the standard material.
 */
function patchMaterial(
  mat: THREE.MeshStandardMaterial,
  hm: Heightmap,
  aerial: THREE.Texture | null,
  ground: ReturnType<typeof loadGroundTextures>,
  marks: ReturnType<typeof makeMarksTexture>,
  roads: ReturnType<typeof makeRoadTexture>,
) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.marksMap = { value: marks.tex }
    // Weather (world/sky.ts): shared objects, so every chunk follows the same values.
    shader.uniforms.uWet = WEATHER_UNIFORMS.uWet
    shader.uniforms.uSnowCover = WEATHER_UNIFORMS.uSnowCover
    shader.uniforms.uPuddleSky = WEATHER_UNIFORMS.uPuddleSky
    shader.uniforms.uRainTime = WEATHER_UNIFORMS.uRainTime
    shader.uniforms.uRain = WEATHER_UNIFORMS.uRain
    shader.uniforms.marksOrigin = { value: marks.origin }
    shader.uniforms.marksSize = { value: marks.size }
    shader.uniforms.roadMap = { value: roads.tex }
    shader.uniforms.roadOrigin = { value: roads.origin }
    shader.uniforms.roadSize = { value: roads.size }
    shader.uniforms.roadGravel = { value: ROAD_GRAVEL }
    shader.uniforms.laneDirt = { value: LANE_DIRT }
    shader.uniforms.dirtColor = { value: DIRT }
    shader.uniforms.mudColor = { value: MUD }
    shader.uniforms.aerialMap = { value: aerial }
    shader.uniforms.tileSize = { value: new THREE.Vector2(hm.meta.sizeX, hm.meta.sizeZ) }
    for (const [name, g] of Object.entries(GROUND)) {
      const t = ground[name as GroundName]
      shader.uniforms[`${name}Col`] = { value: t.color }
      shader.uniforms[`${name}Nrm`] = { value: t.normal }
      shader.uniforms[`${name}Mean`] = { value: new THREE.Vector3(...g.mean) }
      shader.uniforms[`${name}Scale`] = { value: 1 / g.scale }
    }
    shader.defines = { ...shader.defines, USE_AERIAL: aerial ? 1 : 0 }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 surf;\nvarying vec3 vSurf;\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvSurf = surf;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNormal = normalize(mat3(modelMatrix) * objectNormal);',
      )
    const groundUniforms = Object.keys(GROUND)
      .map((n) => `uniform sampler2D ${n}Col; uniform sampler2D ${n}Nrm; uniform vec3 ${n}Mean; uniform float ${n}Scale;`)
      .join('\n')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `diffuseColor.rgb *= vColor.rgb * vColor.rgb * (USE_AERIAL == 1 ? 2.0 : 1.0);
        // Worn trails and mud replace the ground colour (they don't take the grass tint).
        if (dirt + mudA > 0.0) {
          vec3 soilTex = groundCol(forestCol, vWPos.xz * forestScale * 1.3, forestMean);
          vec3 soilLum = vec3(lum(soilTex));
          diffuseColor.rgb = mix(diffuseColor.rgb, dirtColor * mix(soilLum, soilTex, 0.4), dirt * 0.9);
          diffuseColor.rgb = mix(diffuseColor.rgb, mudColor * (0.75 + 0.25 * soilLum), mudA);
        }
        // Roads replace the ground colour too: gravel, then worn lanes and wheel ruts.
        if (gravelR + laneR + rutR > 0.0) {
          vec3 soilTex = groundCol(forestCol, vWPos.xz * forestScale * 1.3, forestMean);
          vec3 soil = laneDirt * mix(vec3(lum(soilTex)), soilTex, 0.4);
          diffuseColor.rgb = mix(diffuseColor.rgb, soil * 0.92, rutR * 0.95);
          diffuseColor.rgb = mix(diffuseColor.rgb, soil, laneR * 0.92);
          vec3 grv = groundCol(gravelCol, vWPos.xz * gravelScale * 1.6, gravelMean);
          // Two lighter wheel paths, a little grass creeping in at the edges.
          diffuseColor.rgb = mix(diffuseColor.rgb, roadGravel * grv * (0.95 + 0.1 * tn(vWPos.xz * 0.6)), gravelR);
        }
        // Weather. Wet: soil darkens most (mud, ruts, lanes), grass a little, and puddles
        // collect in ruts, mud and a few flat dips. Snow: settles on flat ground, thin on tracks.
        float puddle = 0.0, snowA = 0.0, soilWet = 0.0;
        if (uWet > 0.001) {
          soilWet = max(max(mudA, rutR), max(laneR * 0.8, max(dirt * 0.7, gravelR * 0.5)));
          float pn = tn(vWPos.xz * 0.31) * 0.6 + tn(vWPos.xz * 1.37) * 0.4;
          // Puddles mostly where the soil is bare; only a rare one sits in the grass.
          float level = 0.9 - 0.16 * uWet - soilWet * 0.34 - mudA * 0.1;
          puddle = smoothstep(level, level + 0.03, pn) * smoothstep(0.94, 0.985, vWNormal.y) * (1.0 - rock) * (0.35 + 0.65 * max(soilWet, mudA)) * smoothstep(0.2, 0.6, uWet);
          puddle *= 1.0 - smoothstep(60.0, 200.0, camDist);
          diffuseColor.rgb *= mix(1.0, mix(0.78, 0.52, soilWet), uWet * (1.0 - 0.4 * rock));
          diffuseColor.rgb *= 1.0 - 0.45 * puddle;
        }
        if (uSnowCover > 0.001) {
          float sn = tn(vWPos.xz * 0.23) * 0.55 + tn(vWPos.xz * 1.9) * 0.3 + tn(vWPos.xz * 7.3) * 0.15;
          float flatG = smoothstep(0.55, 0.86, vWNormal.y) * (1.0 - rock * 0.7);
          float tracks = max(max(rutR, laneR * 0.7), max(gravelR * 0.6, max(mudA, dirt * 0.5)));
          snowA = smoothstep(0.0, 0.2, uSnowCover * 1.35 * flatG - (1.0 - sn) * 0.55 - tracks * 0.35 * uSnowCover) ;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.94) * (0.94 + 0.06 * sn), snowA);
          puddle *= 1.0 - snowA;
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Puddles mirror the sky, mostly at a glancing angle.
        if (puddle > 0.01) {
          float fres = 0.08 + 0.92 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
          totalEmissiveRadiance += uPuddleSky * puddle * fres * 0.6;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.42, mudA * 0.85);\nroughnessFactor = mix(roughnessFactor, mix(0.75, 0.45, soilWet), uWet * 0.7);\nroughnessFactor = mix(roughnessFactor, 0.05, puddle);\nroughnessFactor = mix(roughnessFactor, 0.7, snowA);',
      )
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSurf;
        varying vec3 vWPos;
        varying vec3 vWNormal;
        uniform sampler2D aerialMap;
        uniform vec2 tileSize;
        uniform float uWet;
        uniform float uSnowCover;
        uniform vec3 uPuddleSky;
        uniform float uRainTime;
        uniform float uRain;
        uniform sampler2D marksMap;
        uniform vec2 marksOrigin;
        uniform vec2 marksSize;
        uniform vec3 dirtColor;
        uniform vec3 mudColor;
        uniform sampler2D roadMap;
        uniform vec2 roadOrigin;
        uniform vec2 roadSize;
        uniform vec3 roadGravel;
        uniform vec3 laneDirt;
        ${groundUniforms}
        float th(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tn(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(th(i), th(i + vec2(1, 0)), u.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), u.x), u.y);
        }
        float tfbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * tn(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
        // Two scales of the same photo, so the tiling doesn't repeat visibly.
        float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        // Photo detail relative to its own average: brightness fully, hue only partly
        // (per-channel ratios blow up where a channel's average is tiny).
        vec3 detail(vec3 c, vec3 mean, float hue) {
          vec3 r = mix(vec3(lum(c) / lum(mean)), c / max(mean, vec3(lum(mean) * 0.5)), hue);
          return clamp(r, 0.0, 2.2);
        }
        vec3 groundCol(sampler2D t, vec2 p, vec3 mean) {
          vec3 a = texture2D(t, p).rgb;
          vec3 b = texture2D(t, p * 0.27 + vec2(0.37, 0.71)).rgb;
          return detail(a * 0.65 + b * 0.35, mean, 0.5);
        }
        // World-space normal offset from a tangent-space map laid flat (u = x, v = z).
        vec3 flatNrm(sampler2D t, vec2 p) {
          vec3 n = texture2D(t, p).xyz * 2.0 - 1.0;
          return vec3(n.x, 0.0, n.y);
        }
        // Weights of the three projections for cliff faces.
        vec3 triW(vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z); }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float camDist = length(vWPos - cameraPosition);
        float rock = max(vSurf.g, (1.0 - smoothstep(0.74, 0.84, vWNormal.y)));
        float forest = vSurf.r;
        float gravel = vSurf.b;
        vec3 tw = triW(vWNormal);
        // Trails and mud, with ragged edges from a little noise.
        float dirt = 0.0, mudA = 0.0;
        {
          vec2 muv = (vWPos.xz - marksOrigin) / marksSize;
          if (muv.x > 0.0 && muv.y > 0.0 && muv.x < 1.0 && muv.y < 1.0) {
            vec2 mk = texture2D(marksMap, muv).rg;
            if (mk.r + mk.g > 0.0) {
              float en = tn(vWPos.xz * 1.7) - 0.5 + (tn(vWPos.xz * 5.3) - 0.5) * 0.5;
              dirt = smoothstep(0.2, 0.7, mk.r + en * 0.45) * (1.0 - rock);
              mudA = smoothstep(0.15, 0.65, mk.g + en * 0.6) * (1.0 - rock);
            }
          }
        }
        // Roads (world/roads.ts): distances to the nearest road edge or track centre, with ragged edges.
        float gravelR = 0.0, laneR = 0.0, rutR = 0.0;
        {
          vec2 ruv = (vWPos.xz - roadOrigin) / roadSize;
          if (ruv.x > 0.0 && ruv.y > 0.0 && ruv.x < 1.0 && ruv.y < 1.0) {
            vec3 rd = texture2D(roadMap, ruv).rgb;
            if (rd.r + rd.g + rd.b < 2.99) {
              vec2 p = vWPos.xz;
              float en = (tn(p * 0.8) - 0.5) * 0.8 + (tn(p * 3.1) - 0.5) * 0.35 + (th(floor(p * 6.0)) - 0.5) * 0.12;
              float span = ${(EDGE_IN + EDGE_OUT).toFixed(1)};
              float sdG = rd.r * span - ${EDGE_IN.toFixed(1)};
              float sdL = rd.g * span - ${EDGE_IN.toFixed(1)};
              float dT = rd.b * ${TRACK_MAX.toFixed(1)};
              gravelR = 1.0 - smoothstep(-0.45, 0.35, sdG + en);
              // Stray gravel just past the edge.
              vec2 pc = p * 9.0;
              float peb = step(0.8, th(floor(pc))) * (1.0 - smoothstep(0.2, 0.42, length(fract(pc) - 0.5 + (vec2(th(floor(pc) + 3.1), th(floor(pc) + 7.7)) - 0.5) * 0.3)));
              gravelR = max(gravelR, peb * (1.0 - smoothstep(0.0, 1.0, sdG + en)) * 0.85);
              laneR = 1.0 - smoothstep(-0.5, 0.45, sdL + en);
              // A grassy crown down the middle of a lane, worn wheel paths either side.
              laneR *= 1.0 - 0.55 * (1.0 - smoothstep(0.2, 0.55, abs(sdL + 1.75) / 1.75 + en * 0.2)) * step(sdL, -1.0);
              rutR = (1.0 - smoothstep(0.16, 0.4, abs(dT - 0.8) + en * 0.22)) * (1.0 - smoothstep(4.0, 5.5, dT));
              gravelR *= 1.0 - rock; laneR *= 1.0 - rock; rutR *= 1.0 - rock;
            }
          }
        }
        {
          vec2 p = vWPos.xz;
          vec3 g = groundCol(grassCol, p * grassScale, grassMean);
          if (forest > 0.01) g = mix(g, groundCol(forestCol, p * forestScale, forestMean), forest);
          if (gravel > 0.01) g = mix(g, groundCol(gravelCol, p * gravelScale, gravelMean), gravel);
          if (rock > 0.01) {
            vec3 rc = texture2D(rockCol, vWPos.zy * rockScale).rgb * tw.x
              + texture2D(rockCol, vWPos.xz * rockScale).rgb * tw.y
              + texture2D(rockCol, vWPos.xy * rockScale).rgb * tw.z;
            // The scan is mossy; keep only a little of its green on grey Ozark limestone.
            vec3 r = detail(rc, rockMean, 0.15);
            g = mix(g, r, rock);
          }
          diffuseColor.rgb *= clamp(g, 0.0, 3.0);
        }
        // Broad per-pixel colour variation so big pastures aren't flat.
        diffuseColor.rgb *= 0.88 + 0.24 * tfbm(vWPos.xz * 0.05);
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
          float fade = 1.0 - smoothstep(30.0, 260.0, camDist);
          if (fade > 0.0) {
            vec2 p = vWPos.xz;
            vec3 d = flatNrm(grassNrm, p * grassScale);
            if (forest > 0.01) d = mix(d, flatNrm(forestNrm, p * forestScale), forest);
            if (gravel > 0.01) d = mix(d, flatNrm(gravelNrm, p * gravelScale), gravel);
            if (dirt > 0.01) d = mix(d, flatNrm(forestNrm, p * forestScale * 1.3) * 0.7, dirt);
            float worn = max(laneR, rutR);
            if (worn > 0.01) d = mix(d, flatNrm(forestNrm, p * forestScale * 1.3) * 0.7, worn);
            if (gravelR > 0.01) d = mix(d, flatNrm(gravelNrm, p * gravelScale * 1.6) * 1.2, gravelR);
            d *= 1.0 - mudA * 0.75;
            d *= 1.0 - max(puddle, snowA * 0.75);
            if (rock > 0.01) {
              vec3 nx = texture2D(rockNrm, vWPos.zy * rockScale).xyz * 2.0 - 1.0;
              vec3 nz = texture2D(rockNrm, vWPos.xy * rockScale).xyz * 2.0 - 1.0;
              vec3 ny = texture2D(rockNrm, vWPos.xz * rockScale).xyz * 2.0 - 1.0;
              vec3 r = vec3(0.0, nx.y, nx.x) * tw.x + vec3(ny.x, 0.0, ny.y) * tw.y + vec3(nz.x, nz.y, 0.0) * tw.z;
              // Chunky ledges along the strata.
              r.y += cos(vWPos.y * 3.1) * 0.5;
              d = mix(d, r * 1.6, rock);
            }
            normal = normalize(normal + (viewMatrix * vec4(d, 0.0)).xyz * 0.9 * fade);
          }
          // Rain rings on puddles: a few expanding ripples per square metre.
          if (puddle > 0.05 && uRain > 0.02) {
            vec2 cellP = vWPos.xz * 2.2;
            vec2 rip = vec2(0.0);
            for (int k = 0; k < 2; k++) {
              vec2 cp = cellP + float(k) * vec2(0.37, 0.61);
              vec2 ci = floor(cp);
              vec2 off = vec2(th(ci + 1.7), th(ci + 5.3)) * 0.6 + 0.2;
              float ph = fract(uRainTime * 0.9 + th(ci + 9.1));
              vec2 dv = fract(cp) - off;
              float r = length(dv);
              float ring = sin((r - ph * 0.5) * 40.0) * (1.0 - ph) * (1.0 - smoothstep(0.0, 0.06, abs(r - ph * 0.5))) * step(th(ci + 3.3), uRain);
              rip += dv / max(r, 0.001) * ring;
            }
            normal = normalize(normal + (viewMatrix * vec4(rip.x, 0.0, rip.y, 0.0)).xyz * 0.35 * puddle * fade);
          }
        }`
      )
  }
  mat.needsUpdate = true
}

/** Drape the aerial photo over the ground (photographic look). Its tree cover is used either way. */
const DRAPE_AERIAL = false

export function Terrain({ hm }: { hm: Heightmap }) {
  const aerial = useMemo(() => {
    // Off in the stylized look (see terrainColors.ts); flip to drape the photo again.
    if (!hm.aerialUrl || !DRAPE_AERIAL) return null
    const tex = new THREE.TextureLoader().load(hm.aerialUrl)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    return tex
  }, [hm])

  const ground = useMemo(() => loadGroundTextures(), [])

  const marks = useMemo(() => makeMarksTexture(hm), [hm])
  useEffect(() => () => marks.tex.dispose(), [marks])
  const roads = useMemo(() => makeRoadTexture(hm), [hm])
  useEffect(() => () => roads.tex.dispose(), [roads])
  useEffect(() => {
    const m = groundMarks(hm)
    return registerGameState('groundMarks', () => ({ trails: m.trails.length, mud: m.mud.length, aerialFields: !!hm.ground }))
  }, [hm])

  const shared = useMemo<Shared>(() => {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 })
    patchMaterial(material, hm, aerial, ground, marks, roads)
    return { hm, ...computeTerrainColors(hm), material }
  }, [hm, aerial, ground, marks, roads])

  // Seasons: dormant fescue in winter, a touch of straw in the fall (a plain material tint).
  const season = useTime((s) => s.season)
  useEffect(() => {
    const [r, g, b] = GROUND_TINT[season]
    shared.material.color.setRGB(r, g, b)
  }, [season, shared])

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
