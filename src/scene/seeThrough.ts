/**
 * A see-through hole in the trees between the camera and something you need to
 * see (the drone, flying low through the woods). Tree leaf and bark materials
 * drop their pixels inside a capsule from the camera to just short of the
 * target, with a dithered edge, so the drone shows through the canopy while the
 * woods around it stay solid. Radius 0 (the default) turns it off.
 *
 *   patchSeeThrough(material)   once per tree material (Forest.tsx)
 *   seeThrough.from / .to / .radius   each frame, by whoever owns the camera
 */
import * as THREE from 'three'

export const seeThrough = {
  from: { value: new THREE.Vector3() },
  to: { value: new THREE.Vector3() },
  radius: { value: 0 },
  /** Tree shader programs compiled with the hole in them (tests check the patch really took). */
  compiled: 0,
}

const patched = new WeakSet<THREE.Material>()

/**
 * Adds the cutout to a material, on top of whatever shader patch it already has
 * (the leaves already sway in the wind): the old onBeforeCompile runs first,
 * and the program cache key gets a suffix so patched and plain copies never
 * share a compiled program.
 */
export function patchSeeThrough(mat: THREE.Material) {
  if (patched.has(mat)) return
  patched.add(mat)
  const before = mat.onBeforeCompile.bind(mat)
  const key = mat.customProgramCacheKey.bind(mat)
  mat.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer)
    shader.uniforms.uSeeFrom = seeThrough.from
    shader.uniforms.uSeeTo = seeThrough.to
    shader.uniforms.uSeeRadius = seeThrough.radius
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeeWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec4 seeW = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            seeW = instanceMatrix * seeW;
          #endif
          vSeeWorld = (modelMatrix * seeW).xyz;
        }`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeeWorld;\nuniform vec3 uSeeFrom;\nuniform vec3 uSeeTo;\nuniform float uSeeRadius;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (uSeeRadius > 0.0) {
          vec3 ab = uSeeTo - uSeeFrom;
          float t = clamp(dot(vSeeWorld - uSeeFrom, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
          float d = length(vSeeWorld - (uSeeFrom + ab * t));
          // Narrow at the camera, full width near the target, fading over the outer third.
          float r = uSeeRadius * (0.45 + 0.55 * t);
          float edge = (r - d) / (r * 0.35);
          float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (edge > noise) discard;
        }`,
      )
    if (shader.fragmentShader.includes('uSeeRadius > 0.0') && shader.vertexShader.includes('vSeeWorld =')) seeThrough.compiled++
  }
  mat.customProgramCacheKey = () => `${key()}-seethrough`
  mat.needsUpdate = true
}
