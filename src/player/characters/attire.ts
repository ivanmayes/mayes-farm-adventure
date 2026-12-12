import * as THREE from 'three'
import { bodyOf } from './body'

/**
 * Clothes you can mix: a top and a bottom, each a cut (how far down the arm or leg it goes), a pattern and
 * two colours, plus an optional picture on the chest. Nothing is modelled: the kid's body is one painted
 * mesh, and the toon material (stylize.ts) repaints it by where each bit of the body is (body.ts), so the
 * same New York sweatshirt fits Cora, Roland and Amirah.
 *
 * Costumes are a top, a bottom, shoes and gloves chosen together, usually with something on the head.
 * The four older colour sets (outfit.ts) are costumes too.
 */

/** Patterns the shader knows. The numbers are the shader's. */
export const PATTERN = {
  solid: 0, hstripes: 1, vstripes: 2, dots: 3, plaid: 4, raglan: 5, rainbow: 6, camo: 7, cow: 8, denim: 9,
  ripped: 10, sidestripe: 11, stars: 12, suit: 13, block: 14, gingham: 15, armor: 16, tiedye: 17,
} as const
export type Pattern = keyof typeof PATTERN

/** A picture on the chest: words, a shape, or an emoji. */
export interface Decal {
  text?: string
  /** Second, smaller line under the text. */
  sub?: string
  shape?: 'star' | 'heart' | 'bolt' | 'number'
  emoji?: string
  color: string
  /** Width across the chest, in torso lengths (default 0.5). */
  width?: number
}

export interface Top {
  id: string
  name: string
  a: string
  b: string
  pattern: Pattern
  /** How much of the arm the sleeve covers: 0 none, 0.3 T-shirt, 0.6 three-quarter, 1 to the wrist. */
  sleeve: number
  /** How far below the waist it hangs, in torso lengths (a sweatshirt hangs lower than a tee). */
  hem?: number
  /** Ribbed band at the cuffs and hem. */
  cuff?: boolean
  decal?: Decal
}

export interface Bottom {
  id: string
  name: string
  a: string
  b: string
  pattern: Pattern
  /** How much of the leg it covers: 0.36 shorts, 0.7 capris, 1 to the ankle. */
  length: number
  /** Turned-up cuff in colour b. */
  cuff?: boolean
  /** Overalls: a bib and straps up the chest. */
  bib?: boolean
}

export const TOPS: Top[] = [
  { id: 'top-newyork', name: 'New York sweatshirt', a: '#b9bcc4', b: '#8d9099', pattern: 'solid', sleeve: 1, hem: 0.16, cuff: true, decal: { text: 'NEW YORK', sub: 'CITY', color: '#1d2a55', width: 0.66 } },
  { id: 'top-stripes', name: 'Red stripes tee', a: '#f4f1e8', b: '#d7372f', pattern: 'hstripes', sleeve: 0.3 },
  { id: 'top-star', name: 'Star tee', a: '#f6c62e', b: '#f6c62e', pattern: 'solid', sleeve: 0.3, decal: { shape: 'star', color: '#ffffff', width: 0.5 } },
  { id: 'top-sailor', name: 'Sailor stripes', a: '#f3f3ee', b: '#22335f', pattern: 'hstripes', sleeve: 1 },
  { id: 'top-flannel', name: 'Farm flannel', a: '#c2332b', b: '#231a1a', pattern: 'plaid', sleeve: 1, hem: 0.08 },
  { id: 'top-dots', name: 'Polka dot tee', a: '#f08db4', b: '#ffffff', pattern: 'dots', sleeve: 0.3 },
  { id: 'top-baseball', name: 'Baseball tee', a: '#f1efe9', b: '#2c56b8', pattern: 'raglan', sleeve: 0.62, decal: { shape: 'number', text: '7', color: '#2c56b8', width: 0.5 } },
  { id: 'top-heart', name: 'Heart top', a: '#fbfbfb', b: '#fbfbfb', pattern: 'solid', sleeve: 1, decal: { shape: 'heart', color: '#e8345a', width: 0.48 } },
  { id: 'top-bolt', name: 'Lightning tee', a: '#20232c', b: '#20232c', pattern: 'solid', sleeve: 0.3, decal: { shape: 'bolt', color: '#ffd92e', width: 0.5 } },
  { id: 'top-camo', name: 'Camo shirt', a: '#6d7a45', b: '#3f4a2a', pattern: 'camo', sleeve: 1 },
  { id: 'top-tiedye', name: 'Tie-dye tee', a: '#ff5d8f', b: '#4da3ff', pattern: 'tiedye', sleeve: 0.3 },
  { id: 'top-tractor', name: 'Tractor tee', a: '#3f9a4b', b: '#3f9a4b', pattern: 'solid', sleeve: 0.3, decal: { emoji: '🚜', color: '#ffe14d', width: 0.5 } },
  { id: 'top-dino', name: 'Dino tee', a: '#f2873a', b: '#f2873a', pattern: 'solid', sleeve: 0.3, decal: { emoji: '🦖', color: '#2f7d3a', width: 0.5 } },
  { id: 'top-fish', name: 'Fishing tee', a: '#2aa5a0', b: '#2aa5a0', pattern: 'solid', sleeve: 0.3, decal: { emoji: '🐟', color: '#fff3d6', width: 0.5 } },
  { id: 'top-tank', name: 'Climber tank', a: '#f25c3a', b: '#2b2f3a', pattern: 'block', sleeve: 0 },
  { id: 'top-gingham', name: 'Gingham shirt', a: '#ffffff', b: '#4a86d8', pattern: 'gingham', sleeve: 0.3 },
]

export const BOTTOMS: Bottom[] = [
  { id: 'pants-ripped', name: 'Ripped jeans', a: '#6f9bd1', b: '#e9eef5', pattern: 'ripped', length: 1 },
  { id: 'pants-jeans', name: 'Blue jeans', a: '#2f4f86', b: '#8fb0de', pattern: 'denim', length: 1, cuff: true },
  { id: 'pants-jean-shorts', name: 'Jean shorts', a: '#5b86c4', b: '#dfe8f4', pattern: 'denim', length: 0.36, cuff: true },
  { id: 'pants-track', name: 'Track pants', a: '#1c1e26', b: '#ffffff', pattern: 'sidestripe', length: 1 },
  { id: 'pants-camo', name: 'Camo pants', a: '#6d7a45', b: '#3f4a2a', pattern: 'camo', length: 1 },
  { id: 'pants-pajama', name: 'Pajama pants', a: '#c2332b', b: '#f3eee2', pattern: 'plaid', length: 1 },
  { id: 'pants-overalls', name: 'Overalls', a: '#3a5f9c', b: '#93b3e0', pattern: 'denim', length: 1, cuff: true, bib: true },
  { id: 'pants-dots', name: 'Dotty leggings', a: '#7a4fc0', b: '#ffffff', pattern: 'dots', length: 1 },
  { id: 'pants-rainbow', name: 'Rainbow leggings', a: '#ff5d8f', b: '#4da3ff', pattern: 'rainbow', length: 1 },
  { id: 'pants-khaki', name: 'Khaki shorts', a: '#c8b07c', b: '#a58d5c', pattern: 'solid', length: 0.4, cuff: true },
  { id: 'pants-stars', name: 'Starry pants', a: '#1d2552', b: '#ffe14d', pattern: 'stars', length: 1 },
  { id: 'pants-gym', name: 'Gym shorts', a: '#d7372f', b: '#ffffff', pattern: 'sidestripe', length: 0.36 },
  { id: 'pants-capri', name: 'Pink capris', a: '#f4a3c0', b: '#ffffff', pattern: 'solid', length: 0.7, cuff: true },
]

export const topById = (id: string | null | undefined) => TOPS.find((t) => t.id === id) ?? null
export const bottomById = (id: string | null | undefined) => BOTTOMS.find((t) => t.id === id) ?? null

/** What to paint on a body right now. Null parts keep the kid's own clothes. */
export interface Look {
  top: Top | null
  bottom: Bottom | null
  shoes?: string | null
  gloves?: string | null
}

/** Skin colour per character, for bare arms and knees where their own clothes used to be. */
const SKIN: Record<string, string> = { cora: '#f1c7b6', roland: '#f1c7b6', amirah: '#9b6247' }
const DEFAULT_SKIN = '#f1c7b6'

/** Characters whose body the clothes shader can repaint (they have a clothes mask, see outfit.ts). */
export const CAN_DRESS = new Set(['cora', 'roland', 'amirah'])

const masks = new Map<string, THREE.Texture>()
export function clothesMask(character: string) {
  let t = masks.get(character)
  if (!t) {
    t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}models/characters/${character}-outfit.png`)
    t.flipY = false
    t.colorSpace = THREE.NoColorSpace
    t.magFilter = t.minFilter = THREE.NearestFilter
    t.generateMipmaps = false
    masks.set(character, t)
  }
  return t
}

const decals = new Map<string, THREE.Texture>()
/** Draw a chest picture once (512 x 256, see-through background). */
function decalTexture(d: Decal): THREE.Texture | null {
  if (typeof document === 'undefined') return null
  const key = JSON.stringify(d)
  const had = decals.get(key)
  if (had) return had
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = d.color
  g.strokeStyle = d.color
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (d.emoji) {
    g.font = '190px "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif'
    g.fillText(d.emoji, 256, 138)
  } else if (d.shape === 'star') {
    g.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 50 : 118, a = -Math.PI / 2 + (i * Math.PI) / 5
      g.lineTo(256 + Math.cos(a) * r, 132 + Math.sin(a) * r)
    }
    g.fill()
  } else if (d.shape === 'heart') {
    g.beginPath()
    g.moveTo(256, 226)
    g.bezierCurveTo(90, 120, 150, 10, 256, 84)
    g.bezierCurveTo(362, 10, 422, 120, 256, 226)
    g.fill()
  } else if (d.shape === 'bolt') {
    g.beginPath()
    for (const [x, y] of [[286, 10], [196, 140], [250, 140], [214, 246], [326, 104], [266, 104]]) g.lineTo(x, y)
    g.fill()
  } else if (d.shape === 'number') {
    g.font = '900 230px "Arial Black", Impact, sans-serif'
    g.fillText(d.text ?? '1', 256, 140)
  } else if (d.text) {
    // college lettering on a gentle arch, with a smaller line under it
    g.font = '900 88px "Arial Black", Impact, "Helvetica Neue", sans-serif'
    const letters = [...d.text]
    const widths = letters.map((ch) => g.measureText(ch).width + 4)
    const total = widths.reduce((s, w) => s + w, 0)
    const fit = Math.min(1, 480 / total)
    let x = 256 - (total * fit) / 2
    letters.forEach((ch, i) => {
      const w = widths[i] * fit
      const u = (x + w / 2 - 256) / 256
      g.save()
      g.translate(x + w / 2, 96 + u * u * 34)
      g.rotate(u * 0.22)
      g.scale(fit, 1)
      g.fillText(ch, 0, 0)
      g.restore()
      x += w
    })
    if (d.sub) {
      g.font = '900 46px "Arial Black", Impact, sans-serif'
      const w = g.measureText(d.sub).width
      g.fillRect(256 - w / 2 - 70, 196, 54, 8)
      g.fillRect(256 + w / 2 + 16, 196, 54, 8)
      g.fillText(d.sub, 256, 202)
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.flipY = true
  t.anisotropy = 4
  decals.set(key, t)
  return t
}

/** The uniforms toonify() gives the body material (stylize.ts). */
export function attireUniforms() {
  return {
    uAttireOn: { value: 0 },
    uLmY: { value: new THREE.Vector4() }, // neck, waist, hip, ankle
    uLmB: { value: new THREE.Vector4() }, // knee, chest, midZ, torso
    uArm: { value: new THREE.Vector4() }, // shoulder x, y, wrist x, y
    uLegX: { value: 0 },
    uSkin: { value: new THREE.Color(DEFAULT_SKIN) },
    uTopOn: { value: 0 }, uTopA: { value: new THREE.Color() }, uTopB: { value: new THREE.Color() },
    uTop: { value: new THREE.Vector4() }, // pattern, sleeve, hem, cuff
    uTopDecal: { value: null as THREE.Texture | null }, uTopDecalSize: { value: new THREE.Vector2(0, 0) },
    uBotOn: { value: 0 }, uBotA: { value: new THREE.Color() }, uBotB: { value: new THREE.Color() },
    uBot: { value: new THREE.Vector4() }, // pattern, length, cuff, bib
    uShoeOn: { value: 0 }, uShoe: { value: new THREE.Color() },
    uGloveOn: { value: 0 }, uGlove: { value: new THREE.Color() },
  }
}
export type AttireUniforms = ReturnType<typeof attireUniforms>

/** Dress a model (made toon by toonify) in a look. A look with nothing in it gives the kid's own clothes back. */
export function setAttire(model: THREE.Object3D, character: string, look: Look) {
  const body = bodyOf(model)
  const any = !!(look.top || look.bottom || look.shoes || look.gloves) && CAN_DRESS.has(character) && !!body
  model.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const mat = m as THREE.MeshStandardMaterial
      if (mesh.name === 'Skirt' || mat.name === 'Dress') {
        // Amirah's dress skirt is its own mesh: pants replace it, a top alone turns the dress that colour.
        const base = mat.userData.attireBase as { vertexColors: boolean; color: number } | undefined
        if (!base) mat.userData.attireBase = { vertexColors: mat.vertexColors, color: mat.color.getHex() }
        mesh.visible = !(any && look.bottom)
        if (any && look.top) {
          mat.vertexColors = false
          mat.color.set(look.top.a)
          mat.needsUpdate = true
          mat.userData.attireTinted = true
        } else if (mat.userData.attireTinted) {
          const was = mat.userData.attireBase as { vertexColors: boolean; color: number }
          mat.vertexColors = was.vertexColors
          mat.color.setHex(was.color)
          mat.needsUpdate = true
          mat.userData.attireTinted = false
        }
        continue
      }
      const u = mat.userData.attire as AttireUniforms | undefined
      if (!u || mesh.name !== 'Kid') continue
      u.uAttireOn.value = any ? 1 : 0
      if (!any || !body) continue
      ;(mat.userData.outfit as { uOutfitMask: { value: THREE.Texture } }).uOutfitMask.value = clothesMask(character)
      u.uLmY.value.set(body.neckY, body.waistY, body.hipY, body.ankleY)
      u.uLmB.value.set(body.kneeY, body.chestY, body.midZ, body.torso)
      u.uArm.value.set(body.shoulder.x, body.shoulder.y, body.wrist.x, body.wrist.y)
      u.uLegX.value = body.legX
      u.uSkin.value.set(SKIN[character] ?? DEFAULT_SKIN)
      const t = look.top
      u.uTopOn.value = t ? 1 : 0
      if (t) {
        u.uTopA.value.set(t.a)
        u.uTopB.value.set(t.b)
        u.uTop.value.set(PATTERN[t.pattern], t.sleeve, (t.hem ?? 0.03) * body.torso, t.cuff ? 1 : 0)
        const tex = t.decal ? decalTexture(t.decal) : null
        u.uTopDecal.value = tex
        const w = tex ? ((t.decal!.width ?? 0.5) * body.torso) / 2 : 0
        // shapes and emoji sit in the middle half of the canvas, so their rectangle is twice as wide as they are
        const wordy = !!t.decal?.text && !t.decal.shape
        u.uTopDecalSize.value.set(wordy ? w : w * 2, wordy ? w / 2 : w)
      }
      const b = look.bottom
      u.uBotOn.value = b ? 1 : 0
      if (b) {
        u.uBotA.value.set(b.a)
        u.uBotB.value.set(b.b)
        u.uBot.value.set(PATTERN[b.pattern], b.length, b.cuff ? 1 : 0, b.bib ? 1 : 0)
      }
      u.uShoeOn.value = look.shoes ? 1 : 0
      if (look.shoes) u.uShoe.value.set(look.shoes)
      u.uGloveOn.value = look.gloves ? 1 : 0
      if (look.gloves) u.uGlove.value.set(look.gloves)
    }
  })
}

/** The clothes part of the body material's fragment shader. Runs after the texture is read. */
export const ATTIRE_GLSL_HEAD = /* glsl */ `
  varying vec3 vBody;
  uniform float uAttireOn; uniform vec4 uLmY; uniform vec4 uLmB; uniform vec4 uArm; uniform float uLegX; uniform vec3 uSkin;
  uniform float uTopOn; uniform vec3 uTopA; uniform vec3 uTopB; uniform vec4 uTop; uniform sampler2D uTopDecal; uniform vec2 uTopDecalSize;
  uniform float uBotOn; uniform vec3 uBotA; uniform vec3 uBotB; uniform vec4 uBot;
  uniform float uShoeOn; uniform vec3 uShoe; uniform float uGloveOn; uniform vec3 uGlove;
  float aHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float aNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(aHash(i), aHash(i + vec3(1,0,0)), f.x), mix(aHash(i + vec3(0,1,0)), aHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(aHash(i + vec3(0,0,1)), aHash(i + vec3(1,0,1)), f.x), mix(aHash(i + vec3(0,1,1)), aHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  vec3 aHue(float h) { vec3 c = clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); return c * c * 0.85 + 0.05; }
  // p: body position in torso lengths. u, v: across and along the limb or torso. t: 0..1 along the sleeve or leg.
  vec3 aPattern(float id, vec3 A, vec3 B, vec3 p, float u, float v, float t, bool limb, float time) {
    if (id < 0.5) return A;
    if (id < 1.5) return mix(A, B, step(0.5, fract(v * 5.5)));
    if (id < 2.5) return mix(A, B, step(0.5, fract(u * 9.0)));
    if (id < 3.5) { vec2 g = fract(vec2(u, v) * 6.0 + vec2(step(1.0, mod(floor(v * 6.0), 2.0)) * 0.5, 0.0)) - 0.5; return mix(B, A, smoothstep(0.2, 0.26, length(g))); }
    if (id < 4.5) { float k = step(0.5, fract(u * 4.5)) + step(0.5, fract(v * 4.5)); vec3 c = mix(A, B, k * 0.42);
      float line = step(0.94, fract(u * 4.5 + 0.22)) + step(0.94, fract(v * 4.5 + 0.22)); return mix(c, vec3(0.95, 0.9, 0.75), min(line, 1.0) * 0.35); }
    if (id < 5.5) return limb ? B : A;
    if (id < 6.5) return aHue(v * 1.4 - time * 0.12);
    if (id < 7.5) { float n = aNoise(p * 7.0) + aNoise(p * 15.0 + 3.0) * 0.4; return n < 0.55 ? A : n < 0.8 ? B : B * 0.45; }
    if (id < 8.5) { float n = aNoise(p * 4.2 + 9.0); return n > 0.56 ? B : A; }
    if (id < 10.5) { float n = aNoise(p * 60.0); float twill = fract((u + v) * 70.0);
      float fade = limb ? smoothstep(0.55, 0.1, t) * smoothstep(0.0, 0.5, p.z - uLmB.z / uLmB.w + 0.12) : 0.0;
      return mix(A, B, fade * 0.3) * (0.9 + 0.1 * n) * (0.95 + 0.05 * step(0.5, twill)); }
    if (id < 11.5) return A;
    if (id < 12.5) { vec2 cell = floor(vec2(u, v) * 5.0); vec2 g = fract(vec2(u, v) * 5.0) - 0.5 + (vec2(aHash(vec3(cell, 1.0)), aHash(vec3(cell, 2.0))) - 0.5) * 0.5;
      float on = step(0.45, aHash(vec3(cell, 3.0))); float a5 = atan(g.y, g.x); float r = length(g) * (1.0 + 0.35 * cos(a5 * 5.0));
      return mix(A, B, on * smoothstep(0.2, 0.15, r)); }
    if (id < 13.5) { float band = limb ? smoothstep(0.06, 0.04, abs(t - 0.5)) + smoothstep(0.06, 0.04, abs(t - 0.92)) : 0.0; return mix(A, B, min(band, 1.0)); }
    if (id < 14.5) return (!limb && p.y * uLmB.w < uLmB.y) ? B : A;
    if (id < 15.5) { float k = step(0.5, fract(u * 8.0)) + step(0.5, fract(v * 8.0)); return mix(A, B, k * 0.5); }
    if (id < 16.5) { float seam = step(0.9, fract(v * 4.0)); float n = aNoise(p * 30.0); return mix(A * (0.92 + 0.12 * n), B, seam); }
    { vec2 q = vec2(p.x, p.y - uLmB.y / uLmB.w); float sw = atan(q.y, q.x) / 6.2832 + length(q) * 1.6 + aNoise(p * 5.0) * 0.25; return aHue(sw); }
  }
`

export const ATTIRE_GLSL_BODY = /* glsl */ `
  if (uAttireOn > 0.5) {
    vec3 am = texture2D(uOutfitMask, vMapUv).rgb;
    float amax = max(am.r, max(am.g, am.b));
    vec3 own = diffuseColor.rgb;
    float skinLum = dot(uSkin, vec3(0.3, 0.59, 0.11));
    float shade = amax > 0.02 ? pow(amax / 0.75, 2.2) : clamp(dot(own, vec3(0.3, 0.59, 0.11)) / skinLum, 0.55, 1.1);
    float T = uLmB.w;
    vec3 p = vBody / T;
    float ax = abs(vBody.x);
    // along the arm: 0 at the shoulder joint, 1 at the wrist
    vec2 armDir = uArm.zw - uArm.xy; float armLen = length(armDir); armDir /= armLen;
    vec2 rel = vec2(ax, vBody.y) - uArm.xy;
    float at = dot(rel, armDir) / armLen;
    float off = abs(rel.x * armDir.y - rel.y * armDir.x);
    bool arm = at > -0.12 && off < T * 0.3 && ax > uArm.x * 0.82;
    // down the leg: 0 at the hip, 1 at the ankle
    float lt = (uLmY.z - vBody.y) / (uLmY.z - uLmY.w);
    bool shoe = am.b > 0.02 && am.b >= amax;
    bool front = vBody.z > uLmB.z;
    vec3 col = own; bool painted = false;
    float hemY = uLmY.y - uTop.z;
    // the kid's own shirt hangs a little over the waist: that flap belongs to the top, whatever its height
    bool ownShirt = am.r > 0.02 && am.r >= amax && !arm;
    bool inTop = uTopOn > 0.5 && ((arm && at < uTop.y) || (!arm && vBody.y < uLmY.x && (vBody.y > hemY || ownShirt)));
    bool bib = uBotOn > 0.5 && uBot.w > 0.5 && !arm && vBody.y >= uLmY.y && (
      (front && ax < T * 0.3 && vBody.y < uLmB.y + T * 0.12) ||
      (abs(ax - T * 0.2) < T * 0.045 && vBody.y < uLmY.x));
    bool inBot = uBotOn > 0.5 && !shoe && ((!arm && !ownShirt && vBody.y < uLmY.y + T * 0.02 && lt < uBot.y) || bib);
    if (inBot && (!inTop || bib)) {
      float u = (ax - uLegX) / T, v = vBody.y / T;
      col = aPattern(uBot.x, uBotA, uBotB, p, u, v, lt, lt > 0.0, uOutfitTime);
      if (abs(uBot.x - 11.0) < 0.5 && ax - uLegX > T * 0.07 && abs(vBody.z - uLmB.z) < T * 0.14) col = uBotB;
      if (uBot.z > 0.5 && lt > uBot.y - 0.075) col = uBotB * (0.92 + 0.08 * step(0.5, fract(v * 40.0)));
      if (bib && abs(ax - T * 0.2) < T * 0.02 && abs(vBody.y - (uLmB.y + T * 0.1)) < T * 0.02 && front) col = vec3(0.85, 0.7, 0.25);
      if (abs(uBot.x - 10.0) < 0.5 && front) {
        // rips: a hole over each knee and one on a thigh, with white threads across
        float kn = (uLmY.z - uLmB.x) / (uLmY.z - uLmY.w);
        vec2 d1 = vec2((ax - uLegX) / (T * 0.085), (lt - kn) / 0.07);
        vec2 d2 = vec2((vBody.x - uLegX) / (T * 0.07), (lt - 0.2) / 0.045);
        float wob = (aNoise(p * 40.0) - 0.5) * 0.5;
        float h = min(length(d1), length(d2)) + wob;
        if (h < 1.0) { col = uSkin; col = mix(col, vec3(0.95), step(0.62, fract(vBody.y / T * 46.0)) * 0.8); }
        else if (h < 1.3) col = mix(uBotA, vec3(0.95), 0.6);
      }
      painted = true;
    } else if (inTop) {
      float u = arm ? vBody.y / T : vBody.x / T, v = arm ? ax / T : vBody.y / T;
      col = aPattern(uTop.x, uTopA, uTopB, p, u, v, at, arm, uOutfitTime);
      // the kid's own chest picture is not cloth in the mask: don't let its shading ghost through
      if (!arm && amax < 0.02) shade = 0.93;
      if (uTop.w > 0.5 && ((arm && at > uTop.y - 0.09) || (!arm && vBody.y < hemY + T * 0.07))) col = uTopB * (0.9 + 0.1 * step(0.5, fract((arm ? vBody.y : vBody.x) / T * 34.0)));
      if (!arm && front && uTopDecalSize.x > 0.0) {
        vec2 duv = vec2(vBody.x / uTopDecalSize.x, (vBody.y - (uLmB.y + T * 0.06)) / uTopDecalSize.y) * 0.5 + 0.5;
        if (duv.x > 0.0 && duv.x < 1.0 && duv.y > 0.0 && duv.y < 1.0) { vec4 dc = texture2D(uTopDecal, duv); col = mix(col, dc.rgb, dc.a); }
      }
      painted = true;
    } else if (shoe && uShoeOn > 0.5) { col = uShoe; painted = true; }
    else if (arm && at > 1.0 && uGloveOn > 0.5) { col = uGlove; painted = true; }
    else if ((uTopOn > 0.5 && arm && at <= 1.0 && am.r > 0.02) || (uBotOn > 0.5 && !arm && lt > 0.0 && lt < 1.0 && am.g > 0.02 && !shoe)) { col = uSkin; shade = clamp(shade, 0.8, 1.05); painted = true; }
    if (painted) { outfitCol = col * shade; outfitMix = 1.0; diffuseColor.rgb = outfitCol; }
  }
`
