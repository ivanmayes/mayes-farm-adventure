import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { mole } from './mole'
import { CELL, COLS, ROWS, type DeepCell, type DeepDig } from './deepDig'
import { animateMole, buildMole, useMoleModel } from './moleModel'

/** How far under the lowest ground nearby the slice is built, so nothing of the farm shows. */
const BELOW = 30
const CAM_DIST = 9

const LAYER_COLOUR: Record<DeepCell['layer'], string> = {
  grass: '#6f9a3e', topsoil: '#5a3d26', clay: '#9b4d2e', chert: '#8a6a4a', sand: '#b89a6a', lime: '#c9c3b0',
}
const ROCK = new THREE.Color('#8d9098')
const LIME = new THREE.Color('#cfc9b6')
const TUNNEL = new THREE.Color('#24170e')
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
    const cells = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ fog: false }), ROWS * COLS)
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
    for (const im of [cells, roots, worms, water]) im.frustumCulled = false
    group.add(backdrop, cells, roots, worms, water, treasure, light, m)
    group.visible = false
    return { group, cells, roots, worms, water, treasure, light, mole: m as THREE.Object3D }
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
  const st = useRef({ deep: null as DeepDig | null, x0: 0, y0: 0, z0: 0, t: 0, face: 1, last: { r: 0, c: 0 } })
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

    // Cells, roots, water.
    let nr = 0, nw = 0
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const cell = deep.cells[r][c]
      const i = r * COLS + c
      parts.cells.setMatrixAt(i, tmp.m.compose(at(r, c), tmp.q.identity(), tmp.s.set(1, 1, 1)))
      if (r === 0) tmp.c.copy(SKY)
      else if (cell.dug && r > 1) tmp.c.copy(TUNNEL)
      else if (cell.kind === 'rock') tmp.c.copy(ROCK).multiplyScalar(0.85 + cell.tone * 0.3)
      else if (cell.kind === 'lime') tmp.c.copy(LIME).multiplyScalar(0.9 + cell.tone * 0.15)
      else tmp.c.set(LAYER_COLOUR[cell.layer]).multiplyScalar(0.85 + cell.tone * 0.3)
      parts.cells.setColorAt(i, tmp.c)
      if (cell.root && !(cell.dug && cell.chewed)) {
        tmp.q.setFromEuler(tmp.e.set(0, 0, (cell.tone - 0.5) * 0.8))
        parts.roots.setMatrixAt(nr++, tmp.m.compose(at(r, c, CELL / 2 + 0.03), tmp.q, tmp.s.set(cell.chewed ? 0.5 : 1, 1, 1)))
      }
      if (deep.water.has(`${r},${c}`)) parts.water.setMatrixAt(nw++, tmp.m.compose(at(r, c, CELL / 2 + 0.04), tmp.q.identity(), tmp.s.set(1, 1, 1)))
    }
    parts.roots.count = nr
    parts.water.count = nw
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

    // The treasure twinkles until it's found.
    const t = deep.treasure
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
    camera.position.set(cx, cy + 0.4, s.z0 + CAM_DIST)
    camera.lookAt(cx, cy, s.z0)
  })

  return <primitive object={parts.group} />
}
