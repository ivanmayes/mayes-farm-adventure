/**
 * Blender course pieces (scripts/blender/props/course.py): gate_post (1 m tall, stretched to the
 * gate height), gate_cap, gate_foot, banner (1 m wide, stretched to the gate width) and ring
 * (radius 1, scaled evenly). Loads without suspending: CourseView builds the code shapes until
 * the model arrives, then rebuilds with these.
 */
import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { modelPart } from '../scene/modelPart'

export const COURSE_URL = '/models/props/course.glb'
const FARM_PROPS_URL = '/models/props/farmprops.glb'

type Part = { geometry: THREE.BufferGeometry; material: THREE.Material }
export interface CourseParts {
  post: Part; cap: Part; foot: Part; banner: Part; ring: Part
  /** Dirt Rally: old cattle gate post (centred), 12 m board fence (centred, along z), tube gate (hinge at origin, along +z). */
  cattlePost: Part; cattleFence: Part; tubeGate: Part
  /** Race ghost on foot: feet at y 0, facing -z. */
  ghostRunner: Part
  /** farmprops.py round bale (several meshes: clone it): lying on its side, axis x, radius 0.75, bottom at y 0. */
  bale: THREE.Object3D | null
}

let parts: CourseParts | null = null
let loading: Promise<CourseParts | null> | null = null

export function loadCourseParts(): Promise<CourseParts | null> {
  if (!loading) {
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    const farm = loader.loadAsync(FARM_PROPS_URL).then((g) => g.scene).catch(() => null)
    loading = Promise.all([loader.loadAsync(COURSE_URL), farm])
      .then(([gltf, farmScene]) => {
        gltf.scene.updateMatrixWorld(true)
        farmScene?.updateMatrixWorld(true)
        const get = (n: string) => modelPart(gltf.scene, n)
        const p = {
          post: get('gate_post'), cap: get('gate_cap'), foot: get('gate_foot'), banner: get('banner'), ring: get('ring'),
          cattlePost: get('cattle_post'), cattleFence: get('cattle_fence'), tubeGate: get('tube_gate'), ghostRunner: get('ghost_runner'),
        }
        if (Object.values(p).some((x) => !x)) throw new Error('course.glb is missing a part')
        return (parts = { ...p, bale: farmScene?.getObjectByName('bale') ?? null } as CourseParts)
      })
      .catch((e) => { console.warn('course models not loaded, using the code gates', e); return null })
  }
  return loading
}

/** The Blender course pieces once loaded (null before). */
export function useCourseParts(): CourseParts | null {
  const [p, setP] = useState(parts)
  useEffect(() => { if (!p) loadCourseParts().then(setP) }, [p])
  return p
}
