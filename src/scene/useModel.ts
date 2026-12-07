/**
 * Non-suspending glTF loading for the Blender props: the scene once loaded (null before, and on
 * failure). Callers draw their code shapes until it arrives, then swap. One load per URL.
 */
import { useEffect, useState } from 'react'
import type * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

const scenes = new Map<string, THREE.Object3D | null>()
const loads = new Map<string, Promise<THREE.Object3D | null>>()

export function loadModel(url: string): Promise<THREE.Object3D | null> {
  let p = loads.get(url)
  if (!p) {
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    p = loader.loadAsync(url)
      .then((g) => { g.scene.updateMatrixWorld(true); scenes.set(url, g.scene); return g.scene })
      .catch((e) => { console.warn(`${url} not loaded, keeping the code shapes`, e); scenes.set(url, null); return null })
    loads.set(url, p)
  }
  return p
}

export function useModel(url: string): THREE.Object3D | null {
  const [m, setM] = useState<THREE.Object3D | null>(scenes.get(url) ?? null)
  useEffect(() => {
    let live = true
    if (!m) loadModel(url).then((s) => { if (live) setM(s) })
    return () => { live = false }
  }, [m, url])
  return m
}
