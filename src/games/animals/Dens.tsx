import { useMemo } from 'react'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { placeById } from '../../world/places'
import { useModel } from '../../scene/useModel'

/** The animals' homes (scripts/blender/props/dens.py): the snake's rocks are drawn by the Egg Raid scene. */
export const DENS_URL = '/models/props/dens.glb'

/** Each den's model, its place, and where its opening looks (the game's start ring, offset from the den). */
const DENS: { part: string; place: string; face: [number, number] }[] = [
  { part: 'fox_den', place: 'fox-den', face: [4, 4] },
  { part: 'eagle_nest', place: 'eagle-nest', face: [4, -4] },
  { part: 'bear_den', place: 'bear-den', face: [6, -8] },
]

/** Sits a den on the lowest ground under its footprint, so no edge floats on a slope. */
function groundUnder(hm: Heightmap, x: number, z: number, r: number) {
  let y = sampleHeight(hm, x, z)
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2
    y = Math.min(y, sampleHeight(hm, x + Math.sin(a) * r, z + Math.cos(a) * r))
  }
  return y
}

export function Dens({ hm }: { hm: Heightmap }) {
  const kit = useModel(DENS_URL)
  const group = useMemo(() => {
    const g = new THREE.Group()
    if (!kit) return g
    for (const d of DENS) {
      const src = kit.getObjectByName(d.part)
      const at = placeById(d.place)?.at
      if (!src || !at) continue
      const o = src.clone()
      o.position.set(at[0], groundUnder(hm, at[0], at[1], 1.2) - 0.04, at[1])
      o.rotation.set(0, Math.atan2(d.face[0], d.face[1]), 0) // +z (the opening) toward the start ring
      o.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.castShadow = c.receiveShadow = true })
      g.add(o)
    }
    return g
  }, [hm, kit])
  return <primitive object={group} />
}
