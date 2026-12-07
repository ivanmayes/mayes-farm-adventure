import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { treeSpots, type TreeSpot } from './Trees'
import { NATURE_URL, applySeasonToPlants, extractModels, type ModelLods, type ModelPart } from './natureModels'
import { useTime, type Season } from '../world/time'
import { sky } from '../world/sky'
import { registerGameState } from '../debug/testHooks'
import { useStretch } from '../world/bluffStretch'
import { patchSeeThrough } from './seeThrough'
import { tickWind } from '../world/wind'
import { fadeGeometry, patchDistanceFade, type FadeBands } from './distanceFade'

/**
 * Stylized forest from the Quaternius models, in three detail levels:
 *
 *   near (< NEAR m)  full models with every leaf card, casting shadows
 *   mid  (< MID m)   reduced models (_LOD1), casting shadows too so a tree's
 *                    shadow doesn't vanish when it changes level
 *   far              one camera-facing card per tree, painted at load time
 *                    from the model itself, so the far forest matches up close
 *
 * Near and mid instances are re-sorted from a coarse grid whenever the camera
 * has moved a few meters; the far cards are static. Each level dissolves into
 * the next over a band of distance (distanceFade.ts), so trees never pop from
 * one level to the next as you drive up to the woods.
 */

/** Near models dissolve into mid ones between these distances (m). */
const NEAR_BAND: [number, number] = [42, 58]
/** Mid models dissolve into the far cards between these distances (m). */
const MID_BAND: [number, number] = [160, 200]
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

const CELL = 256
const ATLAS_COLS = 4

interface Atlas {
  texture: THREE.Texture
  rows: number
  /** Per model: card width, height and the model-space y of the card's bottom edge. */
  frames: { w: number; h: number; y0: number }[]
}

/** Paints a side view of each tree's mid model into one texture. */
function bakeAtlas(gl: THREE.WebGLRenderer, models: ModelLods[]): Atlas {
  const rows = Math.ceil(models.length / ATLAS_COLS)
  const target = new THREE.WebGLRenderTarget(CELL * ATLAS_COLS, CELL * rows, {
    colorSpace: THREE.SRGBColorSpace,
    samples: 4,
  })
  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight('#dfe9f2', '#6b5d45', 1.6))
  const sun = new THREE.DirectionalLight('#fff4e0', 2.2)
  sun.position.set(0.4, 1, 0.8)
  scene.add(sun)
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 100)
  const frames: Atlas['frames'] = []
  const prevTarget = gl.getRenderTarget()
  const prevClear = gl.getClearColor(new THREE.Color())
  const prevAlpha = gl.getClearAlpha()
  const prevTone = gl.toneMapping
  gl.setRenderTarget(target)
  gl.setClearColor('#4a5a3a', 0)
  gl.clear()
  gl.toneMapping = THREE.NoToneMapping
  models.forEach((m, i) => {
    const group = new THREE.Group()
    for (const p of m.mid) group.add(new THREE.Mesh(p.geometry, p.material))
    scene.add(group)
    const size = m.box.getSize(new THREE.Vector3())
    const w = Math.max(size.x, size.z) * 1.05
    const h = size.y * 1.02
    const y0 = m.box.min.y
    frames.push({ w, h, y0 })
    cam.left = -w / 2
    cam.right = w / 2
    cam.bottom = y0
    cam.top = y0 + h
    cam.position.set(0, 0, 50)
    cam.lookAt(0, 0, 0)
    cam.updateProjectionMatrix()
    const col = i % ATLAS_COLS, row = Math.floor(i / ATLAS_COLS)
    target.viewport.set(col * CELL, row * CELL, CELL, CELL)
    target.scissor.set(col * CELL, row * CELL, CELL, CELL)
    target.scissorTest = true
    gl.setRenderTarget(target)
    gl.render(scene, cam)
    scene.remove(group)
  })
  gl.toneMapping = prevTone
  gl.setRenderTarget(prevTarget)
  gl.setClearColor(prevClear, prevAlpha)
  target.texture.generateMipmaps = true
  target.texture.minFilter = THREE.LinearMipmapLinearFilter
  return { texture: target.texture, rows, frames }
}

const cardVertex = /* glsl */ `
  attribute vec3 iPos;
  attribute vec3 iSize; // width, height, bottom offset (world)
  attribute vec3 iTint;
  attribute float iCell;
  uniform vec2 uFadeBand;
  varying float vFade;
  uniform vec2 uGrid;
  varying vec2 vUv;
  varying vec3 vTint;
  #include <fog_pars_vertex>
  void main() {
    vec3 toCam = cameraPosition - iPos;
    // Dissolve in as the mid models dissolve out (same band, complementary dither).
    float fd = length(iPos - cameraPosition);
    if (fd < uFadeBand.x) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vFade = smoothstep(uFadeBand.x, uFadeBand.y, fd);
    vec2 d = normalize(toCam.xz + 1e-4);
    vec3 right = vec3(d.y, 0.0, -d.x);
    vec3 wp = iPos + right * position.x * iSize.x + vec3(0.0, iSize.z + position.y * iSize.y, 0.0);
    float col = mod(iCell, uGrid.x), row = floor(iCell / uGrid.x);
    vUv = (vec2(col, row) + vec2(position.x + 0.5, position.y)) / uGrid;
    vTint = iTint;
    vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const cardFragment = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec3 uLight;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vFade;
  #include <fog_pars_fragment>
  void main() {
    if (vFade < 0.999) {
      float fn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (vFade <= 1.0 - fn) discard;
    }
    vec4 c = texture2D(uAtlas, vUv);
    // Same mip-level alpha boost as the leaf materials, so distant crowns stay full.
    vec2 texel = vUv * vec2(textureSize(uAtlas, 0));
    vec2 ddx = dFdx(texel), ddy = dFdy(texel);
    float mip = max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy))));
    if (c.a * (1.0 + mip * 0.3) < 0.5) discard;
    gl_FragColor = vec4(c.rgb / max(c.a, 0.05) * vTint * uLight * 0.92, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

function FarCards({ trees, atlas, center, season }: { trees: PlacedTree[]; atlas: Atlas; center: THREE.Vector3; season: Season }) {
  const { geometry, material } = useMemo(() => {
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3))
    geo.setIndex([0, 1, 2, 0, 2, 3])
    const n = trees.length
    const pos = new Float32Array(n * 3), size = new Float32Array(n * 3), tint = new Float32Array(n * 3), cell = new Float32Array(n)
    trees.forEach((t, i) => {
      const v = inSeason(t, season)
      const f = atlas.frames[v.model]
      pos.set([t.spot.x, t.spot.y, t.spot.z], i * 3)
      size.set([f.w * v.scale * v.spread, f.h * v.scale, f.y0 * v.scale], i * 3)
      tint.set([v.tint.r, v.tint.g, v.tint.b], i * 3)
      cell[i] = v.model
    })
    geo.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3))
    geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 3))
    geo.setAttribute('iTint', new THREE.InstancedBufferAttribute(tint, 3))
    geo.setAttribute('iCell', new THREE.InstancedBufferAttribute(cell, 1))
    geo.instanceCount = n
    const mat = new THREE.ShaderMaterial({
      vertexShader: cardVertex,
      fragmentShader: cardFragment,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uFadeBand: { value: new THREE.Vector2(...MID_BAND) }, uGrid: { value: new THREE.Vector2(ATLAS_COLS, atlas.rows) }, uAtlas: { value: null }, uLight: { value: new THREE.Color(1, 1, 1) } },
      ]),
    })
    mat.uniforms.uAtlas.value = atlas.texture
    return { geometry: geo, material: mat }
  }, [trees, atlas, center, season])
  // The cards were painted in daylight; dim and tint them with the time of day.
  useFrame(() => {
    const L = sky()
    const k = (L.sunIntensity / 2.4) * 0.6 + (L.hemiIntensity / 0.9) * 0.4
    ;(material.uniforms.uLight.value as THREE.Color).setRGB(1, 1, 1).lerp(L.sunColor, 0.5).multiplyScalar(k)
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
  const trees = useMemo(() => placeTrees(treeSpots(hm)), [hm])
  const season = useTime((s) => s.season)
  const atlas = useMemo(() => bakeAtlas(gl, models), [gl, models])
  useEffect(() => () => atlas.texture.dispose(), [atlas])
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
