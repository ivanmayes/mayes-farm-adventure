import * as THREE from 'three'

/** Built by scripts/build-env-models.ts from the Quaternius Stylized Nature MegaKit (CC0). */
import { WIND_GLSL, WIND_UNIFORMS } from '../world/wind'

export const NATURE_URL = `${import.meta.env.BASE_URL}models/env/nature.glb`

export interface ModelPart {
  geometry: THREE.BufferGeometry
  material: THREE.Material
  leaf: boolean
}

export interface ModelLods {
  name: string
  near: ModelPart[]
  mid: ModelPart[]
  /** Model-space bounds of the near level. */
  box: THREE.Box3
}

/** Copy every attribute out to plain Float32 (the GLB is quantized), so it can be transformed and merged. */
function toFloat(geo: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry()
  for (const [name, attr] of Object.entries(geo.attributes)) {
    const a = attr as THREE.BufferAttribute | THREE.InterleavedBufferAttribute
    const arr = new Float32Array(a.count * a.itemSize)
    for (let i = 0; i < a.count; i++) {
      for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k)
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize))
  }
  if (geo.index) out.setIndex(new THREE.BufferAttribute(Uint32Array.from(geo.index.array as ArrayLike<number>), 1))
  return out
}

const materialCache = new Map<THREE.Material, THREE.Material>()

/** Shared wind clock for every swaying plant. Advance `time.value` once per frame. */
export const WIND = { time: WIND_UNIFORMS.uWindTime }

/**
 * Sways a plant material in the wind: vertices bend more the higher they sit
 * on the model, with a phase that drifts across the map so neighbours don't
 * move in lockstep. `amount` is meters of bend per meter of height (model space).
 */
export function addWind(mat: THREE.Material, amount: number) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, WIND_UNIFORMS)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WIND_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 wOrigin = instanceMatrix[3].xyz;
          #else
            vec3 wOrigin = vec3(0.0);
          #endif
          // The shared farm wind (world/wind.ts): a lean downwind that swells as each gust front
          // rolls through, plus a flutter. Model space is near enough world space (plants only turn about y).
          float wPhase = uWindTime * 1.3 + wOrigin.x * 0.045 + wOrigin.z * 0.03;
          float gust = windGust(wOrigin.xz);
          float bend = max(transformed.y, 0.0) * ${amount.toFixed(4)} * (0.55 + 0.9 * gust) * (0.6 + 0.5 * uWindStrength);
          float sway = sin(wPhase + transformed.y * 0.7) * 0.55;
          transformed.x += (uWindDir.x * (0.6 + gust * 0.5) + sway * 0.6) * bend;
          transformed.z += (uWindDir.y * (0.6 + gust * 0.5) + sin(wPhase * 1.37 + transformed.x * 0.9) * 0.3) * bend;
        }`,
      )
    // Keep cut-out leaves solid with distance: mipmapping averages each leaf's
    // alpha with the gaps around it, so far crowns would thin out to bare twigs.
    // Boost alpha by the mip level the texture is sampled at.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `#ifdef USE_MAP
        {
          vec2 texel = vMapUv * vec2(textureSize(map, 0));
          vec2 ddx = dFdx(texel), ddy = dFdy(texel);
          float mip = max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy))));
          diffuseColor.a *= 1.0 + mip * 0.3;
        }
      #endif
      #include <alphatest_fragment>`,
    )
  }
  // Separate shader program per sway strength.
  mat.customProgramCacheKey = () => `wind-${amount}`
}

/** Game-ready copy of a model material: alpha-tested leaves, no transparency sorting. */
function prepMaterial(src: THREE.Material, leaf: boolean) {
  let m = materialCache.get(src)
  if (m) return m
  const s = src as THREE.MeshStandardMaterial
  const c = s.clone()
  c.side = THREE.DoubleSide
  c.metalness = 0
  c.roughness = 0.9
  if (leaf) {
    c.transparent = false
    c.alphaTest = 0.45
    // Softer cut-out edges with MSAA.
    c.alphaToCoverage = true
    // Grass whips about; tree crowns barely move.
    // The kit's grass texture is darker than our pasture; lift it to match.
    if (/grass/i.test(s.name)) c.color.setRGB(1.45, 1.4, 1.1)
    addWind(c, /grass/i.test(s.name) ? 0.12 : /flower/i.test(s.name) ? 0.06 : 0.025)
  }
  // Quaternius' dead-tree bark is near black; lift it to weathered grey-brown.
  if (/DeadTree/i.test(s.name)) c.color.setRGB(2.2, 1.9, 1.7)
  // Oak and hickory bark is greyer than the kit's red-brown.
  if (/Bark_NormalTree/i.test(s.name)) c.color.setRGB(0.78, 0.72, 0.7)
  m = c
  materialCache.set(src, m)
  return m
}

/**
 * Seasonal colour for the small plants (grass tufts, ferns, bushes, clover):
 * multiplies on top of each material's base tint. Tree crowns are tinted per
 * instance in Forest.tsx instead.
 */
const SEASON_TINT: Record<string, Record<string, [number, number, number]>> = {
  spring: { grass: [0.92, 1.08, 0.86], leaves: [1.0, 1.1, 0.82] },
  summer: {},
  fall: { grass: [1.1, 0.98, 0.78], leaves: [1.25, 1.0, 0.65] },
  winter: { grass: [1.15, 0.92, 0.66], leaves: [1.2, 0.85, 0.55] },
}
const baseColors = new Map<THREE.Material, THREE.Color>()
export function applySeasonToPlants(season: string) {
  for (const [src, m] of materialCache) {
    const name = src.name.toLowerCase()
    const key = /grass/.test(name) ? 'grass' : /^leaves$|leaves_twistedtree/.test(name) ? 'leaves' : null
    if (!key) continue
    const mat = m as THREE.MeshStandardMaterial
    if (!baseColors.has(mat)) baseColors.set(mat, mat.color.clone())
    const t = SEASON_TINT[season]?.[key] ?? [1, 1, 1]
    mat.color.copy(baseColors.get(mat)!).multiply(new THREE.Color(...t))
  }
}

function partsOf(obj: THREE.Object3D): ModelPart[] {
  const parts: ModelPart[] = []
  obj.updateMatrixWorld(true)
  // Relative to the parent: the GLB is quantized, and each node's own transform undoes that.
  const inv = obj.parent ? new THREE.Matrix4().copy(obj.parent.matrixWorld).invert() : new THREE.Matrix4()
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const geo = toFloat(mesh.geometry)
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld))
    geo.computeBoundingSphere()
    geo.computeBoundingBox()
    const src = mesh.material as THREE.Material
    const leaf = /leaves|leaf|grass|flower/i.test(src.name)
    parts.push({ geometry: geo, material: prepMaterial(src, leaf), leaf })
  })
  return parts
}

const modelCache = new WeakMap<THREE.Object3D, Map<string, ModelLods>>()

/** Splits nature.glb into named models with near + mid detail levels (cached per loaded scene). */
export function extractModels(scene: THREE.Object3D): Map<string, ModelLods> {
  const cached = modelCache.get(scene)
  if (cached) return cached
  const out = new Map<string, ModelLods>()
  modelCache.set(scene, out)
  for (const child of scene.children) {
    if (child.name.endsWith('_LOD1')) continue
    const lod1 = scene.getObjectByName(`${child.name}_LOD1`)
    const near = partsOf(child)
    const box = new THREE.Box3()
    for (const p of near) box.union(p.geometry.boundingBox!)
    out.set(child.name, { name: child.name, near, mid: lod1 ? partsOf(lod1) : near, box })
  }
  return out
}
