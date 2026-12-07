import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF, useTexture } from '@react-three/drei'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { treeSpots, type TreeSpot } from './Trees'
import { NATURE_URL, applySeasonToPlants, extractModels, type ModelLods, type ModelPart } from './natureModels'
import { useTime, type Season } from '../world/time'
import { sky } from '../world/sky'
import { registerGameState } from '../debug/testHooks'
import { STRESS } from '../debug/stress'
import { useStretch } from '../world/bluffStretch'
import { patchSeeThrough } from './seeThrough'
import { tickWind } from '../world/wind'
import { fadeGeometry, patchDistanceFade, type FadeBands } from './distanceFade'
import baked from './treeImpostors.json'

/**
 * Stylized forest from the Quaternius models, in three detail levels:
 *
 *   near (< NEAR m)  full models with every leaf card, casting shadows
 *   mid  (< MID m)   reduced models (_LOD1)
 *   far              one card per tree showing the model from the viewer's side
 *                    (multi-angle impostors, baked from the model itself)
 *
 * Near and mid instances are re-sorted from a coarse grid whenever the camera
 * has moved a few meters; the far cards are static. Each level dissolves into
 * the next over a band of distance (distanceFade.ts), so trees never pop from
 * one level to the next as you drive up to the woods.
 */

/** Near models dissolve into mid ones between these distances (m). ?near=N moves the band's end. */
const NEAR_BAND: [number, number] = STRESS.near ? [STRESS.near - 16, STRESS.near] : [42, 58]
/**
 * Mid models dissolve into the far impostors between these distances (m). The impostors hold
 * up much closer than the old flat cards did, so this sits at 100-125 m (was 160-200).
 * ?mid=N moves the band's end.
 */
const MID_BAND: [number, number] = STRESS.mid ? [STRESS.mid - 25, STRESS.mid] : [100, 125]
const REBUILD_MOVE = 8
/** Bucket reach: a tree belongs to a level wherever the camera may be before the next rebuild. */
const NEAR = NEAR_BAND[1] + REBUILD_MOVE
const MID = MID_BAND[1] + REBUILD_MOVE
const GRID = 50

const BROADLEAF = ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'CommonTree_5']
const BARE = ['DeadTree_1', 'DeadTree_2', 'DeadTree_3']
const CONIFER = ['Pine_1', 'Pine_2', 'Pine_3']
/** White-barked creek tree: a tall kit oak with pale bark and lighter leaves (made in sycamoreModel). */
const SYCAMORE = 'Sycamore'
export const TREE_MODELS = [...BROADLEAF, ...BARE, ...CONIFER, SYCAMORE]
/** Models that drop their leaves in winter. */
const DECIDUOUS = new Set([...BROADLEAF, SYCAMORE].map((n) => TREE_MODELS.indexOf(n)))
const indices = (names: string[]) => new Set(names.map((n) => TREE_MODELS.indexOf(n)))
/** Model indices by kind, for code that needs to know where the leaves are (the drone's crown index). */
export const TREE_KINDS = { bare: indices(BARE), conifer: indices(CONIFER), deciduous: DECIDUOUS }

/** World size multiplier per model family (the kit's trees are ~7 m tall; Ozark oaks and cedars run 10-15 m). */
const familyScale = (name: string) => (name.startsWith('Pine') ? 1.6 : name.startsWith('Dead') ? 1.5 : 1.7)

/**
 * Leaf tints, multiplied onto the kit's green leaf texture (values over 1 push it
 * towards yellow/red). Summer: mixed greens. Fall: Ozark oak and hickory,
 * russet, red and gold with a few late greens.
 */
const rgb = (list: number[][]) => list.map(([r, g, b]) => new THREE.Color(r, g, b))
const SUMMER_TINTS = rgb([[1, 1, 1], [1.12, 1.08, 0.82], [0.88, 1, 0.82], [1.2, 1.12, 0.75], [0.95, 0.95, 0.9], [1.05, 1.05, 0.7]])
const FALL_TINTS = rgb([[1.7, 1.05, 0.55], [1.9, 1.15, 0.5], [1.8, 1.5, 0.55], [2.0, 0.75, 0.42], [1.25, 1.15, 0.7], [1.6, 1.35, 0.5]])
/** Eastern red cedar: darker, bluer green than the kit's pines. */
const CEDAR_TINTS = rgb([[0.72, 0.86, 0.72], [0.65, 0.8, 0.7], [0.8, 0.9, 0.7]])
const SYCAMORE_TINTS = { summer: new THREE.Color(1.15, 1.18, 0.85), fall: new THREE.Color(1.55, 1.3, 0.62), spring: new THREE.Color(1.25, 1.3, 0.8) }
/** Spring: new leaves, lighter and yellower than summer's. */
const SPRING_TINTS = rgb([[1.08, 1.16, 0.78], [1.18, 1.22, 0.72], [1.0, 1.12, 0.8], [1.25, 1.2, 0.7]])
/** Ozark spring understory in bloom: redbud pink and dogwood white (a few hardwoods in each wood). */
const BLOSSOM_TINTS = rgb([[2.5, 1.0, 5.2], [2.3, 0.9, 4.6], [2.3, 1.75, 6.0], [2.2, 1.65, 5.6]])
const WHITE = new THREE.Color(1, 1, 1)
export const LEAF_TINTS = SUMMER_TINTS
/** Bushy crowns are most of the woods; the tall, high-crowned ones are rarer. */
const BROADLEAF_WEIGHTS = [0.3, 0.28, 0.1, 0.1, 0.22]
const pickWeighted = (h: number) => {
  let acc = 0
  for (let i = 0; i < BROADLEAF_WEIGHTS.length; i++) if (h < (acc += BROADLEAF_WEIGHTS[i])) return i
  return BROADLEAF_WEIGHTS.length - 1
}

const hash = (x: number, z: number, k: number) => {
  const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453
  return s - Math.floor(s)
}

export interface PlacedTree {
  spot: TreeSpot
  model: number // index into TREE_MODELS
  scale: number
  rot: number
  /** Extra width: broadleaf crowns are widened so the canopy closes over the forest floor. */
  spread: number
  /** Summer leaf tint. */
  tint: THREE.Color
  fallTint: THREE.Color
  springTint: THREE.Color
}

/** Leaf tint for a tree in a season. */
const tintFor = (t: PlacedTree, season: Season) => (season === 'fall' ? t.fallTint : season === 'spring' ? t.springTint : t.tint)

/**
 * What a tree looks like in a season. In winter the leafy hardwoods are drawn
 * with the kit's bare-tree models (the kit oaks without leaves are just a
 * stubby trunk at lower detail), so the winter woods are a grey lace of limbs.
 */
function inSeason(t: PlacedTree, season: Season) {
  if (season !== 'winter' || !DECIDUOUS.has(t.model)) return { model: t.model, scale: t.scale, spread: t.spread, tint: tintFor(t, season) }
  const bare = BARE[Math.floor(hash(t.spot.x, t.spot.z, 5) * BARE.length)]
  return { model: TREE_MODELS.indexOf(bare), scale: t.spot.scale * familyScale(bare) * (TREE_MODELS[t.model] === SYCAMORE ? 1.2 : 1), spread: 1, tint: WHITE }
}

/** Stress testing (?trees=N): N trees per real one, the copies a few metres off. Rendering only. */
function densify(trees: PlacedTree[], n: number): PlacedTree[] {
  if (n <= 1) return trees
  const out = [...trees]
  for (let k = 1; k < n; k++) {
    for (const t of trees) {
      const a = hash(t.spot.x, t.spot.z, 10 + k) * Math.PI * 2, r = 2.5 + hash(t.spot.x, t.spot.z, 20 + k) * 2
      out.push({ ...t, spot: { ...t.spot, x: t.spot.x + Math.cos(a) * r, z: t.spot.z + Math.sin(a) * r }, rot: t.rot + k })
    }
  }
  return out
}

/** Which model, size and tint each tree spot gets. Deterministic. */
export function placeTrees(spots: TreeSpot[]): PlacedTree[] {
  return spots.map((spot) => {
    const h = hash(spot.x, spot.z, 1)
    const h3 = hash(spot.x, spot.z, 3)
    let name: string
    if (spot.conifer) name = CONIFER[Math.floor(h * CONIFER.length)]
    else if (spot.creek && hash(spot.x, spot.z, 4) < 0.45) name = SYCAMORE
    else if (hash(spot.x, spot.z, 2) < 0.16) name = BARE[Math.floor(h * BARE.length)]
    else name = BROADLEAF[pickWeighted(h)]
    const pick = (list: THREE.Color[]) => list[Math.floor(h3 * list.length)]
    const [tint, fallTint] = spot.conifer
      ? [pick(CEDAR_TINTS), pick(CEDAR_TINTS)]
      : name === SYCAMORE
        ? [SYCAMORE_TINTS.summer, SYCAMORE_TINTS.fall]
        : BARE.includes(name) ? [WHITE, WHITE] : [pick(SUMMER_TINTS), pick(FALL_TINTS)]
    return {
      spot,
      model: TREE_MODELS.indexOf(name),
      // Sycamores are the biggest trees on the creek.
      scale: spot.scale * familyScale(name) * (name === SYCAMORE ? 1.2 : 1),
      rot: spot.tint * Math.PI * 2,
      spread: BROADLEAF.includes(name) || name === SYCAMORE ? 1.4 : 1,
      tint,
      fallTint,
      springTint: spot.conifer
        ? tint
        : name === SYCAMORE
          ? SYCAMORE_TINTS.spring
          : BARE.includes(name) ? WHITE : hash(spot.x, spot.z, 6) < 0.12 ? pick(BLOSSOM_TINTS) : pick(SPRING_TINTS),
    }
  })
}

// ---------------------------------------------------------------------------
// Far impostors
//
// Each tree model is painted from 8×8 directions over the upper hemisphere (a hemi-octahedral
// grid), so a far tree shows the side you are actually looking at, from the ground or from the
// air, instead of one flat card that turns with you. Between views it dithers from one to the
// next, so walking around a tree or flying over it fades instead of popping.

/** Views per side of the hemi-octahedral grid, and pixels per view. */
const VIEWS = 8
const FRAME = 128
const ATLAS_COLS = 4

/**
 * The atlases are baked ahead of time by `npm run models:impostors` (public/textures/
 * tree-impostors.webp + tree-impostors-normal.webp, and treeImpostors.json), since painting the
 * views at start-up is slow on weak GPUs. If the models or view settings change and the files
 * are stale, they are baked at start-up instead. ?bakeimpostors forces that and leaves the result
 * in window.impostorBake for the script.
 *
 * Two atlases: unlit colour (with the cut-out alpha) and model-space normals, so the cards are
 * lit in the shader by the same sun and sky as the real trees, at any time of day.
 */
export const IMPOSTOR_URL = '/textures/tree-impostors.webp'
export const IMPOSTOR_NORMAL_URL = '/textures/tree-impostors-normal.webp'
const impostorVersion = () => ['lit', VIEWS, FRAME, ATLAS_COLS, ...TREE_MODELS].join(',')
const BAKE_NOW = typeof location !== 'undefined' && new URLSearchParams(location.search).has('bakeimpostors')

interface Atlas {
  color: THREE.Texture
  normal: THREE.Texture
  rows: number
  /** Per model: model-space y of the bounding sphere's centre, and its radius. */
  frames: { cy: number; r: number }[]
}

function useAtlas(gl: THREE.WebGLRenderer, models: ModelLods[]): Atlas {
  const fresh = !BAKE_NOW && baked.version === impostorVersion()
  const none = '/textures/tree-impostors-none.png'
  const [color, normal] = useTexture(fresh ? [IMPOSTOR_URL, IMPOSTOR_NORMAL_URL] : [none, none], (t) => {
    const [c, n] = t as THREE.Texture[]
    c.colorSpace = THREE.SRGBColorSpace
    n.colorSpace = THREE.NoColorSpace
    for (const x of [c, n]) x.anisotropy = 4
  }) as THREE.Texture[]
  const atlas = useMemo(() => {
    if (fresh) return { color, normal, rows: Math.ceil(models.length / ATLAS_COLS), frames: baked.frames }
    if (!BAKE_NOW) console.warn('tree impostor atlases are stale (run npm run models:impostors); baking at start-up')
    return bakeAtlas(gl, models)
  }, [fresh, color, normal, gl, models])
  useEffect(() => () => {
    if (atlas.color !== color) { atlas.color.dispose(); atlas.normal.dispose() }
  }, [atlas, color])
  return atlas
}

/** Reads a baked atlas back into a WebP data URL (for the bake script). */
function exportAtlas(gl: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) {
  const { width, height } = target
  const px = new Uint8Array(width * height * 4)
  gl.readRenderTargetPixels(target, 0, 0, width, height, px)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(width, height)
  // Render-target rows run bottom-up; image rows top-down.
  for (let y = 0; y < height; y++) img.data.set(px.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4)
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL('image/webp', 0.92)
}

/** Unit direction (y ≥ 0) for a point of the hemi-octahedral square, u, v in 0..1. */
function hemiOctDecode(u: number, v: number, out: THREE.Vector3) {
  const x = u * 2 - 1, y = v * 2 - 1
  const px = (x + y) / 2, pz = (x - y) / 2
  return out.set(px, 1 - Math.abs(px) - Math.abs(pz), pz).normalize()
}

const normalVertex = /* glsl */ `
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    vN = normal; // the model sits at the origin unrotated, so this is model space
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const normalFragment = /* glsl */ `
  uniform sampler2D map;
  uniform float useMap;
  uniform float cutoff;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    if (useMap > 0.5 && texture2D(map, vUv).a < cutoff) discard;
    vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
    gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
  }
`

/** Unlit-colour and normal versions of a tree part's material, for baking. */
function bakeMaterials(m: THREE.Material) {
  const s = m as THREE.MeshStandardMaterial
  const cutoff = s.alphaTest || (s.map ? 0.45 : 0)
  const color = new THREE.MeshBasicMaterial({ color: s.color, map: s.map, alphaTest: cutoff, side: THREE.DoubleSide, vertexColors: s.vertexColors })
  const normal = new THREE.ShaderMaterial({
    vertexShader: normalVertex,
    fragmentShader: normalFragment,
    side: THREE.DoubleSide,
    uniforms: { map: { value: s.map }, useMap: { value: s.map && cutoff > 0 ? 1 : 0 }, cutoff: { value: cutoff } },
  })
  return { color, normal }
}

/** Paints every tree model from VIEWS×VIEWS directions: unlit colour and normals. */
function bakeAtlas(gl: THREE.WebGLRenderer, models: ModelLods[]): Atlas {
  const t0 = performance.now()
  const rows = Math.ceil(models.length / ATLAS_COLS)
  const cell = VIEWS * FRAME
  // Views render one at a time into a small antialiased target and are copied into the atlas,
  // whose mipmaps are then made once at the end.
  const atlasTarget = (colorSpace: THREE.ColorSpace) =>
    new THREE.WebGLRenderTarget(cell * ATLAS_COLS, cell * rows, { colorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  const targets = { color: atlasTarget(THREE.SRGBColorSpace), normal: atlasTarget(THREE.NoColorSpace) }
  const frameTargets = {
    color: new THREE.WebGLRenderTarget(FRAME, FRAME, { colorSpace: THREE.SRGBColorSpace, samples: 4 }),
    normal: new THREE.WebGLRenderTarget(FRAME, FRAME, { colorSpace: THREE.NoColorSpace }),
  }
  const scene = new THREE.Scene()
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
  const frames: Atlas['frames'] = []
  const prevTarget = gl.getRenderTarget()
  const prevClear = gl.getClearColor(new THREE.Color())
  const prevAlpha = gl.getClearAlpha()
  const prevTone = gl.toneMapping
  const prevShadows = gl.shadowMap.enabled
  gl.shadowMap.enabled = false
  gl.toneMapping = THREE.NoToneMapping
  const dir = new THREE.Vector3(), c = new THREE.Vector3(), at = new THREE.Vector2()
  const made: THREE.Material[] = []
  for (const kind of ['color', 'normal'] as const) {
    // Colour clears to a dark leaf green so filtered edges don't halo; normals to "up".
    gl.setClearColor(kind === 'color' ? '#2f3a22' : '#80ff80', 0)
    gl.setRenderTarget(targets[kind])
    gl.clear()
    models.forEach((m, i) => {
      const group = new THREE.Group()
      for (const p of m.near) {
        const mats = bakeMaterials(p.material)
        made.push(mats.color, mats.normal)
        group.add(new THREE.Mesh(p.geometry, mats[kind]))
      }
      scene.add(group)
      m.box.getCenter(c)
      c.x = 0
      c.z = 0 // trees stand on their origin; keep the card centred on the trunk
      const r = m.box.getSize(new THREE.Vector3()).length() / 2
      if (kind === 'color') frames.push({ cy: c.y, r })
      cam.left = -r
      cam.right = r
      cam.bottom = -r
      cam.top = r
      cam.near = 0.1
      cam.far = r * 4
      cam.updateProjectionMatrix()
      const col = i % ATLAS_COLS, row = Math.floor(i / ATLAS_COLS)
      for (let fy = 0; fy < VIEWS; fy++) {
        for (let fx = 0; fx < VIEWS; fx++) {
          hemiOctDecode(fx / (VIEWS - 1), fy / (VIEWS - 1), dir)
          cam.up.set(0, 1, 0)
          if (dir.y > 0.999) cam.up.set(0, 0, -1)
          cam.position.copy(c).addScaledVector(dir, r * 2)
          cam.lookAt(c)
          gl.setRenderTarget(frameTargets[kind])
          gl.clear()
          gl.render(scene, cam)
          gl.copyTextureToTexture(frameTargets[kind].texture, targets[kind].texture, null, at.set(col * cell + fx * FRAME, row * cell + fy * FRAME))
        }
      }
      scene.remove(group)
    })
    // Rendering nothing into the atlas makes three.js build its mipmaps.
    const autoClear = gl.autoClear
    gl.autoClear = false
    gl.setRenderTarget(targets[kind])
    gl.render(new THREE.Scene(), cam)
    gl.autoClear = autoClear
  }
  made.forEach((x) => x.dispose())
  frameTargets.color.dispose()
  frameTargets.normal.dispose()
  gl.toneMapping = prevTone
  gl.shadowMap.enabled = prevShadows
  gl.setRenderTarget(prevTarget)
  gl.setClearColor(prevClear, prevAlpha)
  ;(window as unknown as { impostorBakeMs: number }).impostorBakeMs = performance.now() - t0
  if (BAKE_NOW) {
    ;(window as unknown as { impostorBake: unknown }).impostorBake = {
      color: exportAtlas(gl, targets.color),
      normal: exportAtlas(gl, targets.normal),
      json: { version: impostorVersion(), frames },
    }
  }
  return { color: targets.color.texture, normal: targets.normal.texture, rows, frames }
}

const cardVertex = /* glsl */ `
  attribute vec3 iPos;
  attribute vec2 iScale; // horizontal (scale × spread), vertical
  attribute vec3 iTint;
  attribute float iCell;
  attribute float iRot;
  uniform vec2 uFadeBand;
  varying float vFade;
  uniform vec2 uFrames[${'${MODEL_SLOTS}'}]; // per model: sphere centre y, radius
  uniform float uBoost[${'${MODEL_SLOTS}'}]; // per model: distant-mip alpha boost (none for bare trees)
  varying float vBoost;
  varying vec2 vQuad;
  varying vec2 vGrid;
  varying float vCell;
  varying vec3 vTint;
  varying vec2 vRot;
  #include <fog_pars_vertex>
  vec2 hemiOctEncode(vec3 d) {
    vec2 p = d.xz / (abs(d.x) + abs(d.y) + abs(d.z));
    return vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
  }
  void main() {
    // Dissolve in as the mid models dissolve out (same band, complementary dither).
    float fd = length(iPos - cameraPosition);
    if (fd < uFadeBand.x) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vFade = smoothstep(uFadeBand.x, uFadeBand.y, fd);
    vec2 f = uFrames[int(iCell)];
    vec3 c = iPos + vec3(0.0, f.x * iScale.y, 0.0);
    float r = f.y * max(iScale.x, iScale.y);
    vec3 v = normalize(cameraPosition - c);
    vec3 up0 = v.y > 0.999 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0);
    vec3 right = normalize(cross(up0, v));
    vec3 up = cross(v, right);
    vec3 wp = c + (right * position.x + up * position.y) * r;
    // The view direction in the model's own frame (trees are turned about y), above the horizon.
    float s = sin(-iRot), co = cos(-iRot);
    vec3 vm = vec3(co * v.x + s * v.z, max(v.y, 0.0), -s * v.x + co * v.z);
    vGrid = hemiOctEncode(normalize(vm + vec3(0.0, 1e-4, 0.0))) * ${'${VIEWS - 1}'}.0;
    vQuad = position.xy * 0.5 + 0.5;
    vCell = iCell;
    vBoost = uBoost[int(iCell)];
    vTint = iTint;
    vRot = vec2(cos(iRot), sin(iRot));
    vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const cardFragment = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform sampler2D uNormals;
  uniform vec2 uGrid;
  uniform vec3 uSunDir;
  uniform vec3 uSun;
  uniform vec3 uSky;
  uniform vec3 uGround;
  uniform vec3 uAmbient;
  varying vec2 vQuad;
  varying vec2 vGrid;
  varying float vCell;
  varying float vBoost;
  varying vec3 vTint;
  varying vec2 vRot;
  varying float vFade;
  #include <fog_pars_fragment>
  vec2 viewUv(vec2 cellOrigin, vec2 frame) {
    frame = clamp(frame, 0.0, ${'${VIEWS - 1}'}.0);
    return (cellOrigin + (frame + clamp(vQuad, 0.004, 0.996)) / ${'${VIEWS}'}.0) / uGrid;
  }
  void main() {
    vec2 cellOrigin = vec2(mod(vCell, uGrid.x), floor(vCell / uGrid.x));
    // Between views, each pixel takes one of the two nearest on each axis, picked by a fixed
    // per-pixel threshold: a dithered crossfade that keeps every view's crown solid (averaging
    // views would leave holes where their outlines differ).
    vec2 g0 = floor(vGrid), t = vGrid - g0;
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (vFade <= 1.0 - n) discard;
    vec2 uv = viewUv(cellOrigin, g0 + step(vec2(n, fract(n + 0.5)), t));
    // Gradients from the smooth card coordinates: neighbouring pixels may read different views,
    // and the jump between them would otherwise pick the blurriest mip.
    vec2 k = 1.0 / (${'${VIEWS}'}.0 * uGrid);
    vec2 gx = dFdx(vQuad) * k, gy = dFdy(vQuad) * k;
    vec4 c = textureGrad(uAtlas, uv, gx, gy);
    // Same mip-level alpha boost as the leaf materials, so distant crowns stay full. Bare trees
    // have no leaves and get none: boosted, their thin branches turn into grey blobs from above.
    vec2 texel = vQuad * ${'${FRAME}'}.0;
    vec2 ddx = dFdx(texel), ddy = dFdy(texel);
    float mip = max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy))));
    if (c.a * (1.0 + mip * vBoost) < 0.5) discard;
    vec3 albedo = c.rgb / max(c.a, 0.05) * vTint;
    // Model-space normal, turned with the tree, lit like MeshStandardMaterial's diffuse part.
    vec3 nm = normalize(textureGrad(uNormals, uv, gx, gy).xyz * 2.0 - 1.0);
    vec3 nw = vec3(vRot.x * nm.x + vRot.y * nm.z, nm.y, -vRot.y * nm.x + vRot.x * nm.z);
    vec3 light = uSun * max(dot(nw, uSunDir), 0.0) + mix(uGround, uSky, nw.y * 0.5 + 0.5) + uAmbient;
    // 1/π as in three.js Lambert; the 1.22 makes up for the specular sheen the card leaves out
    // (matched by eye and by mean colour against the real trees at the 110 m hand-over).
    gl_FragColor = vec4(albedo * light * 0.3183099 * 1.22, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

const MODEL_SLOTS = 16
const shaderText = (src: string) => src.replace(/\$\{MODEL_SLOTS\}/g, String(MODEL_SLOTS)).replace(/\$\{VIEWS - 1\}/g, String(VIEWS - 1)).replace(/\$\{VIEWS\}/g, String(VIEWS)).replace(/\$\{FRAME\}/g, String(FRAME))

function FarCards({ trees, atlas, center, season }: { trees: PlacedTree[]; atlas: Atlas; center: THREE.Vector3; season: Season }) {
  const { geometry, material } = useMemo(() => {
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    geo.setIndex([0, 1, 2, 0, 2, 3])
    const n = trees.length
    const pos = new Float32Array(n * 3), scale = new Float32Array(n * 2), tint = new Float32Array(n * 3), cell = new Float32Array(n), rot = new Float32Array(n)
    trees.forEach((t, i) => {
      const v = inSeason(t, season)
      pos.set([t.spot.x, t.spot.y, t.spot.z], i * 3)
      scale.set([v.scale * v.spread, v.scale], i * 2)
      tint.set([v.tint.r, v.tint.g, v.tint.b], i * 3)
      cell[i] = v.model
      rot[i] = t.rot
    })
    geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3))
    geo.setAttribute('iScale', new THREE.InstancedBufferAttribute(scale, 2))
    geo.setAttribute('iTint', new THREE.InstancedBufferAttribute(tint, 3))
    geo.setAttribute('iCell', new THREE.InstancedBufferAttribute(cell, 1))
    geo.setAttribute('iRot', new THREE.InstancedBufferAttribute(rot, 1))
    geo.instanceCount = n
    const frames = Array.from({ length: MODEL_SLOTS }, (_, i) => new THREE.Vector2(atlas.frames[i]?.cy ?? 0, atlas.frames[i]?.r ?? 1))
    const boost = Array.from({ length: MODEL_SLOTS }, (_, i) => (TREE_KINDS.bare.has(i) ? 0 : 0.3))
    const mat = new THREE.ShaderMaterial({
      vertexShader: shaderText(cardVertex),
      fragmentShader: shaderText(cardFragment),
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uFadeBand: { value: new THREE.Vector2(...MID_BAND) },
          uGrid: { value: new THREE.Vector2(ATLAS_COLS, atlas.rows) },
          uAtlas: { value: null },
          uNormals: { value: null },
          uFrames: { value: frames },
          uBoost: { value: boost },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uSun: { value: new THREE.Color() },
          uSky: { value: new THREE.Color() },
          uGround: { value: new THREE.Color() },
          uAmbient: { value: new THREE.Color() },
        },
      ]),
    })
    mat.uniforms.uAtlas.value = atlas.color
    mat.uniforms.uNormals.value = atlas.normal
    mat.uniforms.uFrames.value = frames
    mat.uniforms.uBoost.value = boost
    return { geometry: geo, material: mat }
  }, [trees, atlas, center, season])
  // The same sun, sky and ambient light the scene has (Atmosphere.tsx: clock and weather).
  useFrame(() => {
    const L = sky()
    const u = material.uniforms
    u.uSunDir.value.copy(L.dir)
    u.uSun.value.copy(L.sunColor).multiplyScalar(L.sunIntensity)
    u.uSky.value.copy(L.skyColor).multiplyScalar(L.hemiIntensity)
    u.uGround.value.copy(L.groundColor).multiplyScalar(L.hemiIntensity)
    u.uAmbient.value.setScalar(0.15 * (1 - L.night * 0.5))
  })
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
  return <mesh geometry={geometry} material={material} frustumCulled={false} />
}

/** A kit oak recoloured as a sycamore: chalk-white bark, lighter leaves. */
function sycamoreModel(base: ModelLods | undefined): ModelLods | undefined {
  if (!base) return undefined
  const mats = new Map<THREE.Material, THREE.Material>()
  const recolour = (p: ModelPart): ModelPart => {
    if (p.leaf) return p
    let m = mats.get(p.material)
    if (!m) {
      const c = (p.material as THREE.MeshStandardMaterial).clone()
      c.color.setRGB(1.9, 1.85, 1.7)
      mats.set(p.material, (m = c))
    }
    return { ...p, material: m }
  }
  return { name: SYCAMORE, near: base.near.map(recolour), mid: base.mid.map(recolour), box: base.box }
}

// ---------------------------------------------------------------------------
// Near + mid instanced models

interface Bucket {
  meshes: THREE.InstancedMesh[] // one per model part
  count: number
}

function makeBuckets(models: ModelLods[], level: 'near' | 'mid', capacity: number[], shadows: boolean, bands: FadeBands) {
  return models.map((m, i) => ({
    count: 0,
    meshes: m[level].map((p) => {
      patchDistanceFade(p.material)
      const n = Math.max(1, capacity[i])
      const mesh = new THREE.InstancedMesh(fadeGeometry(p.geometry, n, bands), p.material, n)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.castShadow = shadows
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      mesh.count = 0
      if (p.leaf) mesh.setColorAt(0, new THREE.Color(1, 1, 1))
      return mesh
    }),
  })) as Bucket[]
}

export function Forest({ hm }: { hm: Heightmap }) {
  const { scene } = useGLTF(NATURE_URL)
  const gl = useThree((s) => s.gl)
  const models = useMemo(() => {
    const all = extractModels(scene)
    return TREE_MODELS.map((n) => {
      const m = n === SYCAMORE ? sycamoreModel(all.get('CommonTree_3')) : all.get(n)
      if (!m) throw new Error(`nature.glb has no ${n}`)
      return m
    })
  }, [scene])
  // The drone game cuts a see-through hole in the near and mid trees (seeThrough.ts).
  useMemo(() => {
    for (const m of models) for (const p of [...m.near, ...m.mid]) patchSeeThrough(p.material)
  }, [models])
  const trees = useMemo(() => densify(placeTrees(treeSpots(hm)), STRESS.trees), [hm])
  const season = useTime((s) => s.season)
  const atlas = useAtlas(gl, models)
  const center = useMemo(() => new THREE.Vector3(1e9, 0, 1e9), [])

  const { grid, near, mid } = useMemo(() => {
    const grid = new Map<string, PlacedTree[]>()
    const perModel = new Array(models.length).fill(0)
    const perModelWinter = new Array(models.length).fill(0)
    for (const t of trees) {
      const k = `${Math.floor(t.spot.x / GRID)},${Math.floor(t.spot.z / GRID)}`
      let cell = grid.get(k)
      if (!cell) grid.set(k, (cell = []))
      cell.push(t)
      perModel[t.model]++
      perModelWinter[inSeason(t, 'winter').model]++
    }
    // Capacity: the densest the forest gets inside each radius, per model.
    const total = trees.length || 1
    const area = hm.meta.sizeX * hm.meta.sizeZ
    // Size for whichever season needs more of each model (winter turns hardwoods into bare trees).
    const cap = (r: number) => perModel.map((c0, i) => Math.max(c0, perModelWinter[i])).map((c) => Math.min(c, Math.ceil(((c / total) * total * Math.PI * r * r) / area * 3 + 50)))
    return { grid, near: makeBuckets(models, 'near', cap(NEAR), true, { far: NEAR_BAND }), mid: makeBuckets(models, 'mid', cap(MID), false, { near: NEAR_BAND, far: MID_BAND }) }
  }, [trees, models, hm])

  const group = useRef<THREE.Group>(null)
  useEffect(() => {
    const g = group.current
    if (!g) return
    const all = [...near, ...mid].flatMap((b) => b.meshes)
    all.forEach((m) => g.add(m))
    center.set(1e9, 0, 1e9)
    return () => {
      all.forEach((m) => { g.remove(m); m.dispose(); m.geometry.dispose() })
    }
  }, [near, mid, center])

  useEffect(() => {
    center.set(1e9, 0, 1e9)
    applySeasonToPlants(season)
  }, [season, center])
  // The climbing bluff rose or fell (world/bluffStretch.ts): its trees moved, so place them again.
  useEffect(() => useStretch.subscribe(() => center.set(1e9, 0, 1e9)), [center])
  // Trees inside the near/mid radius that didn't fit the instance buffers (should stay 0).
  const stats = useMemo(() => ({ dropped: 0 }), [])
  useEffect(
    () =>
      registerGameState('forest', () => ({
        trees: trees.length,
        near: near.reduce((s, b) => s + b.count, 0),
        mid: mid.reduce((s, b) => s + b.count, 0),
        dropped: stats.dropped,
        season: useTime.getState().season,
      })),
    [trees, near, mid, stats],
  )

  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) }), [])

  useFrame(({ camera }, dt) => {
    tickWind(dt)
    if (camera.position.distanceTo(center) < REBUILD_MOVE) return
    center.copy(camera.position)
    const season = useTime.getState().season
    stats.dropped = 0
    for (const b of [...near, ...mid]) b.count = 0
    const cx = Math.floor(center.x / GRID), cz = Math.floor(center.z / GRID)
    const reach = Math.ceil(MID / GRID)
    for (let gz = cz - reach; gz <= cz + reach; gz++) {
      for (let gx = cx - reach; gx <= cx + reach; gx++) {
        const cell = grid.get(`${gx},${gz}`)
        if (!cell) continue
        for (const t of cell) {
          if (t.spot.hidden) continue
          tmp.p.set(t.spot.x, t.spot.y, t.spot.z)
          const d = tmp.p.distanceTo(center)
          if (d >= MID) continue
          const v = inSeason(t, season)
          tmp.q.setFromAxisAngle(tmp.up, t.rot)
          tmp.m.compose(tmp.p, tmp.q, tmp.s.set(v.scale * v.spread, v.scale, v.scale * v.spread))
          // Inside the near band's reach a tree is in the near level; past its start, in the mid
          // level too (the shader dissolves one into the other by the camera's actual distance).
          for (const level of [d < NEAR ? near : null, d > NEAR_BAND[0] - REBUILD_MOVE ? mid : null]) {
            if (!level) continue
            const b = level[v.model]
            const i = b.count
            if (i >= b.meshes[0].instanceMatrix.count) { stats.dropped++; continue }
            for (const mesh of b.meshes) {
              mesh.setMatrixAt(i, tmp.m)
              if (mesh.instanceColor) mesh.setColorAt(i, v.tint)
            }
            b.count++
          }
        }
      }
    }
    for (const b of [...near, ...mid]) {
      for (const mesh of b.meshes) {
        mesh.count = b.count
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      }
    }
  })

  return (
    <group ref={group}>
      <FarCards trees={trees} atlas={atlas} center={center} season={season} />
    </group>
  )
}

useGLTF.preload(NATURE_URL)
