import { useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { useTime } from '../world/time'

/**
 * The lodge house (layout id 'house'), modelled at real size in Blender:
 * scripts/blender/buildings/lodge.py -> public/models/buildings/lodge.glb (`npm run models:buildings`).
 * Its collision boxes come from the same script (world/lodgeColliders.json, physics/colliders.ts).
 *
 * The model has three parts: `shell` (log walls, roofs, trim), `interior` (room linings, floors,
 * furniture), `glass`, and `xmas` (the tree, shown in winter). Interior materials are named in_*:
 * the sun can't reach inside, so they get a little self-light (times their own colour) so the
 * rooms read as lit, and the lamps, fire, TV and tree lights glow.
 */
export const LODGE_URL = `${import.meta.env.BASE_URL}models/buildings/lodge.glb`
useGLTF.preload(LODGE_URL)

/** Room fill: self-light as a fraction of each interior surface's own colour. */
const FILL = 0.3
const GLOW: Record<string, number> = { in_lights: 2.4, in_fire: 3, in_lamp: 1.8, in_screen: 0.9, in_gblock: 0.7, in_mirror: 0.5 }

/** A copy of `src` that glows at k times its own lit colour (texture x vertex colour). */
export function withGlow(src: THREE.MeshStandardMaterial, k: number) {
  const m = src.clone()
  m.emissive.setScalar(k)
  m.onBeforeCompile = (sh) => {
    // Emission times the lit surface colour (texture x vertex colour), not a flat colour.
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= diffuseColor.rgb;',
    )
  }
  m.customProgramCacheKey = () => 'lodge-glow'
  return m
}

export function LodgeHouse() {
  const { scene } = useGLTF(LODGE_URL)
  const season = useTime((s) => s.season)
  const model = useMemo(() => {
    const root = scene.clone(true)
    const made = new Map<THREE.Material, THREE.Material>()
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const src = mesh.material as THREE.MeshStandardMaterial
      const name = src.name ?? ''
      const group = mesh.parent?.name ?? ''
      mesh.castShadow = group === 'shell'
      mesh.receiveShadow = group !== 'glass'
      if (!made.has(src)) {
        let m: THREE.Material = src
        if (name.startsWith('in_')) m = withGlow(src, GLOW[name] ?? FILL)
        if (name === 'glass' || name === 'in_net') {
          const g = src.clone()
          g.transparent = true
          g.depthWrite = false
          m = g
        }
        made.set(src, m)
      }
      mesh.material = made.get(src)!
    })
    return root
  }, [scene])
  const tree = useMemo(() => model.getObjectByName('xmas'), [model])
  if (tree) tree.visible = season === 'winter'
  return <primitive object={model} />
}
