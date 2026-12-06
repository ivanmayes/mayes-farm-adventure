/**
 * Points and short words that rise from where something happened (fx.text): "+50" off a
 * bullseye, "+10" off a can. Plain DOM labels over the canvas, placed each frame.
 */
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { liveFx } from './fx'

const POOL = 16

export function WorldText() {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const ui = useMemo(() => {
    const root = document.createElement('div')
    Object.assign(root.style, { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'hidden', zIndex: '5' })
    root.dataset.testid = 'world-text'
    const labels = Array.from({ length: POOL }, () => {
      const el = document.createElement('div')
      Object.assign(el.style, {
        position: 'absolute', left: '0', top: '0', display: 'none', whiteSpace: 'nowrap',
        font: '800 22px system-ui, sans-serif', letterSpacing: '0.02em',
        textShadow: '0 2px 0 rgba(0,0,0,0.55), 0 0 8px rgba(0,0,0,0.35)', willChange: 'transform, opacity',
      })
      root.appendChild(el)
      return el
    })
    return { root, labels }
  }, [])

  useEffect(() => {
    const host = gl.domElement.parentElement ?? document.body
    host.appendChild(ui.root)
    return () => { ui.root.remove() }
  }, [gl, ui])

  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    const w = gl.domElement.clientWidth, h = gl.domElement.clientHeight
    let i = 0
    for (const it of liveFx()) {
      if (it.kind !== 'text' || i >= POOL) continue
      const k = it.age / it.life
      // Rises, pops in a little big, fades over the last half.
      v.set(it.x, it.y + 0.9 * (1 - (1 - k) ** 2), it.z).project(camera)
      const el = ui.labels[i++]
      if (v.z > 1) { el.style.display = 'none'; continue }
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h
      const scale = it.size * (k < 0.12 ? 0.6 + (k / 0.12) * 0.6 : 1.2 - Math.min(0.2, (k - 0.12) * 0.5))
      el.style.display = 'block'
      el.style.color = it.colour
      el.style.opacity = `${Math.min(1, 2 * (1 - k))}`
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`
      if (el.textContent !== it.text) el.textContent = it.text ?? ''
    }
    for (; i < POOL; i++) ui.labels[i].style.display = 'none'
  })
  return null
}
