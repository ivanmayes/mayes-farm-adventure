/**
 * Painted dirt for the Dirt Rally track (RaceView.tsx): packed brown earth with grit, pebbles,
 * tyre ruts down the length and a ragged, see-through edge across the width that lets the
 * grass show through as it fades out. u runs across the track, v along it (tiles every ~8 m).
 * The ramps use an opaque copy, mapped from above.
 */
import * as THREE from 'three'
import { mulberry32 } from '../../world/geometry'

const W = 256, H = 512

function paint(edge: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  const rand = mulberry32(edge ? 41 : 42)
  g.fillStyle = '#8b6a47'
  g.fillRect(0, 0, W, H)
  // Blotches of lighter, drier dirt and darker, damper dirt.
  for (let i = 0; i < 220; i++) {
    const x = rand() * W, y = rand() * H, r = 6 + rand() * 26
    const light = rand() < 0.5
    g.fillStyle = light ? `rgba(176,140,98,${0.08 + rand() * 0.12})` : `rgba(74,54,36,${0.08 + rand() * 0.14})`
    g.beginPath()
    g.ellipse(x, y, r, r * (0.5 + rand() * 0.8), rand() * Math.PI, 0, Math.PI * 2)
    g.fill()
  }
  // Two worn wheel ruts down the length, darker and smoother.
  for (const u of [0.32, 0.68]) {
    const grad = g.createLinearGradient((u - 0.09) * W, 0, (u + 0.09) * W, 0)
    grad.addColorStop(0, 'rgba(60,42,28,0)')
    grad.addColorStop(0.5, 'rgba(60,42,28,0.28)')
    grad.addColorStop(1, 'rgba(60,42,28,0)')
    g.fillStyle = grad
    g.fillRect((u - 0.09) * W, 0, 0.18 * W, H)
  }
  // Grit and pebbles.
  for (let i = 0; i < 2600; i++) {
    const x = rand() * W, y = rand() * H, s = rand() < 0.93 ? 1 + rand() * 1.5 : 2.5 + rand() * 3
    const k = rand()
    g.fillStyle = k < 0.45 ? 'rgba(46,32,20,0.55)' : k < 0.85 ? 'rgba(196,166,124,0.55)' : 'rgba(150,146,138,0.8)'
    g.fillRect(x, y, s, s * (0.6 + rand() * 0.6))
  }
  if (edge) {
    // A ragged edge: alpha fades over the outer quarter each side, broken up with noise so it
    // reads as grass growing in, not a painted stripe.
    const img = g.getImageData(0, 0, W, H)
    const wob = Array.from({ length: H }, (_, y) => 0.06 * Math.sin(y * 0.05) + 0.04 * Math.sin(y * 0.17 + 1.3))
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const u = x / (W - 1)
        const d = Math.min(u, 1 - u) + wob[y] * (u < 0.5 ? 1 : -1) // distance from the nearer edge
        let a = THREE.MathUtils.smoothstep(d, 0.03, 0.24)
        a *= 0.75 + 0.25 * rand()
        if (a < 0.98 && rand() < 0.25) a *= 0.4 // tufts of grass breaking through
        img.data[(y * W + x) * 4 + 3] = Math.round(255 * Math.min(1, a * 1.05))
      }
    }
    g.putImageData(img, 0, 0)
  }
  return c
}

let cache: { edge: THREE.Texture; solid: THREE.Texture } | null = null
export function dirtTextures() {
  if (cache) return cache
  const mk = (edge: boolean) => {
    const t = new THREE.CanvasTexture(paint(edge))
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = edge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
    t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    return t
  }
  cache = { edge: mk(true), solid: mk(false) }
  return cache
}
