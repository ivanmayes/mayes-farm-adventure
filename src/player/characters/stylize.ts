import * as THREE from 'three'
import { ATTIRE_GLSL_BODY, ATTIRE_GLSL_HEAD, attireUniforms } from './attire'
import { bodyOf } from './body'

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
const BLACK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
BLACK.needsUpdate = true
/** Clock for the rainbow outfit (seconds); the wind clock would stop in menus. */
export const OUTFIT_TIME = { value: 0 }

export function toonify(model: THREE.Object3D, { lift = 0.14, rim = 0.55 } = {}) {
  // Measure the body now, in its rest pose: the clothes shader needs each vertex's place on the body.
  const body = bodyOf(model)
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
      // Outfit recolouring (see outfit.ts): off until setOutfit() gives the material a mask and colours.
      const outfit = { uOutfitMask: { value: BLACK }, uOutfitOn: { value: 0 }, uShirt: { value: new THREE.Color() }, uPants: { value: new THREE.Color() }, uShoes: { value: new THREE.Color() }, uRainbow: { value: 0 }, uOutfitTime: OUTFIT_TIME }
      c.userData.outfit = outfit
      // Mix-and-match clothes (attire.ts): only the body mesh, and only if it could be measured.
      const dress = mesh.name === 'Kid' && !!body && !!mesh.geometry.getAttribute('aBody') && !!c.map
      const attire = dress ? attireUniforms() : null
      if (attire) { c.userData.attire = attire; c.defines = { ...(c.defines ?? {}), ATTIRE: '' } }
      c.onBeforeCompile = (shader) => {
        shader.uniforms.uRim = { value: rim }
        Object.assign(shader.uniforms, outfit, attire ?? {})
        if (attire) shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec3 aBody; varying vec3 vBody;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBody = aBody;')
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform float uRim;
            uniform sampler2D uOutfitMask; uniform float uOutfitOn; uniform vec3 uShirt; uniform vec3 uPants; uniform vec3 uShoes; uniform float uRainbow; uniform float uOutfitTime;
            vec3 outfitCol = vec3(0.0); float outfitMix = 0.0;
            #ifdef ATTIRE
            ${ATTIRE_GLSL_HEAD}
            #endif`)
          .replace('#include <map_fragment>', `#include <map_fragment>
            #ifdef USE_MAP
            if (uOutfitOn > 0.5) {
              vec3 om = texture2D(uOutfitMask, vMapUv).rgb;
              vec3 shirt = uShirt;
              if (uRainbow > 0.5) {
                // stripes of colour that drift slowly up the shirt
                float h = fract(vMapUv.y * 6.0 + vMapUv.x * 2.0 - uOutfitTime * 0.12);
                shirt = clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
                shirt = shirt * shirt * 0.85 + 0.05;
              }
              float m = max(om.r, max(om.g, om.b));
              if (m > 0.02) {
                outfitCol = (om.r >= m ? shirt : om.g >= m ? uPants : uShoes) * pow(m / 0.75, 2.2);
                outfitMix = 1.0;
                diffuseColor.rgb = outfitCol;
              }
            }
            #ifdef ATTIRE
            ${ATTIRE_GLSL_BODY}
            #endif
            #endif`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            if (outfitMix > 0.5) totalEmissiveRadiance = outfitCol * emissive;`)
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
      c.customProgramCacheKey = () => (attire ? 'toon-rim-attire' : 'toon-rim')
      return c
    })
    mesh.material = mats.length === 1 ? mats[0] : mats
  })
}
