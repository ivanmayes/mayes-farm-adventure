import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { sampleHeight, type Heightmap } from '../terrain/heightmap'
import { getWater, type CreekWater } from '../world/water'
import { player } from '../player/motor'
import { world } from '../world/store'
import { registerGameState, TEST_MODE } from '../debug/testHooks'
import { fx } from '../games/fx'
import { RIPPLE_GLSL, RippleSim, rippleUniforms } from './waterRipples'

/** Shared water material with a slow ripple so it doesn't look like glass. */
function useWaterMaterial(color: string, opacity = 0.85) {
  return useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.12,
      metalness: 0.35,
      transparent: true,
      opacity,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
    const uniforms = { uTime: { value: 0 } }
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime
      shader.uniforms.uRipple = rippleUniforms.uRipple
      shader.uniforms.uRippleArea = rippleUniforms.uRippleArea
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vWorldPos;\n${RIPPLE_GLSL}`)
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          vec2 p = vWorldPos.xz;
          float rx = sin(p.x * 0.9 + uTime * 1.3) * 0.5 + sin(p.x * 2.3 - p.y * 1.7 + uTime * 2.1) * 0.3;
          float rz = sin(p.y * 1.1 - uTime * 1.1) * 0.5 + sin(p.y * 2.7 + p.x * 1.3 + uTime * 1.7) * 0.3;
          normal = normalize(normal + vec3(rx, 0.0, rz) * 0.08);
          vec2 rs = rippleSlope(vWorldPos.xz) * 4.0;
          normal = normalize(normal - (viewMatrix * vec4(rs.x, 0.0, rs.y, 0.0)).xyz);`,
        )
    }
    return { mat, uniforms }
  }, [color, opacity])
}

/**
 * A sheet of water following one creek (levels come from world/water.ts). It is drawn wider than
 * the water and the banks clip it: each vertex carries the water depth over the (carved) ground,
 * so the shader fades the shore out where the depth runs to zero, wherever that falls. The other
 * attributes give the shader the channel's own frame, so the ripples follow the creek round its
 * bends: along (metres downstream) and across (metres from the centre line, and -1..1 edge to
 * edge), the flow direction, how fast the water runs there (faster down the steeper stretches)
 * and the fade at the creek's head.
 */
const EDGE_OVERLAP = 1.25
const ACROSS = 9
function creekGeometry(hm: Heightmap, creek: CreekWater) {
  const pts = creek.points
  const positions: number[] = [], across: number[] = [], acrossM: number[] = [], along: number[] = [], fade: number[] = []
  const flow: number[] = [], depth: number[] = [], speed: number[] = []
  const index: number[] = []
  // Arc length, then a speed from the water's fall per metre, smoothed over a few points.
  const dist = [0]
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const fall = pts.map((_, i) => {
    const a = Math.max(0, i - 3), b = Math.min(pts.length - 1, i + 3)
    return b > a ? Math.max(0, (creek.levels[a] - creek.levels[b]) / Math.max(1, dist[b] - dist[a])) : 0
  })
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    let dx = next[0] - prev[0], dz = next[1] - prev[1]
    const len = Math.hypot(dx, dz) || 1
    dx /= len; dz /= len
    const hw = creek.halfWidths[i] * EDGE_OVERLAP
    const [x, z] = pts[i]
    const level = creek.levels[i]
    const v = Math.min(1.6, 0.3 + fall[i] * 12)
    for (let k = 0; k < ACROSS; k++) {
      const s = (k / (ACROSS - 1)) * 2 - 1
      const px = x + dz * hw * s, pz = z - dx * hw * s
      positions.push(px, level, pz)
      depth.push(level - sampleHeight(hm, px, pz))
      across.push(s)
      acrossM.push(hw * s)
      along.push(dist[i])
      fade.push(creek.fade[i])
      flow.push(dx, dz)
      speed.push(v)
    }
    if (i > 0) {
      const a = (i - 1) * ACROSS
      for (let k = 0; k < ACROSS - 1; k++) index.push(a + k, a + k + ACROSS, a + k + 1, a + k + 1, a + k + ACROSS, a + k + ACROSS + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1))
  geo.setAttribute('aAcrossM', new THREE.Float32BufferAttribute(acrossM, 1))
  geo.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1))
  geo.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 1))
  geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2))
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1))
  geo.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speed, 1))
  geo.setIndex(index)
  // Water always faces up, whatever the winding.
  const normals = new Float32Array(positions.length)
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geo.computeBoundingSphere()
  return geo
}

/**
 * A tiling ripple texture made once at start-up: normal slopes in RG, height in A, from a few dozen
 * random waves with whole-number wavelengths across the tile, so it repeats seamlessly. Mipmapped,
 * so far water doesn't shimmer into stripes the way per-pixel noise did.
 */
let detailTex: THREE.DataTexture | null = null
function rippleDetail() {
  if (detailTex) return detailTex
  const N = 256
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const waves: [number, number, number, number][] = []
  for (let i = 0; i < 28; i++) {
    const k = 2 + Math.floor(rnd() * 14)
    const ang = rnd() * Math.PI * 2
    // Stretched across the flow a bit: current-driven ripples are longer sideways.
    const kx = Math.round(Math.cos(ang) * k * 0.7), ky = Math.round(Math.sin(ang) * k)
    if (!kx && !ky) continue
    waves.push([kx, ky, rnd() * Math.PI * 2, 1 / Math.hypot(kx, ky)])
  }
  const h = new Float32Array(N * N)
  let lo = Infinity, hi = -Infinity
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0
      for (const [kx, ky, ph, a] of waves) v += a * Math.sin(((kx * x + ky * y) / N) * Math.PI * 2 + ph)
      // Sharpen the crests a little, like real ripples.
      v = Math.sign(v) * Math.pow(Math.abs(v), 0.8)
      h[y * N + x] = v
      lo = Math.min(lo, v); hi = Math.max(hi, v)
    }
  }
  const data = new Uint8Array(N * N * 4)
  const at = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)]
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const sx = (at(x + 1, y) - at(x - 1, y)) * 6, sy = (at(x, y + 1) - at(x, y - 1)) * 6
      const o = (y * N + x) * 4
      data[o] = Math.max(0, Math.min(255, Math.round(128 + sx * 127)))
      data[o + 1] = Math.max(0, Math.min(255, Math.round(128 + sy * 127)))
      data[o + 2] = 0
      data[o + 3] = Math.round(((at(x, y) - lo) / (hi - lo)) * 255)
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 4
  tex.needsUpdate = true
  return (detailTex = tex)
}

/**
 * Moving creek water, all in the shader:
 * - ripples that flow down the channel and round its bends (a flow-map style two-phase scroll of
 *   the ripple texture in the channel's own along/across frame), quicker mid-stream and down the
 *   steep stretches,
 * - colour by depth: clear tea-brown over the shallows, deep green in the pools,
 * - a soft shore that fades out where the depth runs to nothing, with a fringe of foam, and
 *   white flecks where the water runs fast,
 * - the rings from the ripple simulation around the player (waterRipples.ts).
 */
function useCreekMaterial() {
  return useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.14,
      metalness: 0.1,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
    const uniforms = { uTime: { value: 0 }, uDetail: { value: rippleDetail() } }
    mat.customProgramCacheKey = () => 'creek-water-2'
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime
      shader.uniforms.uDetail = uniforms.uDetail
      shader.uniforms.uRipple = rippleUniforms.uRipple
      shader.uniforms.uRippleArea = rippleUniforms.uRippleArea
      const vary = 'varying float vDepth; varying float vAcross; varying float vAcrossM; varying float vAlong; varying float vFade; varying float vSpeed; varying vec2 vFlow; varying vec3 vWorldPos;'
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aAcross; attribute float aAcrossM; attribute float aAlong; attribute float aFade; attribute vec2 aFlow; attribute float aDepth; attribute float aSpeed;
          ${vary}`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vDepth = aDepth; vAcross = aAcross; vAcrossM = aAcrossM; vAlong = aAlong; vFade = aFade; vFlow = aFlow; vSpeed = aSpeed;
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform sampler2D uDetail;
          ${vary}
          ${RIPPLE_GLSL}
          // Two-phase flow: two copies of the texture scroll downstream half a cycle apart and
          // cross-fade, so neither stretches out however long the water runs.
          vec4 flowSample(vec2 base, float speed, float scale, float period, vec2 stretch) {
            float p0 = fract(uTime / period), p1 = fract(uTime / period + 0.5);
            float w = 1.0 - abs(2.0 * p0 - 1.0);
            vec4 a = texture2D(uDetail, (base - vec2(speed * period * p0, 0.0)) / scale * stretch);
            vec4 b = texture2D(uDetail, (base - vec2(speed * period * p1, 0.0)) / scale * stretch + vec2(0.37, 0.61));
            return mix(b, a, w);
          }`,
        )
        .replace(
          'vec4 diffuseColor = vec4( diffuse, opacity );',
          `// The shore is wherever the depth over the ground runs out; the sheet's own edge only
          // fades in case the bank there is lower than the water.
          float a = abs(vAcross);
          float dep = max(vDepth, 0.0);
          float edge = smoothstep(0.0, 0.16, vDepth) * (1.0 - smoothstep(0.85, 1.0, a));
          float deepness = 1.0 - exp(-dep * 2.2);
          vec2 tdir = normalize(vFlow);
          vec2 side = vec2(-tdir.y, tdir.x);
          // Quickest mid-stream, slowing towards the banks.
          float speed = vSpeed * (1.0 - 0.6 * a * a);
          vec2 base = vec2(vAlong, vAcrossM);
          vec4 big = flowSample(base, speed, 4.5, 2.2, vec2(0.8, 1.0));
          vec4 fine = flowSample(base + 3.1, speed * 1.25, 1.4, 1.3, vec2(1.0, 1.0));
          vec2 slope = (big.rg - 0.5) * 0.55 + (fine.rg - 0.5) * 0.4;
          float crest = big.a * 0.6 + fine.a * 0.4;
          // Rougher where it runs fast.
          float rough = 0.35 + 0.65 * smoothstep(0.35, 1.2, vSpeed);
          vec2 bumpXZ = (tdir * slope.x + side * slope.y) * rough;
          bumpXZ += rippleSlope(vWorldPos.xz) * 4.0;
          // Colour: clear tea-brown over the shallow gravel, deep green in the pools.
          vec3 shallow = vec3(0.19, 0.16, 0.085);
          vec3 deep = vec3(0.02, 0.06, 0.05);
          vec3 waterCol = mix(shallow, deep, deepness);
          // Foam: a broken fringe along the shore, flecks where it runs fast, all riding the current.
          float shoreFoam = (1.0 - smoothstep(0.02, 0.14, dep)) * smoothstep(0.5, 0.78, crest);
          float fastFoam = smoothstep(1.0, 1.5, vSpeed) * smoothstep(0.68, 0.88, crest) * (1.0 - a) * 0.6;
          float foam = clamp(shoreFoam * 0.8 + fastFoam, 0.0, 1.0) * edge;
          waterCol = mix(waterCol, vec3(0.82, 0.85, 0.82), foam * 0.75);
          float alpha = max(mix(0.45, 0.95, deepness), foam * 0.85) * edge * vFade;
          vec4 diffuseColor = vec4(waterCol, alpha);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          normal = normalize(normal - (viewMatrix * vec4(bumpXZ.x, 0.0, bumpXZ.y, 0.0)).xyz);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `// The sky in the water at a glancing angle (there's no environment map to reflect), so the
          // ripples read in the shade too. Not over the foam.
          {
            float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
            outgoingLight += vec3(0.5, 0.6, 0.68) * fres * 0.42 * (1.0 - foam);
            diffuseColor.a = max(diffuseColor.a, fres * 0.8 * edge * vFade);
          }
          #include <opaque_fragment>`,
        )
    }
    return { mat, uniforms }
  }, [])
}

export function Water({ hm }: { hm: Heightmap }) {
  const creekWater = useCreekMaterial()
  // Ponds are deep now (see world/water.ts): a bit clearer so a swimmer stays visible.
  const pondWater = useWaterMaterial('#46707a', 0.7)

  // hm is only a dependency: water.ts has already computed levels from it.
  const creeks = useMemo(() => (hm ? getWater().creeks.map((c) => creekGeometry(hm, c)) : []), [hm])
  const ponds = useMemo(() => (hm ? getWater().ponds : []), [hm])

  // Rings around the player: follow them, or the camera when there's no player (fly-through).
  const gl = useThree((s) => s.gl)
  const sim = useMemo(() => new RippleSim(), [])
  useEffect(() => () => sim.dispose(), [sim])
  // Tests fire splashes through window.__water.splash (fx.splash: rings on the surface too).
  useEffect(() => {
    if (!TEST_MODE) return
    ;(window as unknown as { __water: unknown }).__water = { splash: fx.splash }
  }, [])
  useEffect(
    () =>
      registerGameState('ripples', () => {
        const a = rippleUniforms.uRippleArea.value
        return { steps: sim.steps, drops: sim.drops, centre: [Math.round(a.x + a.z / 2), Math.round(a.y + a.z / 2)], peak: +sim.peak(gl).toFixed(4) }
      }),
    [sim, gl],
  )
  useFrame(({ camera }, dt) => {
    const m = player.motor
    const walking = m && world().mode === 'walk' && m.pos.distanceToSquared(camera.position) < 30 * 30
    sim.update(gl, walking ? m.pos : camera.position, Math.min(dt, 0.1))
    creekWater.uniforms.uTime.value += dt
    pondWater.uniforms.uTime.value += dt * 0.5
  })

  return (
    <group>
      {creeks.map((g, i) => (
        <mesh key={i} geometry={g} material={creekWater.mat} receiveShadow />
      ))}
      {ponds.map((p) => (
        <mesh
          key={p.id}
          position={[p.center[0], p.level, p.center[1]]}
          rotation={[-Math.PI / 2, 0, p.rotation ?? 0]}
          scale={[p.radius[0], p.radius[1], 1]}
          material={pondWater.mat}
          receiveShadow
        >
          <circleGeometry args={[1, 40]} />
        </mesh>
      ))}
    </group>
  )
}
