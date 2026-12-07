import { useEffect, useMemo } from 'react'
import { PLANT_CLEAR_GLSL, plantClear, updatePlantClear } from './plantClear'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { bareTracks } from '../games/race/courses'
import type { Heightmap } from '../terrain/heightmap'
import { computeTerrainColors } from '../terrain/terrainColors'
import { layout } from '../world/layout'
import { fieldBounds, fieldDistance, fieldLocalToWorld, mulberry32, smoothstep } from '../world/geometry'
import { getWater } from '../world/water'
import { roadField, EDGE_IN, EDGE_OUT, TRACK_MAX, ROAD_RES } from '../world/roads'
import { GROUND_TINT, useTime } from '../world/time'
import { WEATHER_UNIFORMS } from '../world/sky'
import { WIND_GLSL, WIND_UNIFORMS } from '../world/wind'
import { registerGameState } from '../debug/testHooks'

/**
 * 3D grass and standing hay, all placed on the GPU.
 *
 * Near layer: a fixed grid of grass tufts that follows the camera (snapped to
 * the grid, so tufts never swim). The vertex shader looks up the ground height,
 * the terrain colour and how grassy the spot is from two textures, hashes the
 * world cell for jitter, size and turn, and sways the tips in the wind. Spots
 * with no grass (woods, rock, roads, water, yards) collapse to nothing.
 *
 * Mid layer: the same, coarser and sparser, from where the near ring fades out to about 90 m,
 * so open pasture reads as grass well past the near ring.
 *
 * Hay layer: taller seed-headed tufts placed once over the hay fields, drawn
 * out to HAY_FAR so the fields read as standing hay from across the valley.
 *
 * Blade colours come from the same per-sample terrain colours the ground uses,
 * so the grass melts into the ground at the edge of the near ring.
 */

const NEAR_CELL = 0.42
const NEAR_N = 168 // tufts per side: radius ≈ NEAR_N * NEAR_CELL / 2 ≈ 35 m
const NEAR_R = (NEAR_N * NEAR_CELL) / 2
/** Mid ring: coarser, sparser tufts from where the near ring fades out to about 90 m. */
const MID_CELL = 1.1
const MID_N = 170
const MID_R = (MID_N * MID_CELL) / 2
const HAY_SPACING = 0.85
const HAY_FAR = 260
const HAY_CHUNK = 40
/** Above this height the grass is too small to see: skip drawing it. */
const MAX_VIEW_HEIGHT = 90

/** A tuft of `blades` tapered blades, each `segs` segments tall, in a unit box (y 0..1). */
function tuftGeometry(blades: number, segs: number, spread: number, seed: number, head = false, wide = 1) {
  const rand = mulberry32(seed)
  const pos: number[] = [], shade: number[] = [], idx: number[] = []
  for (let b = 0; b < blades; b++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * spread
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r
    const face = rand() * Math.PI
    const fx = Math.cos(face), fz = Math.sin(face)
    // Lean outwards from the tuft centre, more at the tip.
    const lean = 0.15 + rand() * 0.35
    const lx = Math.cos(a) * lean, lz = Math.sin(a) * lean
    const h = 0.7 + rand() * 0.3
    const w = (0.035 + rand() * 0.02) * wide
    const base = pos.length / 3
    for (let s = 0; s <= segs; s++) {
      const t = s / segs
      const y = t * h
      const bend = t * t
      const cx = bx + lx * bend * h, cz = bz + lz * bend * h
      const half = s === segs ? 0 : w * (1 - t * 0.85)
      if (s === segs) {
        pos.push(cx, y, cz)
        shade.push(t)
      } else {
        pos.push(cx - fx * half, y, cz - fz * half, cx + fx * half, y, cz + fz * half)
        shade.push(t, t)
      }
    }
    for (let s = 0; s < segs - 1; s++) {
      const i = base + s * 2
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2)
    }
    const last = base + (segs - 1) * 2
    idx.push(last, last + 1, last + 2)
    if (head) {
      // A seed head: a short, slightly wider card at the tip (shade 1.1+ marks it for the shader).
      const hb = pos.length / 3
      const tipY = h, tx = bx + lx * h, tz = bz + lz * h
      // A slim spike of seed: narrow diamond along the stem, a little past the tip.
      const hw = w * 0.75
      pos.push(tx, tipY - 0.16, tz, tx - fx * hw, tipY - 0.05, tz - fz * hw, tx + fx * hw, tipY - 0.05, tz + fz * hw, tx + lx * 0.05, tipY + 0.07, tz + lz * 0.05)
      shade.push(1.2, 1.2, 1.2, 1.2)
      idx.push(hb, hb + 1, hb + 2, hb + 1, hb + 3, hb + 2)
    }
  }
  return { pos, shade, idx }
}

/** Ground textures shared by both layers: height (+ hay amount) and colour (+ grassiness). */
function grassTextures(hm: Heightmap) {
  const { width: W, depth: D, sizeX, sizeZ } = hm.meta
  const cx = sizeX / (W - 1), cz = sizeZ / (D - 1)
  const { colors, surface } = computeTerrainColors(hm)

  const hd = new Float32Array(W * D * 2)
  const cd = new Uint8Array(W * D * 4)
  for (let i = 0; i < W * D; i++) {
    hd[i * 2] = hm.heights[i]
    cd[i * 4] = colors[i * 3]
    cd[i * 4 + 1] = colors[i * 3 + 1]
    cd[i * 4 + 2] = colors[i * 3 + 2]
    // Grass is what the terrain shader leaves after forest floor, rock and creek gravel.
    // (The forest-floor weight carries up to 0.25 of texture noise even in the open: look past it.)
    const forest = Math.max(0, (surface[i * 3] / 255 - 0.25) / 0.75)
    const g = (1 - forest) * (1 - surface[i * 3 + 1] / 255) * (1 - surface[i * 3 + 2] / 255)
    cd[i * 4 + 3] = Math.round(smoothstep(0.15, 0.7, g) * 255)
  }

  const col = (x: number) => Math.round((x + sizeX / 2) / cx)
  const row = (z: number) => Math.round((z + sizeZ / 2) / cz)
  /** Multiply grassiness by f(x, z, dist) over a box, for stamping out roads, ponds and yards. */
  const stamp = (x0: number, z0: number, x1: number, z1: number, f: (x: number, z: number) => number) => {
    for (let r = Math.max(0, row(z0)); r <= Math.min(D - 1, row(z1)); r++) {
      for (let c = Math.max(0, col(x0)); c <= Math.min(W - 1, col(x1)); c++) {
        const k = f(-sizeX / 2 + c * cx, -sizeZ / 2 + r * cz)
        if (k < 1) cd[(r * W + c) * 4 + 3] *= Math.max(0, k)
      }
    }
  }
  // Roads: the same distance field the terrain shader paints them from (world/roads.ts).
  const rf = roadField(hm)
  const span = EDGE_IN + EDGE_OUT
  for (let r = 0; r < rf.depth; r++) {
    for (let c = 0; c < rf.width; c++) {
      const o = (r * rf.width + c) * 4
      const road = Math.min(rf.data[o], rf.data[o + 1])
      const track = rf.data[o + 2]
      if (road === 255 && track === 255) continue
      // Signed distance past the road edge, and distance from the track's wheel ruts (±0.8 m).
      const edge = (road / 255) * span - EDGE_IN
      const rut = Math.abs((track / 255) * TRACK_MAX - 0.8)
      const k = Math.min(smoothstep(0.2, 1.6, edge), track === 255 ? 1 : 0.3 + 0.7 * smoothstep(0.15, 0.6, rut))
      const x = rf.x0 + c * ROAD_RES, z = rf.z0 + r * ROAD_RES
      const hc = col(x), hr = row(z)
      if (hc < 0 || hr < 0 || hc >= W || hr >= D) continue
      cd[(hr * W + hc) * 4 + 3] *= k
    }
  }
  // No grass under creek water: wherever the ground is below the surface (the surface ribbon is
  // drawn wide and the banks clip it, so test depth rather than the ribbon's width).
  for (const c of getWater().creeks) {
    for (let i = 0; i < c.points.length - 1; i++) {
      const a = c.points[i], b = c.points[i + 1]
      const pad = Math.max(c.halfWidths[i], c.halfWidths[i + 1]) + 1
      stamp(Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad, (x, z) => {
        const vx = b[0] - a[0], vz = b[1] - a[1]
        const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / (vx * vx + vz * vz || 1)))
        if (Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t) > pad) return 1
        const level = c.levels[i] + (c.levels[i + 1] - c.levels[i]) * t
        return smoothstep(-0.05, 0.35, groundUnder(hm, x, z) - level)
      })
    }
  }
  for (const p of layout.ponds) {
    const r = Math.max(p.radius[0], p.radius[1]) * 1.2
    stamp(p.center[0] - r, p.center[1] - r, p.center[0] + r, p.center[1] + r, (x, z) =>
      smoothstep(0.95, 1.15, Math.hypot((x - p.center[0]) / p.radius[0], (z - p.center[1]) / p.radius[1])),
    )
  }
  for (const b of layout.buildings) {
    const r = 12 * (b.scale ?? 1) + 4
    stamp(b.position[0] - r, b.position[1] - r, b.position[0] + r, b.position[1] + r, (x, z) =>
      smoothstep(r * 0.6, r, Math.hypot(x - b.position[0], z - b.position[1])),
    )
  }
  // Hay amount: 1 inside the hay fields, fading over the last few metres.
  for (const f of layout.fields) {
    if (f.crop !== 'hay') continue
    const fb = fieldBounds(f)
    for (let rr = Math.max(0, row(fb.minZ - 8)); rr <= Math.min(D - 1, row(fb.maxZ + 8)); rr++) {
      for (let c = Math.max(0, col(fb.minX - 8)); c <= Math.min(W - 1, col(fb.maxX + 8)); c++) {
        const x = -sizeX / 2 + c * cx, z = -sizeZ / 2 + rr * cz
        const k = smoothstep(2, -6, fieldDistance([x, z], f))
        if (k <= 0) continue
        const i = rr * W + c
        hd[i * 2 + 1] = Math.max(hd[i * 2 + 1], k)
        // Mown hay ground reads as bare in the aerial photo; it's grass. Only rock and water stay bare.
        const open = (1 - surface[i * 3 + 1] / 255) * (1 - surface[i * 3 + 2] / 255)
        cd[i * 4 + 3] = Math.max(cd[i * 4 + 3], Math.round(255 * k * open))
      }
    }
  }

  // Bare patches (a mini game's bed): no grass and no standing hay, fading over the last metre or two.
  for (const b of layout.bare) {
    const [bx, bz] = b.center, [hx, hz] = b.half
    for (let rr = Math.max(0, row(bz - hz - 3)); rr <= Math.min(D - 1, row(bz + hz + 3)); rr++) {
      for (let c = Math.max(0, col(bx - hx - 3)); c <= Math.min(W - 1, col(bx + hx + 3)); c++) {
        const x = -sizeX / 2 + c * cx, z = -sizeZ / 2 + rr * cz
        const out = Math.max(Math.abs(x - bx) - hx, Math.abs(z - bz) - hz)
        const k = smoothstep(-0.5, 2.5, out)
        if (k >= 1) continue
        const i = rr * W + c
        hd[i * 2 + 1] *= k
        cd[i * 4 + 3] = Math.round(cd[i * 4 + 3] * k)
      }
    }
  }

  // Bare tracks (the Dirt Rally loop): no grass along a line, fading out past its edge.
  for (const t of bareTracks()) {
    const pts = t.points, near = new Float32Array(W * D).fill(Infinity)
    const touched: number[] = []
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i]
      const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1, pad = t.half + 3
      for (let rr = Math.max(0, row(Math.min(az, bz) - pad)); rr <= Math.min(D - 1, row(Math.max(az, bz) + pad)); rr++) {
        for (let c = Math.max(0, col(Math.min(ax, bx) - pad)); c <= Math.min(W - 1, col(Math.max(ax, bx) + pad)); c++) {
          const x = -sizeX / 2 + c * cx, z = -sizeZ / 2 + rr * cz
          const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2))
          const d = Math.hypot(ax + ex * u - x, az + ez * u - z)
          const i2 = rr * W + c
          if (near[i2] === Infinity) touched.push(i2)
          if (d < near[i2]) near[i2] = d
        }
      }
    }
    for (const i2 of touched) {
      const k = smoothstep(-0.5, 2, near[i2] - t.half)
      if (k >= 1) continue
      hd[i2 * 2 + 1] *= k
      cd[i2 * 4 + 3] = Math.round(cd[i2 * 4 + 3] * k)
    }
  }

  const height = new THREE.DataTexture(hd, W, D, THREE.RGFormat, THREE.FloatType)
  height.needsUpdate = true
  const color = new THREE.DataTexture(cd, W, D, THREE.RGBAFormat, THREE.UnsignedByteType)
  color.needsUpdate = true
  return { height, color, grassAt: (x: number, z: number) => cd[(row(z) * W + col(x)) * 4 + 3] / 255 }
}

const SHARED_GLSL = /* glsl */ `
uniform sampler2D uHeight;
uniform sampler2D uGround;
uniform vec4 uTerrain; // sizeX, sizeZ, width, depth
uniform float uTime;
uniform vec3 uSeason;
uniform float uSnowCover;
uniform float uWet;
uniform vec2 uOrigin;
uniform vec2 uForward;
attribute float aShade;
varying vec3 vGrassColor;
varying vec3 vUpView;

float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 gCoord(vec2 xz) {
  vec2 f = (xz + uTerrain.xy * 0.5) / uTerrain.xy * (uTerrain.zw - 1.0);
  return clamp(f, vec2(0.0), uTerrain.zw - 1.001);
}
// Manual bilinear filtering: float textures aren't always filterable.
vec4 gSample(sampler2D t, vec2 xz) {
  vec2 f = gCoord(xz);
  ivec2 i = ivec2(floor(f));
  vec2 k = fract(f);
  vec4 a = texelFetch(t, i, 0), b = texelFetch(t, i + ivec2(1, 0), 0);
  vec4 c = texelFetch(t, i + ivec2(0, 1), 0), d = texelFetch(t, i + ivec2(1, 1), 0);
  return mix(mix(a, b, k.x), mix(c, d, k.x), k.y);
}
`

/**
 * Builds the vertex body. `placement` must set: vec2 wxz (tuft centre),
 * float size (metres tall, 0 = hidden), float turn (radians), float hay (0-1).
 */
function grassMaterial(placement: string, uniforms: Record<string, THREE.IUniform>) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide })
  // Both layers share this onBeforeCompile source, so key the program on the placement code too.
  mat.customProgramCacheKey = () => `grass:${placement}`
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, WIND_UNIFORMS, plantClear, { uSnowCover: WEATHER_UNIFORMS.uSnowCover, uWet: WEATHER_UNIFORMS.uWet })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SHARED_GLSL}\n${WIND_GLSL}\n${PLANT_CLEAR_GLSL}\nattribute vec2 aCell;`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        vec2 wxz; float size; float turn; float hay;
        ${placement}
        // Snow (world/sky.ts) buries the grass: shorter blades, white tips.
        size *= 1.0 - 0.7 * uSnowCover;
        vec4 gnd = gSample(uGround, wxz);
        float cs = cos(turn), sn = sin(turn);
        vec3 p = position;
        p.xz = mat2(cs, -sn, sn, cs) * p.xz;
        // Wind (world/wind.ts): gust fronts roll across the field downwind; tips move most.
        float gust = windGust(wxz);
        float flutter = sin(uTime * 3.1 + wxz.x * 1.7 + wxz.y * 1.3);
        float bend = aShade * aShade * (0.12 + 0.22 * uWindStrength + 0.42 * gust + 0.06 * flutter);
        // Pushed aside and flattened round you and on the camera's line (scene/plantClear.ts).
        vec2 away;
        float clearKeep = plantClear(wxz, away);
        vec3 transformed = vec3(wxz.x + p.x * size + bend * 0.62 * size * uWindDir.x, 0.0, wxz.y + p.z * size + bend * 0.62 * size * uWindDir.y);
        transformed.y = gSample(uHeight, wxz).x - 0.04 + p.y * size * (1.0 - 0.25 * bend) * clearKeep;
        transformed.xz += away * aShade * size * 0.6;
        // Terrain colour (bytes hold sqrt of linear), tips lighter and a bit drier; hay goes straw-gold.
        vec3 g = gnd.rgb * gnd.rgb * uSeason;
        vec3 straw = vec3(0.42, 0.33, 0.12);
        g = mix(g, mix(g, straw, 0.55), hay);
        float shade = min(aShade, 1.0);
        // Per-tuft variety: some greener, some drier.
        float vary = gHash(floor(wxz * 3.0)) - 0.5;
        g *= vec3(1.0 + vary * 0.25, 1.0 + vary * 0.1, 1.0 - vary * 0.2);
        vec3 root = g * 0.45;
        vec3 tip = g * mix(vec3(1.15, 1.45, 0.85), vec3(1.35, 1.2, 0.75), hay);
        vGrassColor = mix(root, tip, shade);
        // A gust lays the blades over and they catch the light: the pale wave you see crossing a field.
        vGrassColor *= 1.0 + 0.22 * gust * shade;
        vGrassColor *= 1.0 - 0.18 * uWet;
        vGrassColor = mix(vGrassColor, vec3(0.8, 0.83, 0.88), uSnowCover * (0.3 + 0.5 * shade));
        if (aShade > 1.05) vGrassColor = g * vec3(1.05, 0.85, 0.55) * 0.9;
        `,
      )
      // Lit like flat ground so the blades match the terrain under them.
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);\nvUpView = normalize(normalMatrix * objectNormal);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGrassColor;\nvarying vec3 vUpView;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vGrassColor, opacity );')
      // Both faces of a blade use the up normal (DoubleSide would flip it on the back face and go dark).
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vUpView );')
  }
  return mat
}

const NEAR_PLACEMENT = /* glsl */ `
  vec2 cell = uOrigin + aCell;
  vec2 jit = vec2(gHash(cell), gHash(cell + 17.3));
  wxz = (cell + jit) * ${NEAR_CELL.toFixed(3)};
  vec4 here = gSample(uGround, wxz);
  hay = gSample(uHeight, wxz).y;
  float d = distance(wxz, cameraPosition.xz);
  float keep = step(gHash(cell + 3.1), here.a * 1.4);
  // Fade out toward the ring's edge; in the hay the far layer takes over.
  float fade = 1.0 - smoothstep(${(NEAR_R * 0.55).toFixed(1)}, ${(NEAR_R * 0.97).toFixed(1)}, d);
  // Nothing behind the camera.
  vec2 toward = wxz - cameraPosition.xz;
  if (d > 6.0 && dot(toward, uForward) < -0.35 * d) keep = 0.0;
  float tall = mix(0.38 + 0.26 * gHash(cell + 5.7), 0.0, hay);
  size = tall * keep * fade * (0.35 + 0.65 * here.a);
  turn = gHash(cell + 9.2) * 6.2832;
`

const MID_PLACEMENT = /* glsl */ `
  vec2 cell = uOrigin + aCell;
  vec2 jit = vec2(gHash(cell + 41.0), gHash(cell + 58.3));
  wxz = (cell + jit) * ${MID_CELL.toFixed(3)};
  vec4 here = gSample(uGround, wxz);
  hay = gSample(uHeight, wxz).y;
  float d = distance(wxz, cameraPosition.xz);
  float keep = step(gHash(cell + 3.1), here.a * 1.2);
  // Grows in where the near ring fades out, and fades away toward its own edge.
  float fade = smoothstep(${(NEAR_R * 0.5).toFixed(1)}, ${(NEAR_R * 0.95).toFixed(1)}, d) * (1.0 - smoothstep(${(MID_R * 0.6).toFixed(1)}, ${(MID_R * 0.97).toFixed(1)}, d));
  vec2 toward = wxz - cameraPosition.xz;
  if (dot(toward, uForward) < -0.35 * d) keep = 0.0;
  float tall = mix(0.5 + 0.3 * gHash(cell + 5.7), 0.0, hay);
  size = tall * keep * fade * (0.35 + 0.65 * here.a);
  turn = gHash(cell + 9.2) * 6.2832;
`

const HAY_PLACEMENT = /* glsl */ `
  wxz = aCell;
  hay = gSample(uHeight, wxz).y;
  float d = distance(wxz, cameraPosition.xz);
  float r = gHash(wxz);
  // Thin out with distance so far fields cost little, and grow in from nothing at the edge.
  float far = smoothstep(${(HAY_FAR * 0.45).toFixed(1)}, ${HAY_FAR.toFixed(1)}, d);
  float keep = step(0.08, hay);
  size = (0.62 + 0.3 * gHash(wxz + 2.0)) * keep * hay * (1.0 - smoothstep(${(HAY_FAR * 0.8).toFixed(1)}, ${HAY_FAR.toFixed(1)}, d));
  // Far tufts get fatter so the field still reads as a mass.
  size *= 1.0 + far * 0.9;
  turn = r * 6.2832;
`

export function Grass({ hm }: { hm: Heightmap }) {
  const tex = useMemo(() => grassTextures(hm), [hm])
  useEffect(() => () => { tex.height.dispose(); tex.color.dispose() }, [tex])

  const uniforms = useMemo(
    () => ({
      uHeight: { value: tex.height },
      uGround: { value: tex.color },
      uTerrain: { value: new THREE.Vector4(hm.meta.sizeX, hm.meta.sizeZ, hm.meta.width, hm.meta.depth) },
      uTime: { value: 0 },
      uSeason: { value: new THREE.Vector3(1, 1, 1) },
      uOrigin: { value: new THREE.Vector2() },
      uForward: { value: new THREE.Vector2(0, -1) },
    }),
    [tex, hm],
  )

  const season = useTime((s) => s.season)
  useEffect(() => {
    // Same tint the terrain gets, so blades stay matched to the ground.
    const [r, g, b] = GROUND_TINT[season]
    uniforms.uSeason.value.set(r, g, b)
  }, [season, uniforms])

  const near = useMemo(() => {
    const t = tuftGeometry(11, 3, 0.24, 11)
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3))
    geo.setAttribute('aShade', new THREE.Float32BufferAttribute(t.shade, 1))
    geo.setIndex(t.idx)
    const cells = new Float32Array(NEAR_N * NEAR_N * 2)
    let n = 0
    for (let j = 0; j < NEAR_N; j++) for (let i = 0; i < NEAR_N; i++) {
      const ox = i - NEAR_N / 2, oz = j - NEAR_N / 2
      if (ox * ox + oz * oz > (NEAR_N / 2) ** 2) continue
      cells[n * 2] = ox
      cells[n * 2 + 1] = oz
      n++
    }
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells.slice(0, n * 2), 2))
    geo.instanceCount = n
    const mesh = new THREE.Mesh(geo, grassMaterial(NEAR_PLACEMENT, uniforms))
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    return mesh
  }, [uniforms])

  // Mid ring: same shader with its own grid origin; cells inside the near ring are left out.
  const midOrigin = useMemo(() => ({ value: new THREE.Vector2() }), [])
  const mid = useMemo(() => {
    // Far blades are drawn wide: a 4 cm blade is under a pixel at 60 m and would only shimmer.
    const t = tuftGeometry(9, 2, 0.34, 31, false, 3.5)
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3))
    geo.setAttribute('aShade', new THREE.Float32BufferAttribute(t.shade, 1))
    geo.setIndex(t.idx)
    const cells = new Float32Array(MID_N * MID_N * 2)
    const inner = (NEAR_R * 0.5) / MID_CELL - 1
    let n = 0
    for (let j = 0; j < MID_N; j++) for (let i = 0; i < MID_N; i++) {
      const ox = i - MID_N / 2, oz = j - MID_N / 2
      const r2 = ox * ox + oz * oz
      if (r2 > (MID_N / 2) ** 2 || r2 < inner * inner) continue
      cells[n * 2] = ox
      cells[n * 2 + 1] = oz
      n++
    }
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells.slice(0, n * 2), 2))
    geo.instanceCount = n
    const mesh = new THREE.Mesh(geo, grassMaterial(MID_PLACEMENT, { ...uniforms, uOrigin: midOrigin }))
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    return mesh
  }, [uniforms, midOrigin])

  // Hay: tufts bucketed into HAY_CHUNK squares, each its own mesh so it is frustum-culled, and
  // shuffled so drawing only the first part of a chunk thins it evenly with distance.
  const hay = useMemo(() => {
    const t = tuftGeometry(12, 3, 0.38, 23, true)
    const base = new THREE.InstancedBufferGeometry()
    base.setAttribute('position', new THREE.Float32BufferAttribute(t.pos, 3))
    base.setAttribute('aShade', new THREE.Float32BufferAttribute(t.shade, 1))
    base.setIndex(t.idx)
    const material = grassMaterial(HAY_PLACEMENT, uniforms)
    const rand = mulberry32(99)
    const buckets = new Map<string, number[]>()
    for (const f of layout.fields) {
      if (f.crop !== 'hay') continue
      // A traced field is walked on a world grid over its outline; a rectangle in its own frame.
      const fb = fieldBounds(f)
      const [a0, a1, b0, b1] = f.outline ? [fb.minX, fb.maxX, fb.minZ, fb.maxZ] : [-f.size[0] / 2, f.size[0] / 2, -f.size[1] / 2, f.size[1] / 2]
      for (let a = a0; a < a1; a += HAY_SPACING) {
        for (let b = b0; b < b1; b += HAY_SPACING) {
          const ja = a + (rand() - 0.5) * HAY_SPACING, jb = b + (rand() - 0.5) * HAY_SPACING
          const [x, z] = f.outline ? [ja, jb] : fieldLocalToWorld([ja, jb], f)
          if (f.outline && fieldDistance([x, z], f) > 0) continue
          if (tex.grassAt(x, z) < 0.2) continue
          const key = `${Math.floor(x / HAY_CHUNK)},${Math.floor(z / HAY_CHUNK)}`
          let list = buckets.get(key)
          if (!list) buckets.set(key, (list = []))
          list.push(x, z)
        }
      }
    }
    const group = new THREE.Group()
    for (const [key, list] of buckets) {
      // Fisher-Yates on pairs.
      for (let i = list.length / 2 - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1))
        ;[list[i * 2], list[j * 2]] = [list[j * 2], list[i * 2]]
        ;[list[i * 2 + 1], list[j * 2 + 1]] = [list[j * 2 + 1], list[i * 2 + 1]]
      }
      const geo = base.clone()
      geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(list), 2))
      geo.instanceCount = list.length / 2
      const [cx, cz] = key.split(',').map(Number)
      const centre = new THREE.Vector3((cx + 0.5) * HAY_CHUNK, groundUnder(hm, (cx + 0.5) * HAY_CHUNK, (cz + 0.5) * HAY_CHUNK), (cz + 0.5) * HAY_CHUNK)
      geo.boundingSphere = new THREE.Sphere(centre, HAY_CHUNK * 0.75 + 12)
      const mesh = new THREE.Mesh(geo, material)
      mesh.receiveShadow = true
      mesh.userData.total = list.length / 2
      mesh.userData.centre = centre
      group.add(mesh)
    }
    base.dispose()
    return group
  }, [uniforms, tex, hm])

  useEffect(() => () => {
    near.geometry.dispose(); (near.material as THREE.Material).dispose()
    mid.geometry.dispose(); (mid.material as THREE.Material).dispose()
    hay.children.forEach((m) => (m as THREE.Mesh).geometry.dispose())
    ;((hay.children[0] as THREE.Mesh | undefined)?.material as THREE.Material | undefined)?.dispose()
  }, [near, mid, hay])

  useEffect(
    () => registerGameState('grass', () => ({ nearTufts: (near.geometry as THREE.InstancedBufferGeometry).instanceCount, hayChunks: hay.children.length, visible: near.visible })),
    [near, hay],
  )

  const fwd = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera, clock }, dt) => {
    updatePlantClear(clock.elapsedTime)
    uniforms.uTime.value += Math.min(dt, 0.1)
    uniforms.uOrigin.value.set(Math.floor(camera.position.x / NEAR_CELL), Math.floor(camera.position.z / NEAR_CELL))
    midOrigin.value.set(Math.floor(camera.position.x / MID_CELL), Math.floor(camera.position.z / MID_CELL))
    camera.getWorldDirection(fwd)
    uniforms.uForward.value.set(fwd.x, fwd.z)
    const ground = groundUnder(hm, camera.position.x, camera.position.z)
    near.visible = camera.position.y - ground < MAX_VIEW_HEIGHT * 0.5
    mid.visible = camera.position.y - ground < MAX_VIEW_HEIGHT
    hay.visible = camera.position.y - ground < MAX_VIEW_HEIGHT * 2.5
    if (hay.visible) {
      for (const m of hay.children as THREE.Mesh[]) {
        const d = m.userData.centre.distanceTo(camera.position)
        // Full density close by, thinning to a quarter at the far edge; nothing past HAY_FAR.
        const k = d > HAY_FAR + HAY_CHUNK ? 0 : 1 - 0.75 * smoothstep(HAY_FAR * 0.3, HAY_FAR, d)
        ;(m.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.floor(m.userData.total * k)
      }
    }
  })

  return (
    <group>
      <primitive object={near} />
      <primitive object={mid} />
      <primitive object={hay} />
    </group>
  )
}

function groundUnder(hm: Heightmap, x: number, z: number) {
  const { width, depth, sizeX, sizeZ } = hm.meta
  const c = Math.min(width - 1, Math.max(0, Math.round(((x + sizeX / 2) / sizeX) * (width - 1))))
  const r = Math.min(depth - 1, Math.max(0, Math.round(((z + sizeZ / 2) / sizeZ) * (depth - 1))))
  return hm.heights[r * width + c]
}
