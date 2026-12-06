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

/**
 * Cartoon-kid look (`toon: true` in the registry): matte, the shaded side keeps some of its colour, and a
 * soft rim light around the silhouette so the character reads against grass and trees. The rim is a small
 * patch to the standard material's fragment shader (WebGL only; on other renderers the patch is not applied
 * and the character just renders matte).
 */
export function toonify(model: THREE.Object3D, { lift = 0.14, rim = 0.55 } = {}) {
  model.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
      const c = (m as THREE.MeshStandardMaterial).clone()
      c.metalness = 0
      c.roughness = 0.82
      c.envMapIntensity = 0.5
      if (c.map) {
        c.emissiveMap = c.map
        c.emissive = new THREE.Color(lift, lift, lift)
      }
      c.onBeforeCompile = (shader) => {
        shader.uniforms.uRim = { value: rim }
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uRim;')
          .replace(
            '#include <opaque_fragment>',
            `{
              float fres = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 2.6);
              // stronger towards the sky, so it reads as light from above rather than a glow
              float up = 0.55 + 0.45 * saturate(normalize((vec4(normal, 0.0) * viewMatrix).xyz).y * 0.5 + 0.5);
              outgoingLight += (diffuseColor.rgb * 0.9 + vec3(0.10, 0.095, 0.08)) * fres * up * uRim;
            }
            #include <opaque_fragment>`,
          )
      }
      c.customProgramCacheKey = () => 'toon-rim'
      return c
    })
    mesh.material = mats.length === 1 ? mats[0] : mats
  })
}
