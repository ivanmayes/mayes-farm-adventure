/**
 * The aiming reticle for tools that have one (aim.ts Tool.scope, the target range): while
 * aiming, the camera eases in a little and a small over-the-shoulder crosshair shows, with a
 * short tick for each distance
 * mark (10 m, 15 m, ...) drawn where the shot would actually be at that distance, so
 * drop and the hand's offset from the camera are both built in. A rangefinder reads the
 * distance to whatever is under the crosshair and can light the mark closest to it.
 *
 * Drawn as an SVG over the canvas, updated each frame (no React renders).
 */
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { aimState } from './aim'
import { probe } from './projectiles'
import { hitFeel } from './fx'
import { TEST_MODE } from '../debug/testHooks'

/** Read by the player's camera: look speed is divided by this, so a zoomed scope isn't twitchy. */
export const scopeState = {
  zoom: 1, on: false, range: null as number | null, lit: null as number | null,
  /** Set by the player each frame: Shift / L3 held. */
  steadyHeld: false,
  /** Added to the camera's yaw and pitch while scoped (the held-aim drift). */
  swayYaw: 0, swayPitch: 0,
  /** 0..1 of steady breath left; holding it too long leaves you shaky for a moment. */
  breath: 1, shaky: 0,
  /** A controller's look slows while this is set (crosshair over a target, assist on). */
  slow: false,
}

/** Seconds a held breath lasts, and how long you're shaky after running out. */
const BREATH = { hold: 3, shaky: 1.5, recover: 2.5 }

const NS = 'http://www.w3.org/2000/svg'
const MAX_MARKS = 8
const INK = '#fff7e0'
const LIT = '#ffd23a'

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  parent?.appendChild(e)
  return e
}

export function ScopeView() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const gl = useThree((s) => s.gl)
  const ui = useMemo(() => {
    const svg = el('svg', { width: '100%', height: '100%' })
    Object.assign(svg.style, { position: 'absolute', inset: '0', pointerEvents: 'none', display: 'none', zIndex: '4' })
    svg.dataset.testid = 'scope'
    // A plain over-the-shoulder crosshair: four short ticks and a dot, with a soft dark edge so
    // it reads on sky and grass alike. No scope ring or dimmed screen.
    const shadow = { stroke: '#000', 'stroke-opacity': 0.35, 'stroke-width': 3.5, 'stroke-linecap': 'round', fill: 'none' }
    const crossShade = el('path', shadow, svg)
    const cross = el('path', { stroke: INK, 'stroke-width': 1.75, 'stroke-linecap': 'round', fill: 'none' }, svg)
    const dot = el('circle', { r: 1.6, fill: INK, stroke: '#000', 'stroke-opacity': 0.35, 'stroke-width': 1 }, svg)
    const stem = el('polyline', { stroke: INK, 'stroke-opacity': 0.15, 'stroke-width': 1, fill: 'none' }, svg)
    const marks = Array.from({ length: MAX_MARKS }, () => {
      const g = el('g', {}, svg)
      // Faint and unnumbered: a hint of where the shot drops, not a second reticle.
      const line = el('line', { stroke: INK, 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-opacity': 0.35 }, g)
      const label = el('text', { fill: INK, 'font-size': 11, 'font-family': 'system-ui, sans-serif', 'font-weight': 600, 'dominant-baseline': 'middle', 'paint-order': 'stroke', stroke: '#000', 'stroke-width': 3, 'stroke-opacity': 0.6 }, g)
      return { g, line, label }
    })
    const breathBack = el('rect', { height: 4, rx: 2, fill: '#000', 'fill-opacity': 0.45 }, svg)
    const breathBar = el('rect', { height: 4, rx: 2, fill: INK }, svg)
    // Hit marker: four short strokes around the crosshair, flashed on a hit.
    const hit = el('path', { stroke: INK, 'stroke-width': 3, 'stroke-linecap': 'round', fill: 'none', opacity: 0 }, svg)
    const range = el('text', { fill: INK, 'font-size': 14, 'font-family': 'system-ui, sans-serif', 'font-weight': 700, 'text-anchor': 'start', 'paint-order': 'stroke', stroke: '#000', 'stroke-width': 4, 'stroke-opacity': 0.6 }, svg)
    // Pull meter for tools you hold to charge (the slingshot): bottom centre, always there while
    // it's in hand, so it's plain that you hold to pull and let go to shoot.
    const meter = document.createElement('div')
    meter.dataset.testid = 'pull-meter'
    Object.assign(meter.style, {
      position: 'absolute', left: '50%', bottom: '96px', transform: 'translateX(-50%)', width: '260px',
      pointerEvents: 'none', display: 'none', zIndex: '4', textAlign: 'center',
      font: '800 15px/1.2 Nunito, system-ui, sans-serif', color: INK, textShadow: '0 2px 0 rgba(0,0,0,.45)',
    })
    const meterLabel = document.createElement('div')
    meterLabel.style.marginBottom = '6px'
    const track = document.createElement('div')
    Object.assign(track.style, { height: '12px', borderRadius: '7px', background: 'rgba(0,0,0,.45)', border: '2px solid rgba(255,247,224,.75)', overflow: 'hidden' })
    const fill = document.createElement('div')
    Object.assign(fill.style, { height: '100%', width: '0%', borderRadius: '5px', background: INK })
    track.appendChild(fill)
    meter.append(meterLabel, track)
    return { meter, meterLabel, fill, svg, crossShade, cross, dot, stem, marks, range, hit, breathBack, breathBar }
  }, [])

  // ?test: the camera for scripts that line the reticle up on a target.
  useEffect(() => {
    if (!TEST_MODE) return
    ;(window as unknown as { __cam?: THREE.Camera }).__cam = camera
    return () => { delete (window as unknown as { __cam?: THREE.Camera }).__cam }
  }, [camera])

  useEffect(() => {
    const host = gl.domElement.parentElement ?? document.body
    host.appendChild(ui.svg)
    host.appendChild(ui.meter)
    return () => { ui.svg.remove(); ui.meter.remove() }
  }, [gl, ui])

  const tmp = useMemo(() => ({ t: 0, hits: hitFeel.n, big: hitFeel.big, flash: 0, flashBig: false, shots: aimState.shots, kick: 0, v: new THREE.Vector3(), dir: new THREE.Vector3() }), [])

  useFrame((_, dt) => {
    const tool = aimState.tool
    const scope = tool?.scope
    const on = !!scope && (aimState.aiming || aimState.charging)
    scopeState.on = on
    // Zoom with camera.zoom, not fov (the drone owns fov for its speed feel). Eases in and out.
    // Each shot punches the zoom out a touch and it settles back: the shot has some weight.
    if (aimState.shots !== tmp.shots) { tmp.shots = aimState.shots; if (on) tmp.kick = 1 }
    tmp.kick = Math.max(0, tmp.kick - dt * 6)
    const want = on ? scope!.zoom * (1 - 0.045 * Math.sin(tmp.kick * Math.PI * 0.5)) : 1
    if (Math.abs(camera.zoom - want) > 0.001) {
      camera.zoom = tmp.kick > 0 ? want : THREE.MathUtils.lerp(camera.zoom, want, 1 - Math.exp(-dt * 14))
      if (Math.abs(camera.zoom - want) < 0.01) camera.zoom = want
      camera.updateProjectionMatrix()
    }
    scopeState.zoom = camera.zoom

    // Hit marker: flash on each new hit, gold and wider for a bullseye.
    if (hitFeel.n !== tmp.hits || hitFeel.big !== tmp.big) {
      tmp.flashBig = hitFeel.big !== tmp.big
      tmp.hits = hitFeel.n; tmp.big = hitFeel.big
      tmp.flash = tmp.flashBig ? 0.4 : 0.25
    }
    tmp.flash = Math.max(0, tmp.flash - dt)

    // Held-aim sway: a slow figure-of-eight; a held breath calms it, running out of breath shakes it.
    tmp.t += dt
    const sway = on ? scope!.sway ?? 0 : 0
    const holding = on && sway > 0 && scopeState.steadyHeld && scopeState.breath > 0 && scopeState.shaky <= 0
    if (holding) {
      scopeState.breath = Math.max(0, scopeState.breath - dt / BREATH.hold)
      if (scopeState.breath === 0) scopeState.shaky = BREATH.shaky
    } else {
      scopeState.shaky = Math.max(0, scopeState.shaky - dt)
      // Breath comes back once you let go.
      if (!scopeState.steadyHeld) scopeState.breath = Math.min(1, scopeState.breath + dt / BREATH.recover)
    }
    const amp = sway * (holding ? 0.15 : scopeState.shaky > 0 ? 1.7 : 1)
    const t = tmp.t
    const wantYaw = amp * (Math.sin(t * 0.9) + 0.35 * Math.sin(t * 2.3 + 0.7))
    const wantPitch = amp * 0.75 * (Math.sin(t * 1.3 + 1.1) + 0.3 * Math.sin(t * 3.1))
    // Ease toward it, so steadying or putting the scope down never snaps the view.
    const ease = 1 - Math.exp(-dt * 6)
    scopeState.swayYaw += (wantYaw - scopeState.swayYaw) * ease
    scopeState.swayPitch += (wantPitch - scopeState.swayPitch) * ease

    // The pull meter.
    const pulls = !!scope && (tool!.chargeTime ?? 0) > 0
    ui.meter.style.display = pulls ? 'block' : 'none'
    if (pulls) {
      const c = aimState.charging ? aimState.charge : 0
      const full = aimState.charging && c >= 1
      ui.fill.style.width = `${Math.round(c * 100)}%`
      ui.fill.style.background = full ? LIT : INK
      ui.fill.style.boxShadow = full ? `0 0 10px ${LIT}` : 'none'
      ui.meterLabel.textContent = full ? 'Let go to shoot!' : aimState.charging ? 'Pulling back…' : 'Hold click / RT to pull back'
      ui.meterLabel.style.color = full ? LIT : INK
    }

    ui.svg.style.display = on ? 'block' : 'none'
    if (!on) { scopeState.range = scopeState.lit = null; scopeState.slow = false; return }

    const w = gl.domElement.clientWidth, h = gl.domElement.clientHeight
    const cx = w / 2, cy = h / 2
    const R = Math.min(w, h) * 0.46
    // The ticks open up a little with each shot and while shaky, and close as you settle.
    const g = 6 + 6 * tmp.kick + 4 * Math.min(1, scopeState.shaky)
    const L = 7
    const d = `M${cx - g - L} ${cy}H${cx - g} M${cx + g} ${cy}H${cx + g + L} M${cx} ${cy - g - L}V${cy - g} M${cx} ${cy + g}V${cy + g + L}`
    ui.cross.setAttribute('d', d); ui.crossShade.setAttribute('d', d)
    ui.dot.setAttribute('cx', `${cx}`); ui.dot.setAttribute('cy', `${cy}`)
    // Breath: a thin bar under the crosshair while there's sway to steady.
    const showBreath = sway > 0 && (scopeState.breath < 1 || scopeState.steadyHeld)
    ui.breathBack.setAttribute('display', showBreath ? '' : 'none')
    ui.breathBar.setAttribute('display', showBreath ? '' : 'none')
    if (showBreath) {
      const bw = 44, by = cy + 30
      ui.breathBack.setAttribute('height', '3'); ui.breathBar.setAttribute('height', '3')
      ui.breathBack.setAttribute('x', `${cx - bw / 2}`); ui.breathBack.setAttribute('y', `${by}`); ui.breathBack.setAttribute('width', `${bw}`)
      ui.breathBar.setAttribute('x', `${cx - bw / 2}`); ui.breathBar.setAttribute('y', `${by}`); ui.breathBar.setAttribute('width', `${bw * scopeState.breath}`)
      ui.breathBar.setAttribute('fill', scopeState.shaky > 0 ? '#e0604a' : holding ? LIT : INK)
    }
    const hr = tmp.flashBig ? 12 : 9, hl = tmp.flashBig ? 8 : 6
    ui.hit.setAttribute('d', [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => `M${cx + a * hr} ${cy + b * hr}l${a * hl} ${b * hl}`).join(''))
    ui.hit.setAttribute('stroke', tmp.flashBig ? LIT : INK)
    ui.hit.setAttribute('opacity', `${Math.min(1, tmp.flash * 6)}`)

    // Rangefinder: flat distance from the hand to what's under the crosshair.
    let range: number | null = null
    scopeState.slow = false
    if (scope!.rangefinder || scope!.nearest || scope!.assist) {
      camera.getWorldDirection(tmp.dir)
      const hit = probe(camera.position, tmp.dir, 120)
      if (hit) range = Math.hypot(hit.point.x - aimState.origin.x, hit.point.z - aimState.origin.z)
      scopeState.slow = !!scope!.assist && !!hit?.target
    }
    scopeState.range = range
    let lit: number | null = null
    if (scope!.nearest && range !== null) {
      let best = Infinity
      for (const m of aimState.marks) if (m.at && Math.abs(m.d - range) < best) { best = Math.abs(m.d - range); lit = m.d }
    }
    scopeState.lit = lit
    // Beside the crosshair, where your eyes already are.
    ui.range.setAttribute('x', `${cx + 20}`); ui.range.setAttribute('y', `${cy - 12}`)
    ui.range.textContent = scope!.rangefinder ? (range === null ? '-- m' : `${Math.round(range)} m`) : ''

    // Marks, projected from where the shot would be. The stem joins them from the crosshair down.
    camera.updateMatrixWorld()
    const pts: string[] = [`${cx},${cy + g + L}`]
    ui.marks.forEach((m, i) => {
      const mk = aimState.marks[i]
      if (!mk?.at) { m.g.style.display = 'none'; return }
      tmp.v.copy(mk.at).project(camera)
      const x = (tmp.v.x * 0.5 + 0.5) * w, y = (-tmp.v.y * 0.5 + 0.5) * h
      if (tmp.v.z > 1 || Math.hypot(x - cx, y - cy) > R) { m.g.style.display = 'none'; return }
      m.g.style.display = ''
      const isLit = lit === mk.d
      const half = isLit ? 9 : 5
      m.line.setAttribute('x1', `${x - half}`); m.line.setAttribute('x2', `${x + half}`)
      m.line.setAttribute('y1', `${y}`); m.line.setAttribute('y2', `${y}`)
      m.line.setAttribute('stroke', isLit ? LIT : INK)
      m.line.setAttribute('stroke-width', isLit ? '2.25' : '1.5')
      m.line.setAttribute('stroke-opacity', isLit ? '0.8' : '0.35')
      m.label.setAttribute('x', `${x + half + 4}`); m.label.setAttribute('y', `${y}`)
      m.label.setAttribute('fill', isLit ? LIT : INK)
      m.label.textContent = ''
      pts.push(`${x},${y}`)
    })
    ui.stem.setAttribute('points', pts.join(' '))
  })
  return null
}
