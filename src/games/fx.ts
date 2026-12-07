/**
 * Little effects any game can fire: splash rings, ripples, dust puffs and
 * confetti pops. Pooled and drawn by <Fx/>; this module is pure data.
 *   fx.splash(x, y, z, 0.6)    fx.puff(x, y, z)    fx.pop(x, y, z, '#e33')
 *   fx.mark(x, y, z, nx, ny, nz, '#fc3')   a ring on the surface where a shot landed, for a couple of seconds
 *   fx.hit(big)                            a hit marker on the scope's reticle (ScopeView.tsx)
 */
import { playerRequests } from './playerApi'

export type FxKind = 'splash' | 'ripple' | 'puff' | 'pop' | 'mark'

export interface FxItem {
  kind: FxKind
  x: number
  y: number
  z: number
  size: number
  age: number
  life: number
  colour: string
  /** Surface normal (marks lie flat on it). */
  nx: number
  ny: number
  nz: number
}

const items: FxItem[] = []
const MAX = 64
/** Total fired, by kind (tests read this). */
export const fxCount: Record<FxKind, number> = { splash: 0, ripple: 0, puff: 0, pop: 0, mark: 0 }

function add(kind: FxKind, x: number, y: number, z: number, size: number, life: number, colour: string, nx = 0, ny = 1, nz = 0) {
  fxCount[kind]++
  if (items.length >= MAX) items.shift()
  items.push({ kind, x, y, z, size, age: 0, life, colour, nx, ny, nz })
}

/** Hits that should flash the reticle: counts, read by ScopeView. `big` marks a bullseye-grade hit. */
export const hitFeel = { n: 0, big: 0 }

export const fx = {
  splash: (x: number, y: number, z: number, size = 0.5) => { add('splash', x, y, z, size, 0.9, '#e8f2f4'); add('ripple', x, y, z, size * 1.5, 1.6, '#e8f2f4') },
  ripple: (x: number, y: number, z: number, size = 0.4) => add('ripple', x, y, z, size, 1.2, '#e8f2f4'),
  puff: (x: number, y: number, z: number, size = 0.5, colour = '#b59a76', life = 0.7) => add('puff', x, y, z, size, life, colour),
  pop: (x: number, y: number, z: number, colour = '#f0c86a', size = 0.6) => add('pop', x, y, z, size, 0.8, colour),
  mark: (x: number, y: number, z: number, nx: number, ny: number, nz: number, colour = '#ffd23a', size = 0.25) =>
    add('mark', x, y, z, size, 2.5, colour, nx, ny, nz),
  hit: (big = false) => { hitFeel.n++; if (big) hitFeel.big++ },
}

export function tickFx(dt: number) {
  for (const it of items) it.age += dt
  for (let i = items.length - 1; i >= 0; i--) if (items[i].age >= items[i].life) items.splice(i, 1)
}

export const liveFx = () => items

// ---------------------------------------------------------------------------
// Juice: the shared game-feel kit. Every input should land with several of
// these at once (sound + particles + camera + flash + text), scaled by how
// big the moment is. Drawn by <JuiceView/> (particles, rings, pop-ups, FOV)
// and by DOM overlays made here (flash, tint, praise). Everything goes through
// `juiceSettings`: strength scales all of it, reducedMotion drops shake, FOV
// punches and flashes (particles and text stay, smaller).
//
//   juice.bonk-ish moment:
//     juice.shake(0.05); juice.burst(x, y, z, { clods: 9, sparkles: 6 }); juice.ring(x, y, z, 1, '#fff3c4')
//     juice.popup(x, y + 1.4, z, '+10', '3 in a row!'); sfx.squeak(ladder.next())
//   a big one (gold, power-up): juice.punchFov(6); juice.flash(0.5, '#ffd23f'); juice.praise('Gold mole!', 1)
// ---------------------------------------------------------------------------


const STRENGTH_KEY = 'farm-adventure:fx-strength'
const REDUCED_KEY = 'farm-adventure:reduced-motion'
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null)
const osReduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** HUD settings read and write these (setJuiceStrength / setReducedMotion save them). */
export const juiceSettings = {
  /** 0 = off, 1 = normal, up to 1.5. */
  strength: Math.min(1.5, Math.max(0, Number(store()?.getItem(STRENGTH_KEY) ?? 1) || 0)),
  reducedMotion: store()?.getItem(REDUCED_KEY) ? store()?.getItem(REDUCED_KEY) === '1' : osReduced(),
}
export function setJuiceStrength(k: number) {
  juiceSettings.strength = Math.min(1.5, Math.max(0, k))
  try { store()?.setItem(STRENGTH_KEY, String(juiceSettings.strength)) } catch { /* storage blocked */ }
}
export function setReducedMotion(on: boolean) {
  juiceSettings.reducedMotion = on
  try { store()?.setItem(REDUCED_KEY, on ? '1' : '0') } catch { /* storage blocked */ }
}
const motion = () => (juiceSettings.reducedMotion ? 0 : juiceSettings.strength)

/**
 * clod: dirt that flies and bounces. spark: bright bits that twinkle out.
 * dust: a soft puff that swells, drifts up and fades. drop: a water droplet that falls.
 * bubble: rises with a wobble. streak: hangs where it was left and shrinks (motion trails).
 */
export type ParticleKind = 'clod' | 'spark' | 'dust' | 'drop' | 'bubble' | 'streak'
export interface Particle { kind: ParticleKind; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; colour: string; floor: number; spin: number }
export interface JuiceRing { x: number; y: number; z: number; radius: number; colour: string; age: number; life: number }
export interface Popup { x: number; y: number; z: number; text: string; sub: string; colour: string; age: number; id: number }

/** Live particles, rings and pop-ups, and the FOV punch left to play (read by JuiceView). */
export const juiceState = {
  particles: [] as Particle[],
  rings: [] as JuiceRing[],
  popups: [] as Popup[],
  /** Degrees of FOV punch still to play out. */
  fov: 0,
  /** Totals fired (tests read them). */
  count: { clod: 0, spark: 0, dust: 0, drop: 0, bubble: 0, streak: 0, ring: 0, popup: 0, flash: 0, praise: 0, shake: 0, fov: 0, droplets: 0 },
}
export const MAX_PARTICLES = 400
let popupId = 0

function spawn(kind: ParticleKind, x: number, y: number, z: number, n: number, speed: number, colour: string) {
  const s = juiceSettings.strength
  const count = Math.round(n * (juiceSettings.reducedMotion ? 0.5 : 1) * Math.min(1.2, s))
  for (let i = 0; i < count; i++) {
    if (juiceState.particles.length >= MAX_PARTICLES) juiceState.particles.shift()
    const a = Math.random() * Math.PI * 2
    const r = speed * (0.4 + Math.random() * 0.8)
    const up = kind === 'spark' ? 0.8 + Math.random() * 1.2 : 1.4 + Math.random()
    juiceState.particles.push({
      kind, x: x + Math.cos(a) * 0.12, y, z: z + Math.sin(a) * 0.12,
      vx: Math.cos(a) * r, vy: speed * up, vz: Math.sin(a) * r,
      age: 0, life: kind === 'spark' ? 0.5 + Math.random() * 0.4 : 0.9 + Math.random() * 0.4,
      size: (kind === 'spark' ? 0.05 : 0.055) * (0.6 + Math.random() * 0.8), colour, floor: y - 0.05, spin: Math.random() * 10,
    })
  }
  juiceState.count[kind] += count
}

/** One particle with its own velocity (trails, splashes thrown one way). Scaled by the settings like the rest. */
function emit(kind: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, colour: string, floor = y - 0.05) {
  if (juiceSettings.strength <= 0) return
  if (juiceState.particles.length >= MAX_PARTICLES) juiceState.particles.shift()
  const k = Math.min(1.2, juiceSettings.strength) * (juiceSettings.reducedMotion ? 0.7 : 1)
  juiceState.particles.push({ kind, x, y, z, vx, vy, vz, age: 0, life, size: size * k, colour, floor, spin: Math.random() * 10 })
  juiceState.count[kind]++
}

/** n particles of a kind thrown outward from a point: speed sideways, rise upward. */
function scatter(kind: ParticleKind, x: number, y: number, z: number, n: number, speed: number, rise: number, size: number, life: number, colour: string, floor = y - 0.05) {
  const count = Math.round(n * (juiceSettings.reducedMotion ? 0.5 : 1) * Math.min(1.2, juiceSettings.strength))
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, r = speed * (0.35 + Math.random() * 0.8)
    emit(kind, x + Math.cos(a) * 0.08, y, z + Math.sin(a) * 0.08, Math.cos(a) * r, rise * (0.5 + Math.random()), Math.sin(a) * r,
      size * (0.7 + Math.random() * 0.6), life * (0.75 + Math.random() * 0.5), colour, floor)
  }
}

/** Flash, tint and praise live in DOM overlays over the canvas. */
let overlay: { flash: HTMLDivElement; tint: HTMLDivElement; praise: HTMLDivElement; drops: HTMLDivElement } | null = null
function dom() {
  if (overlay || typeof document === 'undefined') return overlay
  const style = document.createElement('style')
  style.textContent = `
.juice-flash,.juice-tint{position:fixed;inset:0;pointer-events:none;z-index:40;opacity:0}
.juice-flash{transition:opacity 260ms ease-out}
.juice-drops{position:fixed;inset:0;pointer-events:none;z-index:39;overflow:hidden}
.juice-drops i{position:absolute;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,rgba(255,255,255,.55),rgba(220,235,245,.12) 45%,rgba(40,60,70,.18) 70%,rgba(255,255,255,.35) 92%,transparent 100%);
  box-shadow:0 2px 3px rgba(0,0,0,.12);animation:juice-drop var(--t) ease-in forwards}
@keyframes juice-drop{0%{opacity:0;transform:scale(.4)}8%{opacity:1;transform:scale(1)}70%{opacity:.9}100%{opacity:0;transform:translateY(var(--fall)) scale(.9,1.15)}}
.juice-tint{transition:opacity 400ms ease;mix-blend-mode:soft-light}
.juice-praise{position:fixed;left:50%;top:38%;transform:translate(-50%,-50%);pointer-events:none;z-index:41;
  font:900 64px/1 Nunito,system-ui,sans-serif;color:#fff6d8;-webkit-text-stroke:7px #3a2412;paint-order:stroke fill;
  text-shadow:0 6px 0 rgba(58,36,18,.35);white-space:nowrap}
.juice-praise.go{animation:juice-praise 900ms cubic-bezier(.2,1.4,.4,1) both}
@keyframes juice-praise{0%{opacity:0;transform:translate(-50%,-50%) scale(.3) rotate(-6deg)}
  18%{opacity:1;transform:translate(-50%,-50%) scale(1.15) rotate(2deg)}
  32%{transform:translate(-50%,-50%) scale(1) rotate(0)}
  75%{opacity:1;transform:translate(-50%,-58%) scale(1)}
  100%{opacity:0;transform:translate(-50%,-70%) scale(.95)}}
@media (prefers-reduced-motion: reduce){.juice-praise.go{animation-duration:700ms}}`
  document.head.appendChild(style)
  const mk = (cls: string) => { const d = document.createElement('div'); d.className = cls; document.body.appendChild(d); return d }
  overlay = { flash: mk('juice-flash'), tint: mk('juice-tint'), praise: mk('juice-praise'), drops: mk('juice-drops') }
  return overlay
}

export const juice = {
  /** Camera shake, metres (0.03 a tap, 0.05 a bonk, 0.12 a slam). Decays by itself. */
  shake(amount: number) {
    const k = amount * motion()
    if (k <= 0) return
    juiceState.count.shake++
    playerRequests.shake = Math.max(playerRequests.shake, k)
  },
  /** Widen the view for a moment, degrees (3 small, 6 a power-up). */
  punchFov(deg: number) {
    const k = deg * motion()
    if (k <= 0) return
    juiceState.count.fov++
    juiceState.fov = Math.max(juiceState.fov, k)
  },
  /** A full-screen flash that fades fast: strength 0..1. */
  flash(strength: number, colour = '#ffffff') {
    juiceState.count.flash++
    const o = dom()
    const k = Math.min(0.85, strength * motion() * 0.6)
    if (!o || k <= 0) return
    o.flash.style.transition = 'none'
    o.flash.style.background = colour
    o.flash.style.opacity = String(k)
    void o.flash.offsetWidth
    o.flash.style.transition = ''
    o.flash.style.opacity = '0'
  },
  /** Water drops on the screen for a second or so (a big splash), strength 0..1. */
  droplets(strength = 0.6) {
    juiceState.count.droplets++
    const o = dom()
    const k = strength * Math.min(1, juiceSettings.strength)
    if (!o || k <= 0) return
    o.drops.textContent = ''
    const n = Math.round(6 + 18 * k)
    for (let i = 0; i < n; i++) {
      const d = document.createElement('i')
      const r = 14 + Math.random() * 46 * (0.5 + k)
      d.style.width = d.style.height = `${r}px`
      d.style.left = `${Math.random() * 100}%`
      d.style.top = `${Math.random() * 90}%`
      d.style.setProperty('--t', `${Math.round(900 + Math.random() * 900 * (0.5 + k))}ms`)
      d.style.setProperty('--fall', `${Math.round(20 + Math.random() * 80)}px`)
      d.style.animationDelay = `${Math.round(Math.random() * 120)}ms`
      o.drops.appendChild(d)
    }
  },
  /** A colour wash that stays until cleared (a power-up running). null clears it. */
  tint(colour: string | null, strength = 0.35) {
    const o = dom()
    if (!o) return
    if (!colour) { o.tint.style.opacity = '0'; return }
    o.tint.style.background = `radial-gradient(ellipse at center, transparent 35%, ${colour} 100%)`
    o.tint.style.opacity = String(Math.min(1, strength * Math.max(0.4, juiceSettings.strength)))
  },
  /** A flat shockwave spreading on the ground. */
  ring(x: number, y: number, z: number, radius = 1, colour = '#fff3c4') {
    if (juiceSettings.strength <= 0) return
    juiceState.count.ring++
    if (juiceState.rings.length >= 12) juiceState.rings.shift()
    juiceState.rings.push({ x, y, z, radius, colour, age: 0, life: 0.35 + radius * 0.12 })
  },
  /** Bright bits that pop up and twinkle out. */
  sparkles(x: number, y: number, z: number, n = 8, colour = '#ffd23f', speed = 2) {
    if (juiceSettings.strength > 0) spawn('spark', x, y, z, n, speed, colour)
  },
  /** Dirt (or chips, or hay) that flies, falls and bounces. */
  clods(x: number, y: number, z: number, n = 8, colour = '#7a5232', speed = 1.8) {
    if (juiceSettings.strength > 0) spawn('clod', x, y, z, n, speed, colour)
  },
  /** A soft dust puff: n blobs pushed out at `speed`, drifting up. Footsteps, landings, take-offs. */
  dust(x: number, y: number, z: number, n = 5, colour = '#b59a76', speed = 0.8, size = 0.12) {
    scatter('dust', x, y, z, n, speed, 0.35, size, 0.7, colour)
  },
  /** Water droplets thrown up and out (a splash, a wake; drips: speed 0, rise 0, floor the ground). They vanish at `floor`. */
  drops(x: number, y: number, z: number, n = 8, speed = 1.5, rise = 3, floor = y - 0.05, colour = '#dcecf2') {
    scatter('drop', x, y, z, n, speed, rise, 0.035, 1.4, colour, floor)
  },
  /** Bubbles coming up from under the surface (they pop at `surface`). */
  bubbles(x: number, y: number, z: number, n = 2, surface = y + 0.3) {
    const count = Math.max(1, Math.round(n * Math.min(1.2, juiceSettings.strength)))
    for (let i = 0; i < count; i++) emit('bubble', x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3, 0, 0.5 + Math.random() * 0.3, 0, 0.025 + Math.random() * 0.02, 1.2, '#eaf6fa', surface)
  },
  /** One bit of a motion trail left in the air at a point; it shrinks away over `life`. */
  streak(x: number, y: number, z: number, colour = '#f4f8ff', size = 0.035, life = 0.3) {
    emit('streak', x, y, z, 0, 0, 0, size, life, colour)
  },
  /** "+10" in the world, rising and fading; sub is a smaller line under it. */
  popup(x: number, y: number, z: number, text: string, sub = '', colour = '#ffffff') {
    juiceState.count.popup++
    if (juiceState.popups.length >= 8) juiceState.popups.shift()
    juiceState.popups.push({ x, y, z, text, sub, colour, age: 0, id: ++popupId })
  },
  /** Big scale-pop words mid-screen ("Bonk!", "Double bonk!"). intensity 0..1 sizes it. */
  praise(text: string, intensity = 0.5, colour = '#fff6d8') {
    juiceState.count.praise++
    const o = dom()
    if (!o) return
    o.praise.textContent = text
    o.praise.style.color = colour
    o.praise.style.fontSize = `${Math.round(44 + 36 * Math.min(1, intensity))}px`
    o.praise.classList.remove('go')
    void o.praise.offsetWidth
    o.praise.classList.add('go')
  },
  /** Clear the tint and anything flying (a game ended). */
  clear() {
    juiceState.particles.length = 0
    juiceState.rings.length = 0
    juiceState.popups.length = 0
    juiceState.fov = 0
    juice.tint(null)
  },
}

/**
 * A pitch ladder: each `next()` in a streak is one note higher (a major scale),
 * `miss()` starts again at the bottom. Returns a frequency ratio for sfx.
 */
export function pitchLadder(top = 10) {
  const scale = [0, 2, 4, 5, 7, 9, 11]
  let step = 0
  return {
    next() {
      const n = Math.min(step++, top)
      const semis = Math.floor(n / 7) * 12 + scale[n % 7]
      return Math.pow(2, semis / 12)
    },
    miss() { step = 0 },
    get step() { return step },
  }
}

export function tickJuice(dt: number) {
  const ps = juiceState.particles
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i]
    p.age += dt
    if (p.age >= p.life) { ps.splice(i, 1); continue }
    if (p.kind === 'dust') {
      // Air drag stops the puff quickly; it keeps drifting up a little.
      const drag = Math.exp(-dt * 4)
      p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag + 0.15 * dt
    } else if (p.kind === 'bubble') {
      p.vx = Math.sin(p.spin * 1.7) * 0.15
      if (p.y >= p.floor) { p.age = p.life; }
    } else if (p.kind !== 'streak') {
      p.vy -= (p.kind === 'spark' ? 3 : 9.8) * dt
    }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt
    if (p.kind === 'clod' && p.y < p.floor) { p.y = p.floor; p.vx *= 0.3; p.vz *= 0.3; p.vy = Math.abs(p.vy) * 0.35 }
    // Drops die where they come back down (the water or the ground they came from).
    if (p.kind === 'drop' && p.y < p.floor && p.vy < 0) p.age = p.life
    if (p.kind === 'spark') { p.vx *= 1 - dt * 2; p.vz *= 1 - dt * 2 }
    p.spin += dt * 8
  }
  for (let i = juiceState.rings.length - 1; i >= 0; i--) {
    const r = juiceState.rings[i]
    if ((r.age += dt) >= r.life) juiceState.rings.splice(i, 1)
  }
  for (let i = juiceState.popups.length - 1; i >= 0; i--) {
    const p = juiceState.popups[i]
    if ((p.age += dt) >= 0.95) juiceState.popups.splice(i, 1)
  }
}
