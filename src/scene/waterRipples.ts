/**
 * Real ripples on the water around the player: a small wave-equation heightfield run on the GPU
 * (ping-pong render targets, the same idea as three.js's gpgpu water example), RIPPLE_SPAN metres
 * across and following the player. Drops come from world/ripples.ts (fx.splash / fx.ripple from any
 * game, skipped stones, the fishing bobber) and from the player wading and swimming, worked out here.
 * Rings spread at about a metre a second, bounce a little and die out over a couple of seconds.
 *
 * The creek and pond shaders read the result through RIPPLE_GLSL and rippleUniforms.
 * Cost: one 256 x 256 pass of five texture reads, about 40 times a second.
 */
import * as THREE from 'three'
import { rippleDrops, rippleDrop } from '../world/ripples'
import { player } from '../player/motor'

export const RIPPLE_SIZE = 256
export const RIPPLE_SPAN = 36
const TEXEL = RIPPLE_SPAN / RIPPLE_SIZE
const STEP = 1 / 40
const MAX_DROPS = 8

/** Shared with the water materials (assigned into their uniforms by reference). */
export const rippleUniforms = {
  uRipple: { value: null as THREE.Texture | null },
  /** x, z of the patch's corner, and its span in metres. */
  uRippleArea: { value: new THREE.Vector3(0, 0, RIPPLE_SPAN) },
}

/** Fragment-shader helper: the ripple surface's slope (per metre) at a world xz, 0 outside the patch. */
export const RIPPLE_GLSL = /* glsl */ `
  uniform sampler2D uRipple;
  uniform vec3 uRippleArea;
  vec2 rippleSlope(vec2 xz) {
    vec2 uv = (xz - uRippleArea.xy) / uRippleArea.z;
    vec2 e = min(uv, 1.0 - uv);
    float fade = smoothstep(0.0, 0.08, min(e.x, e.y));
    if (fade <= 0.0) return vec2(0.0);
    float t = ${(1 / RIPPLE_SIZE).toFixed(6)};
    float l = texture2D(uRipple, uv - vec2(t, 0.0)).r, r = texture2D(uRipple, uv + vec2(t, 0.0)).r;
    float d = texture2D(uRipple, uv - vec2(0.0, t)).r, u = texture2D(uRipple, uv + vec2(0.0, t)).r;
    return vec2(r - l, u - d) * ${(1 / (2 * TEXEL)).toFixed(4)} * fade;
  }
`

const stepVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
const stepFrag = /* glsl */ `
  precision highp float;
  uniform sampler2D uPrev;
  uniform vec2 uShift;
  uniform vec2 uOrigin;
  uniform vec4 uDrops[${MAX_DROPS}];
  uniform int uDropCount;
  varying vec2 vUv;
  float h(vec2 uv) {
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
    return texture2D(uPrev, uv).r;
  }
  void main() {
    float t = ${(1 / RIPPLE_SIZE).toFixed(6)};
    vec2 uv = vUv + uShift * t;
    vec4 c = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec4(0.0) : texture2D(uPrev, uv);
    float n = h(uv + vec2(t, 0.0)) + h(uv - vec2(t, 0.0)) + h(uv + vec2(0.0, t)) + h(uv - vec2(0.0, t));
    // Wave equation (c^2 = 0.3 texels per step: about 1.2 m/s at 40 steps a second), lightly damped.
    float hn = (2.0 * c.r - c.g + 0.3 * (n - 4.0 * c.r)) * 0.988;
    vec2 world = uOrigin + vUv * ${RIPPLE_SPAN.toFixed(1)};
    for (int i = 0; i < ${MAX_DROPS}; i++) {
      if (i >= uDropCount) break;
      vec4 dr = uDrops[i];
      float d = length(world - dr.xy);
      hn -= dr.w * 0.09 * (1.0 - smoothstep(0.0, dr.z, d));
    }
    // Soak the waves up at the patch's edge rather than reflecting them.
    vec2 e = min(vUv, 1.0 - vUv);
    hn *= smoothstep(0.0, 0.05, min(e.x, e.y));
    gl_FragColor = vec4(hn, c.r, 0.0, 1.0);
  }
`

export class RippleSim {
  private targets: THREE.WebGLRenderTarget[]
  private cur = 0
  private scene = new THREE.Scene()
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private mat: THREE.ShaderMaterial
  private mesh: THREE.Mesh
  private acc = 0
  /** Patch corner, in whole texels. */
  private ox = 0
  private oz = 0
  private placed = false
  private lastWet = 0
  private walk = 0
  private idle = 0
  /** Steps run and drops taken (tests read these). */
  steps = 0
  drops = 0

  constructor() {
    const opts = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    }
    this.targets = [new THREE.WebGLRenderTarget(RIPPLE_SIZE, RIPPLE_SIZE, opts), new THREE.WebGLRenderTarget(RIPPLE_SIZE, RIPPLE_SIZE, opts)]
    this.mat = new THREE.ShaderMaterial({
      vertexShader: stepVert,
      fragmentShader: stepFrag,
      uniforms: {
        uPrev: { value: null },
        uShift: { value: new THREE.Vector2() },
        uOrigin: { value: new THREE.Vector2() },
        uDrops: { value: Array.from({ length: MAX_DROPS }, () => new THREE.Vector4()) },
        uDropCount: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat)
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
    rippleUniforms.uRipple.value = this.targets[0].texture
  }

  /** Drops from the player's own wading and swimming. */
  private playerDrops(dt: number) {
    const m = player.motor
    if (!m || m.flying || m.waterDepth <= 0.02) {
      this.lastWet = 0
      return
    }
    const speed = Math.hypot(m.vel.x, m.vel.z)
    // Falling or jumping in: a big plop.
    if (this.lastWet === 0 && m.vel.y < -2) rippleDrop(m.pos.x, m.pos.z, Math.min(1.6, 0.4 - m.vel.y * 0.12), 0.6)
    this.lastWet = m.waterDepth
    // Wading or swimming: a ring every half stride, stronger the faster you go.
    this.walk += speed * dt
    if (this.walk > 0.45) {
      this.walk = 0
      const k = Math.min(1, 0.2 + speed * 0.12)
      rippleDrop(m.pos.x + m.vel.x * 0.12, m.pos.z + m.vel.z * 0.12, m.swimming ? k * 1.3 : k, m.swimming ? 0.5 : 0.3)
    }
    // Standing still in the water: now and then a small one.
    this.idle += dt
    if (speed < 0.3 && this.idle > (m.swimming ? 0.7 : 1.8)) {
      this.idle = 0
      rippleDrop(m.pos.x, m.pos.z, m.swimming ? 0.35 : 0.15, 0.35)
    }
  }

  update(gl: THREE.WebGLRenderer, centre: THREE.Vector3, dt: number) {
    this.playerDrops(dt)
    this.acc = Math.min(this.acc + dt, STEP * 3)
    const prevTarget = gl.getRenderTarget()
    while (this.acc >= STEP) {
      this.acc -= STEP
      // Follow the centre in whole texels, shifting the waves so they stay put in the world.
      const nx = Math.round(centre.x / TEXEL) - RIPPLE_SIZE / 2
      const nz = Math.round(centre.z / TEXEL) - RIPPLE_SIZE / 2
      const u = this.mat.uniforms
      if (!this.placed) {
        this.ox = nx; this.oz = nz; this.placed = true
      }
      // Texture v runs with +z here (the plane's uv.y is up the render target = rows of increasing z).
      u.uShift.value.set(nx - this.ox, nz - this.oz)
      this.ox = nx; this.oz = nz
      u.uOrigin.value.set(this.ox * TEXEL, this.oz * TEXEL)
      const n = Math.min(MAX_DROPS, rippleDrops.length)
      for (let i = 0; i < n; i++) {
        const d = rippleDrops[i]
        u.uDrops.value[i].set(d.x, d.z, Math.max(TEXEL * 1.5, d.radius), d.strength)
      }
      rippleDrops.splice(0, n)
      this.drops += n
      u.uDropCount.value = n
      u.uPrev.value = this.targets[this.cur].texture
      this.cur = 1 - this.cur
      gl.setRenderTarget(this.targets[this.cur])
      // Test mode stubs gl.render out on all but the last frame of an advanceTime; the stub keeps
      // the real one, and the simulation has to step every frame.
      const render = (gl.render as { real?: THREE.WebGLRenderer['render'] }).real ?? gl.render
      render.call(gl, this.scene, this.camera)
      this.steps++
    }
    gl.setRenderTarget(prevTarget)
    rippleUniforms.uRipple.value = this.targets[this.cur].texture
    rippleUniforms.uRippleArea.value.set(this.ox * TEXEL, this.oz * TEXEL, RIPPLE_SPAN)
  }

  /** Tallest wave in the patch, metres: reads the texture back, so only for tests. */
  peak(gl: THREE.WebGLRenderer) {
    const buf = new Uint16Array(RIPPLE_SIZE * RIPPLE_SIZE * 4)
    gl.readRenderTargetPixels(this.targets[this.cur], 0, 0, RIPPLE_SIZE, RIPPLE_SIZE, buf)
    let max = 0
    for (let i = 0; i < buf.length; i += 4) max = Math.max(max, Math.abs(THREE.DataUtils.fromHalfFloat(buf[i])))
    return max
  }

  dispose() {
    this.targets.forEach((t) => t.dispose())
    this.mat.dispose()
    this.mesh.geometry.dispose()
  }
}
