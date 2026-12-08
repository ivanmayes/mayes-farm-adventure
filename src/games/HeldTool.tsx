/**
 * The slingshot or foam blaster in the right hand (scripts/blender/props/shooting.py), while a
 * game has one equipped. It sits at the hand and points where you aim (along the last aim
 * direction, levelled when not aiming); the slingshot's pouch draws back as you charge.
 */
import { useEffect, useMemo, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { aimState } from './aim'
import { playerRequests } from './playerApi'

export const SHOOTING_URL = '/models/props/shooting.glb'
let model: THREE.Object3D | null = null
let loading: Promise<THREE.Object3D | null> | null = null

export function loadShootingModels(): Promise<THREE.Object3D | null> {
  if (!loading) {
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    loading = loader.loadAsync(SHOOTING_URL)
      .then((g) => { g.scene.updateMatrixWorld(true); return (model = g.scene) })
      .catch((e) => { console.warn('shooting models not loaded', e); return null })
  }
  return loading
}

export function useShootingModels(): THREE.Object3D | null {
  const [m, setM] = useState(model)
  useEffect(() => { if (!m) loadShootingModels().then(setM) }, [m])
  return m
}

/** How far the slingshot pouch draws back at full charge, metres. */
const DRAW = 0.22

export function HeldTool() {
  const scene = useShootingModels()
  const camera = useThree((s) => s.camera)
  const parts = useMemo(() => {
    if (!scene) return null
    const make = (name: string) => {
      const src = scene.getObjectByName(name)
      if (!src) return null
      const o = src.clone(true)
      o.position.set(0, 0, 0)
      o.rotation.set(0, 0, 0)
      o.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.castShadow = true })
      o.visible = false
      return o
    }
    const sling = make('slingshot')
    const blaster = make('blaster')
    // Slingshot bands stretch from their fork tip: re-pivot each band at its tip.
    const bands: { pivot: THREE.Group; side: number }[] = []
    if (sling) {
      for (const [name, side] of [['band_l', -1], ['band_r', 1]] as const) {
        const band = sling.getObjectByName(name)
        if (!band || !band.parent) continue
        const pivot = new THREE.Group()
        pivot.position.set(side * 0.045, 0.087, 0)
        band.parent.add(pivot)
        pivot.add(band)
        band.position.sub(pivot.position)
        bands.push({ pivot, side })
      }
    }
    const pouch = sling?.getObjectByName('pouch') ?? null
    return { sling, blaster, bands, pouch, pouchZ: pouch?.position.z ?? 0 }
  }, [scene])

  const tmp = useMemo(() => ({ dir: new THREE.Vector3(), m: new THREE.Matrix4(), up: new THREE.Vector3(0, 1, 0), eye: new THREE.Vector3() }), [])

  useFrame(() => {
    if (!parts) return
    const id = aimState.tool?.id
    const show = id === 'slingshot' ? parts.sling : id === 'blaster' ? parts.blaster : null
    for (const o of [parts.sling, parts.blaster]) if (o) o.visible = o === show
    if (!show) return
    // Point along the aim; when not aiming, along where the camera looks, levelled.
    const dir = tmp.dir
    if (aimState.aiming) dir.copy(aimState.dir)
    else { camera.getWorldDirection(dir); dir.y = 0 }
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1)
    dir.normalize()
    show.position.copy(playerRequests.hand)
    // Object +z along dir, +y up: lookAt from a point behind.
    tmp.m.lookAt(tmp.eye.set(0, 0, 0), dir.clone().negate(), tmp.up)
    show.quaternion.setFromRotationMatrix(tmp.m)
    if (show === parts.sling) {
      const draw = (aimState.charging ? aimState.charge : 0) * DRAW
      if (parts.pouch) parts.pouch.position.z = parts.pouchZ - draw
      for (const b of parts.bands) b.pivot.scale.z = (0.06 + draw) / 0.06
    }
  })

  if (!parts) return null
  return (
    <>
      {parts.sling && <primitive object={parts.sling} />}
      {parts.blaster && <primitive object={parts.blaster} />}
    </>
  )
}
