import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Heightmap } from '../terrain/heightmap'
import { creekFeatures } from '../world/creekFeatures'
import { mulberry32 } from '../world/geometry'
import { makeConcreteTexture } from '../world/textures'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { useTime } from '../world/time'
import { registerGameState } from '../debug/testHooks'
import { NATURE_URL, addWind, extractModels } from './natureModels'
import { NearInstances, type Placed } from './NearInstances'
import { makeRockMaterial } from './rockMaterial'

/**
 * Creek and pond details: concrete low-water crossings where the roads ford
 * the creek, a line of stepping stones, gravel bars on the inside of bends,
 * and cattails round the ponds.
 */

const PEBBLES = ['Pebble_Round_1', 'Pebble_Round_2', 'Pebble_Round_3', 'Pebble_Square_1', 'Pebble_Square_2']
const wetConcrete = new THREE.MeshStandardMaterial({ color: '#6f6d66', roughness: 0.35 })
/** Metres of slab per concrete texture tile. */
const CONCRETE_TILE = 4

/** A clump of cattails: strap leaves and a few stalks (green), and the brown seed heads. */
function cattailGeometry() {
  const rand = mulberry32(5)
  const leaves: THREE.BufferGeometry[] = []
  const heads: THREE.BufferGeometry[] = []
  for (let i = 0; i < 9; i++) {
    const h = 1.2 + rand() * 0.7, w = 0.035
    const blade = new THREE.BufferGeometry()
    // Tapered strap, bending outwards towards the tip.
    const lean = 0.15 + rand() * 0.35
    blade.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, w * 0.6, h * 0.55, lean * 0.3, -w * 0.6, h * 0.55, lean * 0.3, 0, h, lean], 3))
    blade.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4])
    blade.rotateY(rand() * Math.PI * 2).translate((rand() - 0.5) * 0.4, 0, (rand() - 0.5) * 0.4)
    leaves.push(blade)
  }
  for (let i = 0; i < 4; i++) {
    const h = 1.5 + rand() * 0.5
    const x = (rand() - 0.5) * 0.35, z = (rand() - 0.5) * 0.35
    leaves.push(new THREE.CylinderGeometry(0.008, 0.012, h, 4, 1, true).translate(x, h / 2, z))
    heads.push(new THREE.CylinderGeometry(0.032, 0.032, 0.24, 6).translate(x, h - 0.28, z))
  }
  const fix = (g: THREE.BufferGeometry) => {
    const n = g.index ? g.toNonIndexed() : g
    for (const k of Object.keys(n.attributes)) if (k !== 'position') n.deleteAttribute(k)
    return n
  }
  const green = mergeGeometries(leaves.map(fix))!
  const brown = mergeGeometries(heads.map(fix))!
  green.computeVertexNormals()
  brown.computeVertexNormals()
  return { green, heads: brown }
}

/**
 * A broken plate of shale about 1 m across: a jagged outline, 2-3 thin stacked layers stepping back
 * like bedding planes, edges chipped. Four variants. Flat-shaded so the layer edges catch the light.
 */
function shaleGeometry(seed: number) {
  const rand = mulberry32(seed)
  const layers: THREE.BufferGeometry[] = []
  const n = 2 + Math.floor(rand() * 2)
  let y = 0
  for (let l = 0; l < n; l++) {
    const sides = 6 + Math.floor(rand() * 4)
    const shrink = 1 - l * (0.22 + rand() * 0.12)
    const ox = (rand() - 0.5) * 0.18 * l, oz = (rand() - 0.5) * 0.18 * l
    const shape = new THREE.Shape()
    const a0 = rand() * Math.PI * 2
    for (let i = 0; i < sides; i++) {
      const a = a0 + (i / sides) * Math.PI * 2 + (rand() - 0.5) * 0.4
      // Elongated, with the odd straight broken edge.
      const r = 0.5 * shrink * (0.7 + rand() * 0.45)
      const px = Math.cos(a) * r * 1.35 + ox, pz = Math.sin(a) * r * 0.85 + oz
      if (i === 0) shape.moveTo(px, pz)
      else shape.lineTo(px, pz)
    }
    const h = 0.035 + rand() * 0.045
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.02, bevelSegments: 1, steps: 1 })
    // Shape is drawn in XY and extruded along +Z: lay it flat, top up.
    g.rotateX(-Math.PI / 2).translate(0, y - 0.012, 0)
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k)
    layers.push(g.index ? g.toNonIndexed() : g)
    y += h + 0.012
  }
  const geo = mergeGeometries(layers)!
  // Sink the bottom layer a little so plates sit in the bed, not on it.
  geo.translate(0, -0.03, 0)
  geo.computeVertexNormals()
  return geo
}

const RIFFLE_VERT = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute vec2 rUv;
  attribute vec3 rInfo;
  varying vec2 vR;
  varying vec3 vInfo;
  void main() {
    vR = rUv;
    vInfo = rInfo;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`
const RIFFLE_FRAG = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform float time;
  uniform vec3 foamColor;
  varying vec2 vR; // x: metres downstream from the band's head, y: metres across from its centre
  varying vec3 vInfo; // band seed, half width, length (m)
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  void main() {
    float vSeed = vInfo.x, halfW = vInfo.y, bandLen = vInfo.z;
    // Long streaks stretched downstream, running with the current, with finer bubbles on top.
    vec2 p = vec2(vR.x * 0.45 - time * 0.9, vR.y * 2.2) + vSeed * 17.0;
    float n = noise(p) * 0.55 + noise(p * 2.7 + vec2(-time * 0.7, 3.1)) * 0.3 + noise(vR * vec2(5.0, 9.0) - vec2(time * 3.0, 0.0)) * 0.15;
    // Standing waves: soft crests across the flow that hold still while the foam runs through them.
    float crest = pow(0.5 + 0.5 * sin(vR.x * 2.2 + noise(vec2(vR.y * 0.5, vSeed)) * 5.0), 4.0);
    float foam = smoothstep(0.5, 0.85, n + crest * 0.18);
    // Fade at the banks, and in at the head / out at the tail of the riffle.
    float edge = 1.0 - smoothstep(halfW - 1.6, halfW, abs(vR.y));
    float tail = smoothstep(0.0, 0.25, vR.x / bandLen) * (1.0 - smoothstep(0.4, 1.0, vR.x / bandLen));
    float a = foam * tail * edge * 0.7;
    if (a < 0.02) discard;
    gl_FragColor = vec4(foamColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

/** White water over the fords and down the steeper riffles: flat bands on the water, foam running downstream. */
function Riffles({ hm }: { hm: Heightmap }) {
  const list = useMemo(() => creekFeatures(hm).riffles, [hm])
  const { geo, mat } = useMemo(() => {
    const pos: number[] = [], ruv: number[] = [], info: number[] = [], idx: number[] = []
    list.forEach((r, n) => {
      const ca = Math.cos(r.dir), sa = Math.sin(r.dir)
      const segA = Math.max(2, Math.round(r.length / 1)), segC = Math.max(2, Math.round(r.width / 1))
      const base = pos.length / 3
      for (let i = 0; i <= segA; i++) {
        for (let j = 0; j <= segC; j++) {
          const a = (i / segA - 0.5) * r.length, c = (j / segC - 0.5) * r.width
          pos.push(r.x + ca * a - sa * c, r.y + 0.03, r.z + sa * a + ca * c)
          ruv.push(a + r.length / 2, c)
          info.push(n * 3.17, r.width / 2, r.length)
        }
      }
      for (let i = 0; i < segA; i++) for (let j = 0; j < segC; j++) {
        const q = base + i * (segC + 1) + j
        idx.push(q, q + 1, q + segC + 1, q + 1, q + segC + 2, q + segC + 1)
      }
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('rUv', new THREE.Float32BufferAttribute(ruv, 2))
    g.setAttribute('rInfo', new THREE.Float32BufferAttribute(info, 3))
    g.setIndex(idx)
    g.computeBoundingSphere()
    const m = new THREE.ShaderMaterial({
      vertexShader: RIFFLE_VERT,
      fragmentShader: RIFFLE_FRAG,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, foamColor: { value: new THREE.Color('#eef3f0') } }]),
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
    return { geo: g, mat: m }
  }, [list])
  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])
  useFrame((_, dt) => { mat.uniforms.time.value += Math.min(dt, 0.1) })
  return <mesh geometry={geo} material={mat} renderOrder={2} frustumCulled={false} />
}

function Crossings({ hm }: { hm: Heightmap }) {
  const list = useMemo(() => creekFeatures(hm).crossings, [hm])
  // Textured, bevelled slabs: weathered concrete, and algae-dark where the water runs over the middle.
  const parts = useMemo(() => {
    const tex = makeConcreteTexture()
    return list.map((c) => {
      const depth = Math.max(0.4, c.top - c.bottom)
      const geo = new RoundedBoxGeometry(c.length, depth, c.width, 2, 0.12)
      // World-scale UVs on every face, so the texture keeps its size whatever the slab's size.
      const pos = geo.attributes.position, nrm = geo.attributes.normal, uv = geo.attributes.uv
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
        const ny = Math.abs(nrm.getY(i)), nx = Math.abs(nrm.getX(i))
        const [u, v] = ny > 0.6 ? [x, z] : nx > 0.6 ? [z, y] : [x, y]
        uv.setXY(i, u / CONCRETE_TILE, v / CONCRETE_TILE)
      }
      const dry = new THREE.MeshStandardMaterial({ map: tex, color: '#ffffff', roughness: 0.92 })
      const wet = new THREE.MeshStandardMaterial({ map: tex, color: '#b3ae98', roughness: 0.3 })
      return { c, depth, geo, dry, wet }
    })
  }, [list])
  useEffect(() => () => { for (const p of parts) { p.geo.dispose(); p.dry.dispose(); p.wet.dispose() } }, [parts])
  return (
    <group>
      {parts.map(({ c, depth, geo, dry, wet }, i) => (
        <group key={i} position={[c.at[0], c.top, c.at[1]]} rotation-y={-c.angle}>
          {/* Slab: x along the road, z across it. */}
          <mesh geometry={geo} material={dry} position-y={-depth / 2} castShadow receiveShadow />
          {/* The wet, algae-dark middle where water washes over. */}
          <mesh material={wet} position-y={0.008} rotation-x={-Math.PI / 2} receiveShadow>
            <planeGeometry args={[c.length * 0.45, c.width - 0.2]} />
          </mesh>
          {/* Culvert mouths on the downstream side. */}
          {[-0.25, 0, 0.25].map((t) => (
            <mesh key={t} material={wetConcrete} position={[t * c.length, -0.25, c.width / 2 + 0.01]}>
              <circleGeometry args={[0.28, 10]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}

export function CreekDetails({ hm }: { hm: Heightmap }) {
  const { scene } = useGLTF(NATURE_URL)
  const season = useTime((s) => s.season)
  const f = useMemo(() => creekFeatures(hm), [hm])
  const models = useMemo(() => extractModels(scene), [scene])
  useEffect(
    () =>
      registerGameState('creekDetails', () => ({
        crossings: f.crossings.map((c) => ({ at: c.at.map(Math.round), top: +c.top.toFixed(2), length: +c.length.toFixed(1), width: c.width })),
        stones: f.stones.slice(0, 1).map((s) => [Math.round(s.x), Math.round(s.z)]).concat([[f.stones.length, 0]]),
        gravel: f.gravel.length,
        cattails: f.cattails.length,
        shale: f.shale.length,
        riffles: f.riffles.map((r) => ({ at: [Math.round(r.x), Math.round(r.z)], ford: r.ford, width: +r.width.toFixed(1) })),
      })),
    [f],
  )

  const gravel = useMemo(() => {
    const byKind: Placed[][] = PEBBLES.map(() => [])
    const q = new THREE.Quaternion(), e = new THREE.Euler()
    for (const g of f.gravel) {
      q.setFromEuler(e.set(0, g.rot, 0))
      byKind[g.k].push({ x: g.x, z: g.z, matrix: new THREE.Matrix4().compose(new THREE.Vector3(g.x, g.y - 0.02, g.z), q, new THREE.Vector3(g.s, g.s * 0.7, g.s)) })
    }
    return byKind
  }, [f])

  const stones = useMemo<Placed[]>(() => {
    const q = new THREE.Quaternion()
    return f.stones.map((s) => ({
      x: s.x,
      z: s.z,
      // Pebble_Round is ~0.5 m across and 0.1 m tall: scale up into flat-topped stepping stones.
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y - 0.25, s.z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rot), new THREE.Vector3(s.r * 3.6, 3.2, s.r * 3.6)),
    }))
  }, [f])

  const cattail = useMemo(() => {
    const geo = cattailGeometry()
    const leafMat = new THREE.MeshStandardMaterial({ color: '#6f8f3e', roughness: 0.85, side: THREE.DoubleSide })
    addWind(leafMat, 0.05)
    const headMat = new THREE.MeshStandardMaterial({ color: '#5a3a22', roughness: 0.95 })
    return { geo, leafMat, headMat }
  }, [])
  useEffect(() => {
    cattail.leafMat.color.set(season === 'winter' ? '#a48d5e' : season === 'fall' ? '#8f8a48' : '#6f8f3e')
  }, [season, cattail])
  const cattails = useMemo<Placed[]>(() => {
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0)
    return f.cattails.map((c) => ({ x: c.x, z: c.z, matrix: new THREE.Matrix4().compose(new THREE.Vector3(c.x, c.y, c.z), q.setFromAxisAngle(up, c.rot), new THREE.Vector3(c.s, c.s, c.s)) }))
  }, [f])

  const shaleParts = useMemo(() => {
    // Wet shale is dark brown-grey; a little moss on the exposed ledges.
    const mat = makeRockMaterial({ color: '#8c705a', moss: 0.04, scale: 1.4 })
    return [11, 23, 37, 51].map((seed) => [{ geometry: shaleGeometry(seed), material: mat }])
  }, [])
  useEffect(() => () => { for (const p of shaleParts) p[0].geometry.dispose() }, [shaleParts])
  const shale = useMemo(() => {
    const byKind: Placed[][] = [[], [], [], []]
    const q = new THREE.Quaternion(), e = new THREE.Euler()
    for (const p of f.shale) {
      q.setFromEuler(e.set(p.tiltX, p.rot, p.tiltZ, 'XYZ'))
      byKind[p.k].push({ x: p.x, z: p.z, matrix: new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.s, 0.8 + p.s * 0.25, p.s)) })
    }
    return byKind
  }, [f])

  // The kit's path-rock texture is near white; creek gravel is a warmer, darker grey-tan.
  const pebbleParts = useMemo(() => {
    const tinted = new Map<THREE.Material, THREE.Material>()
    const tint = (m: THREE.Material) => {
      let t = tinted.get(m)
      if (!t) {
        const c = (m as THREE.MeshStandardMaterial).clone()
        c.color.setRGB(0.62, 0.58, 0.5)
        tinted.set(m, (t = c))
      }
      return t
    }
    return PEBBLES.map((k) => (models.get(k)?.near ?? []).map((p) => ({ geometry: p.geometry, material: tint(p.material) })))
  }, [models])

  return (
    <group>
      <Crossings hm={hm} />
      <Riffles hm={hm} />
      {pebbleParts.map((parts, i) => (
        <NearInstances key={i} items={gravel[i]} parts={parts} radius={140} castShadow={false} />
      ))}
      {shaleParts.map((parts, i) => (
        <NearInstances key={`sh${i}`} items={shale[i]} parts={parts} radius={150} castShadow={false} />
      ))}
      <NearInstances items={stones} parts={pebbleParts[1]} radius={250} />
      <NearInstances items={cattails} parts={[{ geometry: cattail.geo.green, material: cattail.leafMat }, { geometry: cattail.geo.heads, material: cattail.headMat }]} radius={180} />
    </group>
  )
}
