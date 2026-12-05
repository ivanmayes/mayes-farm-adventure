import * as THREE from 'three'

/**
 * Painted-cartoon look for family characters: fully matte, and the texture also glows a little so the
 * shaded side keeps its colour instead of going muddy under trees or at dusk. No shader patching, so it
 * works unchanged on the WebGPU renderer.
 */
export function stylize(model: THREE.Object3D, lift = 0.32) {
  model.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
      const c = (m as THREE.MeshStandardMaterial).clone()
      c.metalness = 0
      c.roughness = 1
      c.envMapIntensity = 0.4
      if (c.map) {
        c.emissiveMap = c.map
        c.emissive = new THREE.Color(lift, lift, lift)
      }
      return c
    })
    mesh.material = mats.length === 1 ? mats[0] : mats
  })
}
