import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { W, sky } from '../world/sky'
import { WIND_UNIFORMS } from '../world/wind'

/**
 * Clouds, stars and the moon, painted on one sphere around the camera (one draw call),
 * in front of the scattering sky and behind everything else.
 *
 *   clouds  a sheet of noise on a high flat ceiling, drifting with the wind; uCover thins or
 *           thickens it, uOvercast closes it into a flat grey lid down to the horizon
 *   stars   hashed points on the sphere, only where the sky is clear and dark
 *   moon    a soft disc where the night shadow light comes from
 */

const RADIUS = 3800 // inside the camera's far plane (4000)

const vertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * p;
  }
`

const fragment = /* glsl */ `
  uniform float uTime;
  uniform float uCover;
  uniform float uOvercast;
  uniform float uStars;
  uniform float uNight;
  uniform float uDark;
  uniform float uFog;
  uniform float uFlash;
  uniform vec2 uDrift;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform vec3 uSunCol;
  uniform vec3 uLit;
  uniform vec3 uShade;
  uniform vec3 uHorizon;
  varying vec3 vDir;

  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float h31(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return s;
  }

  void main() {
    vec3 d = normalize(vDir);
    float up = d.y;
    if (up < -0.08) discard;
    float h = max(up, 0.035);
    // Project onto a flat cloud ceiling: shapes crowd together towards the horizon.
    vec2 p = d.xz / h * 0.55 + uDrift;
    float n = fbm(p * 0.8);
    float edge = 1.0 - uCover;
    float c = smoothstep(edge - 0.08, edge + 0.22, n + (uOvercast * 0.25));
    float thick = smoothstep(edge, edge + 0.45, n);
    float horizon = 1.0 - smoothstep(0.0, 0.22, up);
    // Overcast: a flat grey lid all the way down.
    float a = max(c * (1.0 - horizon * 0.65), uOvercast * mix(0.85, 1.0, horizon));
    a = mix(a, max(a, uOvercast), horizon);

    // Cloud colour: lit tops towards the sun, grey bellies when thick.
    float toSun = max(dot(d, uSunDir), 0.0);
    vec3 col = mix(uLit, uShade, thick * (0.4 + 0.6 * uOvercast));
    col += uSunCol * (pow(toSun, 6.0) * 0.45 + pow(toSun, 40.0) * 0.6) * (1.0 - uOvercast) * c;
    col = mix(col, uHorizon, horizon * 0.7);
    col += vec3(0.75, 0.8, 1.0) * uFlash * (0.5 + 0.5 * thick);

    // Stars and moon behind the cloud.
    // Night: a deep blue sky (the scattering sky underneath goes a flat grey after dusk).
    vec3 back = mix(vec3(0.012, 0.022, 0.055), vec3(0.05, 0.07, 0.12), horizon) ;
    float backA = uDark;
    back *= uDark;
    if (uStars > 0.01) {
      vec3 g = d * 260.0;
      vec3 cell = floor(g);
      float r = h31(cell);
      if (r > 0.985) {
        vec3 centre = cell + 0.5 + (vec3(h31(cell + 1.3), h31(cell + 2.7), h31(cell + 4.1)) - 0.5) * 0.6;
        float dist = length(g - centre);
        float tw = 0.75 + 0.25 * sin(uTime * (1.5 + r * 20.0) + r * 100.0);
        float star = (1.0 - smoothstep(0.08, 0.3, dist)) * (0.35 + 0.65 * (r - 0.985) / 0.015) * tw;
        back += vec3(0.9, 0.93, 1.0) * star * 2.2 * uStars * (1.0 - horizon * 0.8);
        backA = max(backA, star);
      }
      // A faint band of the Milky Way.
      float band = exp(-pow(dot(d, normalize(vec3(0.35, 0.25, 0.9))) * 4.0, 2.0)) * fbm(d.xz * 6.0 + d.y * 3.0);
      back += vec3(0.55, 0.6, 0.75) * band * 0.12 * uStars * (1.0 - horizon * 0.8);
    }
    if (uNight > 0.01) {
      float m = dot(d, uMoonDir);
      float disc = smoothstep(0.99955, 0.99975, m);
      float glow = pow(max(m, 0.0), 300.0) * 0.35 + pow(max(m, 0.0), 30.0) * 0.08;
      // Grey maria on the face.
      float face = 0.82 + 0.18 * vnoise((d.xz - uMoonDir.xz) * 900.0);
      vec3 moon = vec3(0.95, 0.95, 0.88) * (disc * face + glow) * uNight;
      back += moon * (1.0 - a * 0.85);
      backA = max(backA, (disc + glow) * uNight);
      // Moonlit cloud edges.
      col += vec3(0.5, 0.55, 0.7) * glow * 2.0 * c;
    }
    vec3 outC = mix(back, col, a);
    float outA = max(a, backA);
    // Fog: the sky goes the colour of the fog, nearly flat.
    float fogA = uFog * mix(0.75, 1.0, horizon);
    outC = mix(outC, uHorizon, fogA);
    outA = max(outA, fogA);
    gl_FragColor = vec4(outC, clamp(outA, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function SkyDome() {
  const mesh = useRef<THREE.Mesh>(null)
  const { geometry, material } = useMemo(() => {
    const geometry = new THREE.SphereGeometry(RADIUS, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.56)
    const material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uCover: { value: 0.3 },
        uOvercast: { value: 0 },
        uStars: { value: 0 },
        uNight: { value: 0 },
        uDark: { value: 0 },
        uFog: { value: 0 },
        uFlash: { value: 0 },
        uDrift: { value: new THREE.Vector2() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uMoonDir: { value: new THREE.Vector3(-0.3, 0.75, -0.55).normalize() },
        uSunCol: { value: new THREE.Color() },
        uLit: { value: new THREE.Color() },
        uShade: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
      },
    })
    return { geometry, material }
  }, [])
  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])

  useFrame(({ camera }, dt) => {
    const L = sky()
    const u = material.uniforms
    u.uTime.value += Math.min(dt, 0.1)
    // Clouds ride the wind, high up, so they move slower than the gusts.
    const wd = WIND_UNIFORMS.uWindDir.value, ws = WIND_UNIFORMS.uWindStrength.value
    u.uDrift.value.x -= wd.x * (0.002 + 0.004 * ws) * Math.min(dt, 0.1)
    u.uDrift.value.y -= wd.y * (0.002 + 0.004 * ws) * Math.min(dt, 0.1)
    u.uCover.value = W.cloud
    u.uOvercast.value = W.overcast
    u.uStars.value = L.stars
    u.uNight.value = L.night * (1 - W.overcast * 0.9)
    u.uDark.value = Math.max(0, Math.min(1, (L.night - 0.25) / 0.6)) * (1 - W.lift * 0.6)
    u.uFlash.value = W.flash
    u.uFog.value = W.fog * W.fog
    u.uSunDir.value.copy(L.skyDir)
    u.uSunCol.value.copy(L.sunColor).multiplyScalar(1 - L.night)
    // Day: white tops, blue-grey bellies; dusk: warm; night: dark slate.
    const day = 1 - L.night
    u.uLit.value.setRGB(1, 1, 1).lerp(L.sunColor, 0.35).multiplyScalar(0.12 + 0.95 * day * (1 - 0.45 * W.overcast) * (1 - 0.3 * W.rain))
    u.uShade.value.copy(L.skyColor).multiplyScalar(0.55 + 0.2 * day).lerp(L.fog, 0.3)
    u.uHorizon.value.copy(L.fog)
    mesh.current?.position.copy(camera.position)
  })

  return <mesh ref={mesh} geometry={geometry} material={material} frustumCulled={false} renderOrder={-10} />
}
