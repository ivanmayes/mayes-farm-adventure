import { useEffect, useMemo } from 'react'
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
      {pebbleParts.map((parts, i) => (
        <NearInstances key={i} items={gravel[i]} parts={parts} radius={140} castShadow={false} />
      ))}
      <NearInstances items={stones} parts={pebbleParts[1]} radius={250} />
      <NearInstances items={cattails} parts={[{ geometry: cattail.geo.green, material: cattail.leafMat }, { geometry: cattail.geo.heads, material: cattail.headMat }]} radius={180} />
    </group>
  )
}
