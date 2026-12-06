/**
 * The scope for tools that have one (aim.ts Tool.scope, the target range): while aiming,
 * the camera zooms in and a reticle shows a crosshair plus a short line for each distance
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
export const scopeState = { zoom: 1, on: false, range: null as number | null, lit: null as number | null }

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
    const defs = el('defs', {}, svg)
    const grad = el('radialGradient', { id: 'scope-vignette', cx: '50%', cy: '50%', r: '50%' }, defs)
    el('stop', { offset: '78%', 'stop-color': '#000', 'stop-opacity': 0 }, grad)
    el('stop', { offset: '100%', 'stop-color': '#000', 'stop-opacity': 0.55 }, grad)
    const vignette = el('circle', { fill: 'url(#scope-vignette)' }, svg)
    const outside = el('path', { fill: '#000', 'fill-opacity': 0.45, 'fill-rule': 'evenodd' }, svg)
    const ring = el('circle', { fill: 'none', stroke: INK, 'stroke-opacity': 0.5, 'stroke-width': 1.5 }, svg)
    const cross = el('path', { stroke: INK, 'stroke-width': 1.5, 'stroke-linecap': 'round', fill: 'none' }, svg)
    const dot = el('circle', { r: 2, fill: LIT }, svg)
    const stem = el('polyline', { stroke: INK, 'stroke-opacity': 0.55, 'stroke-width': 1, fill: 'none' }, svg)
    const marks = Array.from({ length: MAX_MARKS }, () => {
      const g = el('g', {}, svg)
      const line = el('line', { stroke: INK, 'stroke-width': 2, 'stroke-linecap': 'round' }, g)
      const label = el('text', { fill: INK, 'font-size': 13, 'font-family': 'system-ui, sans-serif', 'font-weight': 600, 'dominant-baseline': 'middle', 'paint-order': 'stroke', stroke: '#000', 'stroke-width': 3, 'stroke-opacity': 0.6 }, g)
      return { g, line, label }
    })
    // Hit marker: four short strokes around the crosshair, flashed on a hit.
    const hit = el('path', { stroke: INK, 'stroke-width': 3, 'stroke-linecap': 'round', fill: 'none', opacity: 0 }, svg)
    const range = el('text', { fill: INK, 'font-size': 18, 'font-family': 'system-ui, sans-serif', 'font-weight': 700, 'text-anchor': 'start', 'paint-order': 'stroke', stroke: '#000', 'stroke-width': 4, 'stroke-opacity': 0.6 }, svg)
    return { svg, vignette, outside, ring, cross, dot, stem, marks, range, hit }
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
    return () => { ui.svg.remove() }
  }, [gl, ui])

  const tmp = useMemo(() => ({ hits: hitFeel.n, big: hitFeel.big, flash: 0, flashBig: false, shots: aimState.shots, kick: 0, v: new THREE.Vector3(), dir: new THREE.Vector3() }), [])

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

    ui.svg.style.display = on ? 'block' : 'none'
    if (!on) { scopeState.range = scopeState.lit = null; return }

    const w = gl.domElement.clientWidth, h = gl.domElement.clientHeight
    const cx = w / 2, cy = h / 2
    const R = Math.min(w, h) * 0.46
    ui.vignette.setAttribute('cx', `${cx}`); ui.vignette.setAttribute('cy', `${cy}`); ui.vignette.setAttribute('r', `${R}`)
    ui.ring.setAttribute('cx', `${cx}`); ui.ring.setAttribute('cy', `${cy}`); ui.ring.setAttribute('r', `${R}`)
    ui.outside.setAttribute('d', `M0 0H${w}V${h}H0Z M${cx - R} ${cy}a${R} ${R} 0 1 0 ${2 * R} 0a${R} ${R} 0 1 0 ${-2 * R} 0Z`)
    const g = 9
    ui.cross.setAttribute('d', `M${cx - R} ${cy}H${cx - g} M${cx + g} ${cy}H${cx + R} M${cx} ${cy - R}V${cy - g}`)
    ui.dot.setAttribute('cx', `${cx}`); ui.dot.setAttribute('cy', `${cy}`)
    const hr = tmp.flashBig ? 15 : 11, hl = tmp.flashBig ? 10 : 7
    ui.hit.setAttribute('d', [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => `M${cx + a * hr} ${cy + b * hr}l${a * hl} ${b * hl}`).join(''))
    ui.hit.setAttribute('stroke', tmp.flashBig ? LIT : INK)
    ui.hit.setAttribute('opacity', `${Math.min(1, tmp.flash * 6)}`)

    // Rangefinder: flat distance from the hand to what's under the crosshair.
    let range: number | null = null
    if (scope!.rangefinder || scope!.nearest) {
      camera.getWorldDirection(tmp.dir)
      const hit = probe(camera.position, tmp.dir, 120)
      if (hit) range = Math.hypot(hit.point.x - aimState.origin.x, hit.point.z - aimState.origin.z)
    }
    scopeState.range = range
    let lit: number | null = null
    if (scope!.nearest && range !== null) {
      let best = Infinity
      for (const m of aimState.marks) if (m.at && Math.abs(m.d - range) < best) { best = Math.abs(m.d - range); lit = m.d }
    }
    scopeState.lit = lit
    // Beside the crosshair, where your eyes already are.
    ui.range.setAttribute('x', `${cx + 46}`); ui.range.setAttribute('y', `${cy - 16}`)
    ui.range.textContent = scope!.rangefinder ? (range === null ? '-- m' : `${Math.round(range)} m`) : ''

    // Marks, projected from where the shot would be. The stem joins them from the crosshair down.
    camera.updateMatrixWorld()
    const pts: string[] = [`${cx},${cy + g}`]
    ui.marks.forEach((m, i) => {
      const mk = aimState.marks[i]
      if (!mk?.at) { m.g.style.display = 'none'; return }
      tmp.v.copy(mk.at).project(camera)
      const x = (tmp.v.x * 0.5 + 0.5) * w, y = (-tmp.v.y * 0.5 + 0.5) * h
      if (tmp.v.z > 1 || Math.hypot(x - cx, y - cy) > R) { m.g.style.display = 'none'; return }
      m.g.style.display = ''
      const isLit = lit === mk.d
      const half = isLit ? 22 : 14
      m.line.setAttribute('x1', `${x - half}`); m.line.setAttribute('x2', `${x + half}`)
      m.line.setAttribute('y1', `${y}`); m.line.setAttribute('y2', `${y}`)
      m.line.setAttribute('stroke', isLit ? LIT : INK)
      m.line.setAttribute('stroke-width', isLit ? '3' : '2')
      m.label.setAttribute('x', `${x + half + 5}`); m.label.setAttribute('y', `${y}`)
      m.label.setAttribute('fill', isLit ? LIT : INK)
      m.label.textContent = `${mk.d}`
      pts.push(`${x},${y}`)
    })
    ui.stem.setAttribute('points', pts.join(' '))
  })
  return null
}
