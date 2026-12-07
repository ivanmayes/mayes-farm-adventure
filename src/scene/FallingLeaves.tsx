import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { mulberry32 } from '../world/geometry'
import { useTime } from '../world/time'
import { coverGrid } from './WoodsFloor'

/**
 * Leaves drifting down under the trees near the camera: plenty in the fall, a
 * few in summer, none in winter. A fixed pool of cards lives in a box that
 * wraps with the camera; cards over open ground are hidden.
 */
const COUNT = 260
const BOX = 50
const PER_SEASON = { spring: 25, summer: 50, fall: COUNT, winter: 0 }
const FALL_COLORS = ['#c4532b', '#d98b2b', '#e0b33a', '#9c3b22', '#b5762f', '#7f8f35'].map((c) => new THREE.Color(c))
const SUMMER_COLORS = ['#6f9a3a', '#87a845', '#a7a64a'].map((c) => new THREE.Color(c))

function leafTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.moveTo(32, 4)
  g.bezierCurveTo(58, 18, 52, 50, 32, 60)
  g.bezierCurveTo(12, 50, 6, 18, 32, 4)
  g.fill()
  g.strokeStyle = 'rgba(0,0,0,0.25)'
  g.lineWidth = 2
  g.beginPath(); g.moveTo(32, 8); g.lineTo(32, 58); g.stroke()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function FallingLeaves({ hm }: { hm: Heightmap }) {
  const cover = useMemo(() => coverGrid(hm), [hm])
  const mesh = useRef<THREE.InstancedMesh>(null)
  const { geometry, material, seeds } = useMemo(() => {
    const rand = mulberry32(12)
    const seeds = Array.from({ length: COUNT }, () => ({ x: rand() * BOX, z: rand() * BOX, h: rand(), spin: 1 + rand() * 3, phase: rand() * 6.28, c: rand() }))
    return {
      geometry: new THREE.PlaneGeometry(0.16, 0.2),
      material: new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }),
      seeds,
    }
  }, [])
  useEffect(() => () => { geometry.dispose(); material.map?.dispose(); material.dispose() }, [geometry, material])

  const season = useTime((s) => s.season)
  useEffect(() => {
    const m = mesh.current
    if (!m) return
    const list = season === 'fall' ? FALL_COLORS : SUMMER_COLORS
    seeds.forEach((s, i) => m.setColorAt(i, list[Math.floor(s.c * list.length)]))
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [season, seeds])

  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3() }), [])
  const time = useRef(0)
  useFrame(({ camera }, dt) => {
    const m = mesh.current
    if (!m) return
    const n = PER_SEASON[useTime.getState().season]
    m.visible = n > 0
    if (!n) return
    const t = (time.current += Math.min(dt, 0.1))
    const cx = camera.position.x - BOX / 2, cz = camera.position.z - BOX / 2
    const FALL_H = 14
    for (let i = 0; i < n; i++) {
      const s = seeds[i]
      // Each leaf falls from canopy height to the ground over ~20 s, then starts again.
      const life = (s.h + t / 20) % 1
      const x = cx + ((((s.x + Math.sin(t * 0.4 + s.phase) * 1.5 - cx) % BOX) + BOX) % BOX)
      const z = cz + ((((s.z + t * 0.6 - cz) % BOX) + BOX) % BOX)
      const ground = sampleHeight(hm, x, z)
      const visible = cover(x, z) >= 2
      tmp.p.set(x + Math.sin(t * 1.7 + s.phase) * 0.4, ground + FALL_H * (1 - life) + 0.05, z)
      tmp.q.setFromEuler(tmp.e.set(t * s.spin + s.phase, t * s.spin * 0.7, Math.sin(t * 2 + s.phase)))
      m.setMatrixAt(i, tmp.m.compose(tmp.p, tmp.q, tmp.s.setScalar(visible ? 1 : 0)))
    }
    m.count = n
    m.instanceMatrix.needsUpdate = true
  })

  return <instancedMesh ref={mesh} args={[geometry, material, COUNT]} frustumCulled={false} />
}
