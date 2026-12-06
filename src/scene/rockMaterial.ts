import * as THREE from 'three'

/**
 * Stone for the kit rocks (bluff outcrops, talus, woods rock piles and walls).
 * The kit shapes are low-poly and were drawn as flat grey; this keeps their chiselled
 * facets but lays the scanned rock photo over them in world space (triplanar, so no
 * UVs are needed and instances never stretch it), adds its bumps to the lighting,
 * pale lichen spots and moss on the upward faces. Per-instance colours still tint it.
 */
const ROCK_MEAN = new THREE.Vector3(0.24, 0.2061, 0.0502)

let textures: { color: THREE.Texture; normal: THREE.Texture } | null = null
function rockTextures() {
  if (textures) return textures
  const loader = new THREE.TextureLoader()
  const base = import.meta.env.BASE_URL
  const load = (kind: 'color' | 'normal') => {
    const t = loader.load(`${base}textures/rock_${kind}.jpg`)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    t.colorSpace = kind === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace
    return t
  }
  return (textures = { color: load('color'), normal: load('normal') })
}

export interface RockLook {
  /** Base stone colour (multiplied by per-instance colours when set). */
  color?: THREE.ColorRepresentation
  /** 0..1: how much of the upward faces grows moss. */
  moss?: number
  /** Metres per texture repeat. */
  scale?: number
}

export function makeRockMaterial({ color = '#ffffff', moss = 0.5, scale = 2.2 }: RockLook = {}) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0, flatShading: true })
  const tex = rockTextures()
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rockCol = { value: tex.color }
    shader.uniforms.rockNrm = { value: tex.normal }
    shader.uniforms.rockMean = { value: ROCK_MEAN }
    shader.uniforms.rockScale = { value: 1 / scale }
    shader.uniforms.mossAmount = { value: moss }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        {
          vec4 rw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            rw = instanceMatrix * rw;
          #endif
          vRockPos = (modelMatrix * rw).xyz;
        }`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRockPos;
        uniform sampler2D rockCol;
        uniform sampler2D rockNrm;
        uniform vec3 rockMean;
        uniform float rockScale;
        uniform float mossAmount;
        float rh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float rn3(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          vec3 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(rh(i), rh(i + vec3(1, 0, 0)), u.x), mix(rh(i + vec3(0, 1, 0)), rh(i + vec3(1, 1, 0)), u.x), u.y),
                     mix(mix(rh(i + vec3(0, 0, 1)), rh(i + vec3(1, 0, 1)), u.x), mix(rh(i + vec3(0, 1, 1)), rh(i + vec3(1, 1, 1)), u.x), u.y), u.z);
        }
        vec3 rockW(vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z); }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // The facet's own world normal (the rocks are flat-shaded), facing the camera.
        vec3 rockN = normalize(cross(dFdx(vRockPos), dFdy(vRockPos)));
        if (dot(rockN, cameraPosition - vRockPos) < 0.0) rockN = -rockN;
        vec3 rw3 = rockW(rockN);
        float rockMoss = 0.0;
        {
          vec3 p = vRockPos * rockScale;
          vec3 c = texture2D(rockCol, p.zy).rgb * rw3.x + texture2D(rockCol, p.xz + 0.31).rgb * rw3.y + texture2D(rockCol, p.xy + 0.57).rgb * rw3.z;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722)) / dot(rockMean, vec3(0.2126, 0.7152, 0.0722));
          // Brightness detail only: the scan is mossy green, Ozark limestone is grey.
          vec3 stone = vec3(clamp(l, 0.35, 1.9));
          // Big soft blotches of weathering, and pale lichen spots.
          stone *= 0.82 + 0.3 * rn3(vRockPos * 0.7);
          float lichen = smoothstep(0.78, 0.84, rn3(vRockPos * 5.0)) * 0.35;
          diffuseColor.rgb = diffuseColor.rgb * stone + lichen * vec3(0.55, 0.57, 0.45);
          // Moss on the tops, ragged.
          float up = rockN.y + (rn3(vRockPos * 1.3) - 0.5) * 0.6 + (rn3(vRockPos * 6.0) - 0.5) * 0.2;
          rockMoss = smoothstep(0.45, 0.75, up) * mossAmount;
          vec3 mossCol = mix(vec3(0.09, 0.13, 0.03), vec3(0.2, 0.25, 0.06), rn3(vRockPos * 3.0)) * (0.7 + 0.5 * l);
          diffuseColor.rgb = mix(diffuseColor.rgb, mossCol, rockMoss);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 p = vRockPos * rockScale;
          vec3 nx = texture2D(rockNrm, p.zy).xyz * 2.0 - 1.0;
          vec3 ny = texture2D(rockNrm, p.xz + 0.31).xyz * 2.0 - 1.0;
          vec3 nz = texture2D(rockNrm, p.xy + 0.57).xyz * 2.0 - 1.0;
          vec3 d = vec3(0.0, nx.y, nx.x) * rw3.x + vec3(ny.x, 0.0, ny.y) * rw3.y + vec3(nz.x, nz.y, 0.0) * rw3.z;
          normal = normalize(normal + (viewMatrix * vec4(d, 0.0)).xyz * mix(1.1, 0.4, rockMoss));
        }`,
      )
  }
  mat.customProgramCacheKey = () => `rock-${moss}-${scale}`
  return mat
}
