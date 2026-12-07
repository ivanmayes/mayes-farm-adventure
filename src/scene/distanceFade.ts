import * as THREE from 'three'

/**
 * Soft fade in / out with distance for instanced things (plants, rocks, logs, tree levels of
 * detail), so they dissolve in as you approach instead of popping in at the edge of their ring.
 *
 * It is a dithered fade: each pixel of an instance is kept or dropped against a screen-space
 * noise threshold, by how far the instance's origin is from the camera. That works with
 * opaque and cut-out materials alike, needs no sorting, and two levels of detail fading
 * across each other with `near` and `far` bands over the same distances fill exactly the
 * pixels the other leaves out (no gap, no double draw).
 *
 * The bands ride on a per-instance attribute (`instFade`), so one material can be shared by
 * meshes with different rings: call `fadeGeometry` for each mesh's geometry, and
 * `patchDistanceFade` once for the material. A mesh without the attribute draws as before.
 */

export interface FadeBands {
  /** Fade out between these distances (fully drawn before [0], gone after [1]). */
  far?: [number, number]
  /** Fade in between these distances (gone before [0], fully drawn after [1]). */
  near?: [number, number]
}

const patched = new WeakSet<THREE.Material>()

/** Adds the dithered distance fade to a material, on top of any shader patch it already has. */
export function patchDistanceFade(mat: THREE.Material) {
  if (patched.has(mat)) return
  patched.add(mat)
  const before = mat.onBeforeCompile.bind(mat)
  const key = mat.customProgramCacheKey.bind(mat)
  mat.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 instFade;\nvarying vec2 vDistFade;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vDistFade = vec2(1.0);
          // x, y: far fade band; z, w: near fade band. y == 0 means no fade (attribute missing).
          if (instFade.y > 0.0) {
            #ifdef USE_INSTANCING
              vec3 fo = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
            #else
              vec3 fo = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            #endif
            float fd = length(fo - cameraPosition);
            vDistFade.x = 1.0 - smoothstep(instFade.x, instFade.y, fd);
            vDistFade.y = instFade.w > instFade.z ? smoothstep(instFade.z, instFade.w, fd) : 1.0;
          }
        }`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDistFade;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (vDistFade.x < 0.999 || vDistFade.y < 0.999) {
          float fn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          // Fading out keeps pixels above the noise; fading in keeps the complementary set.
          if (vDistFade.x <= fn || vDistFade.y <= 1.0 - fn) discard;
        }`,
      )
  }
  mat.customProgramCacheKey = () => `${key()}-distfade`
}

/**
 * A geometry for one instanced mesh: shares every attribute and the index with `base`, and
 * adds the fade bands for `count` instances. Disposing it frees the shared buffers on the GPU
 * too; three.js uploads them again the next time another mesh draws them.
 */
export function fadeGeometry(base: THREE.BufferGeometry, count: number, bands: FadeBands): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  for (const [name, attr] of Object.entries(base.attributes)) g.setAttribute(name, attr)
  for (const [name, list] of Object.entries(base.morphAttributes)) g.morphAttributes[name] = list
  if (base.index) g.setIndex(base.index)
  for (const gr of base.groups) g.addGroup(gr.start, gr.count, gr.materialIndex)
  g.boundingBox = base.boundingBox
  g.boundingSphere = base.boundingSphere
  const far = bands.far ?? [1e7, 1e7 + 1]
  const near = bands.near ?? [0, 0]
  const arr = new Float32Array(Math.max(1, count) * 4)
  for (let i = 0; i < arr.length; i += 4) { arr[i] = far[0]; arr[i + 1] = far[1]; arr[i + 2] = near[0]; arr[i + 3] = near[1] }
  g.setAttribute('instFade', new THREE.InstancedBufferAttribute(arr, 4))
  return g
}
