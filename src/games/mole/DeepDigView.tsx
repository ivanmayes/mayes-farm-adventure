import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { mole } from './mole'
import { CELL, COLS, ROWS, type DeepCell, type DeepDig } from './deepDig'
import { animateMole, buildMole, useMoleModel } from './moleModel'
import { juice } from '../fx'
import { useModel } from '../../scene/useModel'
import { modelPart } from '../../scene/modelPart'

/** How far under the lowest ground nearby the slice is built, so nothing of the farm shows. */
const BELOW = 30
const CAM_DIST = 9

const LAYER_COLOUR: Record<DeepCell['layer'], string> = {
  grass: '#6f9a3e', topsoil: '#5a3d26', clay: '#9b4d2e', chert: '#8a6a4a', sand: '#b89a6a', lime: '#c9c3b0',
}
const ROCK = new THREE.Color('#8d9098')
const LIME = new THREE.Color('#cfc9b6')
const TUNNEL = new THREE.Color('#3b2615')
const SKY = new THREE.Color('#bfe3f2')

/**
 * The deep dig: the slice of ground under where the mole dug down, drawn side-on
 * deep under the farm inside a dark box, with its own camera. Cells are one
 * instanced mesh coloured per cell; roots, worms, water and the treasure sit on top.
 */
export function DeepDigView({ hm }: { hm: Heightmap }) {
  const camera = useThree((s) => s.camera)
  const parts = useMemo(() => {
    const group = new THREE.Group()
    const box = new THREE.BoxGeometry(CELL, CELL, CELL)
    const cells = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ fog: false, map: soilTexture() }), ROWS * COLS)
    // Tunnels: a round hole in each dug cell, and a bridge to each dug neighbour, so they read as burrows.
    const holes = new THREE.InstancedMesh(new THREE.CircleGeometry(CELL * 0.42, 20), new THREE.MeshBasicMaterial({ fog: false }), ROWS * COLS)
    const bridges = new THREE.InstancedMesh(new THREE.PlaneGeometry(CELL, CELL * 0.84), new THREE.MeshBasicMaterial({ fog: false }), ROWS * COLS * 2)
    // A soft dark ring round the edge of the view, like looking by lantern light.
    const vignette = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: vignetteTexture(), transparent: true, depthTest: false, depthWrite: false, fog: false }))
    vignette.renderOrder = 10
    const roots = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, CELL * 0.9, 0.05), new THREE.MeshBasicMaterial({ color: '#d9b98a', fog: false }), ROWS * COLS)
    const wormGeo = new THREE.CapsuleGeometry(0.04, 0.16, 4, 8)
    wormGeo.rotateZ(Math.PI / 2)
    const worms = new THREE.InstancedMesh(wormGeo, new THREE.MeshBasicMaterial({ color: '#f09a9a', fog: false }), 16)
    const water = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, CELL, 0.05), new THREE.MeshBasicMaterial({ color: '#4fa3d9', transparent: true, opacity: 0.75, fog: false }), ROWS * COLS)
    const treasure = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), new THREE.MeshBasicMaterial({ color: '#ffe27a', fog: false }))
    const backdrop = new THREE.Mesh(new THREE.BoxGeometry(60, 40, 60), new THREE.MeshBasicMaterial({ color: '#140d08', side: THREE.BackSide, fog: false }))
    const light = new THREE.PointLight('#fff2dd', 10, 12, 1.2)
    const m = buildMole()
    m.scale.setScalar(1.4)
    for (const im of [cells, holes, bridges, roots, worms, water]) im.frustumCulled = false
    group.add(backdrop, cells, holes, bridges, roots, worms, water, treasure, light, vignette, m)
    group.visible = false
    return { group, cells, holes, bridges, vignette, roots, worms, water, treasure, light, mole: m as THREE.Object3D }
  }, [])
  // Swap in the Blender mole once it has loaded.
  const model = useMoleModel()
  useEffect(() => {
    if (!model) return
    const m = buildMole(model)
    m.scale.setScalar(1.4)
    m.position.copy(parts.mole.position)
    m.rotation.copy(parts.mole.rotation)
    parts.group.remove(parts.mole)
    parts.group.add(m)
    parts.mole = m
  }, [model, parts])
  // The Blender root strand and worm (lying along x) once the mole kit is in.
  const kit = useModel('/models/props/molekit.glb')
  useEffect(() => {
    const root = kit && modelPart(kit, 'root_strand')
    if (root) (parts.roots as THREE.InstancedMesh).geometry = root.geometry
    const w = kit && modelPart(kit, 'worm')
    if (w) {
      const g = w.geometry.clone()
      g.translate(0, -0.115, 0)
      g.rotateZ(Math.PI / 2)
      g.deleteAttribute('color')
      ;(parts.worms as THREE.InstancedMesh).geometry = g
    }
  }, [kit, parts])
  const st = useRef({ deep: null as DeepDig | null, x0: 0, y0: 0, z0: 0, t: 0, face: 1, last: { r: 0, c: 0 }, treasureAt: mole.treasureAt })
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), c: new THREE.Color(), p: new THREE.Vector3(), q: new THREE.Quaternion(), e: new THREE.Euler(), s: new THREE.Vector3(1, 1, 1) }), [])

  useFrame((_, rawDt) => {
    const deep = mole.active ? mole.deep : null
    const s = st.current
    parts.group.visible = !!deep
    if (!deep) { s.deep = null; return }
    s.t += Math.min(rawDt, 1 / 20)
    if (s.deep !== deep) {
      // Build the slice under the lowest ground within 20 m, so no hillside pokes through.
      const { x, z } = mole.deepFrom
      let low = Infinity
      for (let dx = -20; dx <= 20; dx += 4) for (let dz = -20; dz <= 20; dz += 4) low = Math.min(low, sampleHeight(hm, x + dx, z + dz))
      s.deep = deep
      s.x0 = x
      s.z0 = z
      s.y0 = low - BELOW
      s.last = { ...deep.mole }
      parts.group.position.set(s.x0, s.y0, s.z0)
    }
    const at = (r: number, c: number, z = 0) => tmp.p.set((c - COLS / 2 + 0.5) * CELL, -r * CELL, z)

    // Cells, tunnels, roots, water. Soil glows warm round the mole (its lantern) and darkens further off.
    let nr = 0, nw = 0, nh = 0, nb = 0
    const tunnel = (r: number, c: number) => r > 1 && r < ROWS && c >= 0 && c < COLS && deep.cells[r][c].dug
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const cell = deep.cells[r][c]
      const i = r * COLS + c
      parts.cells.setMatrixAt(i, tmp.m.compose(at(r, c), tmp.q.identity(), tmp.s.set(1, 1, 1)))
      const lamp = r === 0 ? 1 : THREE.MathUtils.clamp(1.35 - Math.hypot(r - deep.mole.r, c - deep.mole.c) * 0.1, 0.4, 1.35)
      if (r === 0) tmp.c.copy(SKY)
      else if (cell.kind === 'rock') tmp.c.copy(ROCK).multiplyScalar(0.85 + cell.tone * 0.3)
      else if (cell.kind === 'lime') tmp.c.copy(LIME).multiplyScalar(0.9 + cell.tone * 0.15)
      else tmp.c.set(LAYER_COLOUR[cell.layer]).multiplyScalar(0.85 + cell.tone * 0.3)
      if (tunnel(r, c)) tmp.c.multiplyScalar(0.8)
      parts.cells.setColorAt(i, tmp.c.multiplyScalar(lamp))
      if (tunnel(r, c)) {
        tmp.c.copy(TUNNEL).multiplyScalar(lamp)
        parts.holes.setMatrixAt(nh, tmp.m.compose(at(r, c, CELL / 2 + 0.01), tmp.q.identity(), tmp.s.set(1, 1, 1)))
        parts.holes.setColorAt(nh++, tmp.c)
        if (tunnel(r, c + 1)) {
          parts.bridges.setMatrixAt(nb, tmp.m.compose(at(r, c + 0.5, CELL / 2 + 0.011), tmp.q.identity(), tmp.s.set(1, 1, 1)))
          parts.bridges.setColorAt(nb++, tmp.c)
        }
        if (tunnel(r + 1, c)) {
          tmp.q.setFromAxisAngle(Z_AXIS, Math.PI / 2)
          parts.bridges.setMatrixAt(nb, tmp.m.compose(at(r + 0.5, c, CELL / 2 + 0.011), tmp.q, tmp.s.set(1, 1, 1)))
          parts.bridges.setColorAt(nb++, tmp.c)
          tmp.q.identity()
        }
      }
      if (cell.root && !(cell.dug && cell.chewed)) {
        tmp.q.setFromEuler(tmp.e.set(0, 0, (cell.tone - 0.5) * 0.8))
        parts.roots.setMatrixAt(nr++, tmp.m.compose(at(r, c, CELL / 2 + 0.03), tmp.q, tmp.s.set(cell.chewed ? 0.5 : 1, 1, 1)))
      }
      if (deep.water.has(`${r},${c}`)) parts.water.setMatrixAt(nw++, tmp.m.compose(at(r, c, CELL / 2 + 0.04), tmp.q.identity(), tmp.s.set(1, 1, 1)))
    }
    parts.roots.count = nr
    parts.water.count = nw
    parts.holes.count = nh
    parts.bridges.count = nb
    parts.holes.instanceMatrix.needsUpdate = parts.bridges.instanceMatrix.needsUpdate = true
    if (parts.holes.instanceColor) parts.holes.instanceColor.needsUpdate = true
    if (parts.bridges.instanceColor) parts.bridges.instanceColor.needsUpdate = true
    parts.cells.instanceMatrix.needsUpdate = parts.roots.instanceMatrix.needsUpdate = parts.water.instanceMatrix.needsUpdate = true
    if (parts.cells.instanceColor) parts.cells.instanceColor.needsUpdate = true

    // Worms wriggle in their cells, in front of the soil.
    deep.worms.forEach((w, i) => {
      if (i >= 16) return
      tmp.q.setFromEuler(tmp.e.set(0, 0, Math.sin(s.t * 5 + i) * 0.4))
      parts.worms.setMatrixAt(i, tmp.m.compose(at(w.r, w.c, CELL / 2 + 0.05), tmp.q, tmp.s.set(1, 1, 1)))
    })
    parts.worms.count = Math.min(16, deep.worms.length)
    parts.worms.instanceMatrix.needsUpdate = true

    // The treasure twinkles until it's found; then a burst of gold sparkles where it was.
    const t = deep.treasure
    if (t && mole.treasureAt !== s.treasureAt) {
      s.treasureAt = mole.treasureAt
      const p = at(t.r, t.c, CELL / 2 + 0.1)
      juice.sparkles(s.x0 + p.x, s.y0 + p.y, s.z0 + p.z, 24, '#ffe27a', 2.2)
      juice.popup(s.x0 + p.x, s.y0 + p.y + 0.5, s.z0 + p.z, 'Treasure!', '', '#ffe27a')
    }
    parts.treasure.visible = !!t && !deep.found
    if (t) {
      parts.treasure.position.copy(at(t.r, t.c, CELL / 2 + 0.08))
      parts.treasure.rotation.y = s.t * 2
      parts.treasure.scale.setScalar(0.8 + 0.25 * Math.sin(s.t * 6))
    }

    // The mole, side-on, facing the way it last dug.
    const { r, c } = deep.mole
    if (c !== s.last.c) s.face = Math.sign(c - s.last.c)
    const down = r > s.last.r ? 1 : r < s.last.r ? -1 : 0
    s.last = { r, c }
    const m = parts.mole
    m.position.copy(at(r, c, 0.2)).y -= 0.12
    m.rotation.set(down * 0.6 * s.face, (s.face * Math.PI) / 2, 0, 'YXZ')
    animateMole(m, s.t, { dig: 1, sniff: 0.6 })
    parts.light.position.set(m.position.x, m.position.y + 1, 3)

    // Side-on camera on the whole slice.
    const cx = s.x0, cy = s.y0 - (ROWS * CELL) / 2 + CELL
    // A small jolt when a treasure turns up.
    const jolt = mole.time - mole.treasureAt < 0.4 ? (0.4 - (mole.time - mole.treasureAt)) * 0.15 : 0
    camera.position.set(cx + Math.sin(s.t * 57) * jolt, cy + 0.4 + Math.sin(s.t * 49) * jolt, s.z0 + CAM_DIST)
    camera.lookAt(cx, cy, s.z0)
    // The vignette sits just in front of the camera, facing it.
    parts.vignette.position.set(0, cy - s.y0 + 0.4 - 0.04, CAM_DIST - 0.6)
    parts.vignette.lookAt(parts.vignette.position.x + s.x0, camera.position.y, camera.position.z)
    const pc = camera as THREE.PerspectiveCamera
    const vh = 2 * 0.6 * Math.tan(THREE.MathUtils.degToRad((pc.fov ?? 60) / 2)) * 1.02
    parts.vignette.scale.set(vh * (pc.aspect ?? 1.6), vh, 1)
  })

  return <primitive object={parts.group} />
}

const Z_AXIS = new THREE.Vector3(0, 0, 1)

/** Soil grain: speckles and a few pebbles, greys round white, tinted by each cell's colour. */
function soilTexture() {
  const size = 64
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const g = cv.getContext('2d')!
  g.fillStyle = '#e6e6e6'
  g.fillRect(0, 0, size, size)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 260; i++) {
    const v = 170 + Math.floor(rnd() * 85)
    g.fillStyle = `rgb(${v},${v},${v})`
    g.fillRect(Math.floor(rnd() * size), Math.floor(rnd() * size), 1 + Math.floor(rnd() * 2), 1)
  }
  for (let i = 0; i < 5; i++) {
    const x = rnd() * size, y = rnd() * size, r = 1.5 + rnd() * 2.5
    g.fillStyle = 'rgb(255,255,255)'
    g.beginPath(); g.ellipse(x, y, r, r * 0.75, rnd() * 3, 0, Math.PI * 2); g.fill()
    g.fillStyle = 'rgba(120,120,120,0.6)'
    g.beginPath(); g.ellipse(x + 0.6, y + 0.8, r * 0.9, r * 0.5, 0, 0, Math.PI); g.fill()
  }
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.magFilter = THREE.NearestFilter
  return t
}

/** Clear in the middle, soft dark brown at the edges. */
function vignetteTexture() {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 150
  const g = cv.getContext('2d')!
  const grad = g.createRadialGradient(128, 75, 40, 128, 75, 150)
  grad.addColorStop(0, 'rgba(20,12,6,0)')
  grad.addColorStop(0.6, 'rgba(20,12,6,0.25)')
  grad.addColorStop(1, 'rgba(20,12,6,0.85)')
  g.fillStyle = grad
  g.fillRect(0, 0, 256, 150)
  return new THREE.CanvasTexture(cv)
}
