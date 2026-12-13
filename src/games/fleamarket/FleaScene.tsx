/**
 * Moomoo's Flea Market on the workshop floor: the taped grid, the door threshold, the furniture
 * (simple shapes per piece type, the treasure glowing), Moomoo, the hint marker, and the
 * top-down camera while a run is on. Reads `flea` (state.ts); builds the room's meshes when a
 * new order comes in (no React state per frame).
 */
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { registerGameState } from '../../debug/testHooks'
import { layout } from '../../world/layout'
import { groundRadius, groundUnder } from '../../scene/Buildings'
import { world } from '../../world/store'
import { CELL, SHOP, cellLocal, localToWorld } from './board'
import { flea } from './state'
import { fleaState } from './flea'
import { DIRS, SHAPES, type FleaSession, type ShapeId } from './rules'
import { buildMoomoo } from './moomoo'

/** Height and colours per piece type: body, top, trim. */
const LOOK: Record<ShapeId, { h: number; body: string; top: string; trim: string }> = {
  box: { h: 0.6, body: '#b98a52', top: '#d2a76a', trim: '#7a5532' },
  bench: { h: 0.5, body: '#7d5a3c', top: '#a37a52', trim: '#5a3e28' },
  dresser: { h: 1.0, body: '#6f8f7a', top: '#8fb39a', trim: '#e8dcc0' },
  couch: { h: 0.7, body: '#5d7fb0', top: '#8eaad6', trim: '#3f5a85' },
  shelf: { h: 1.5, body: '#8a5a3b', top: '#a8754e', trim: '#d8463b' },
  table: { h: 0.75, body: '#a46f43', top: '#c98d57', trim: '#f3e5c8' },
  sofaL: { h: 0.7, body: '#c9772f', top: '#e9a35e', trim: '#8f4f1b' },
  sofaJ: { h: 0.7, body: '#8a5fb0', top: '#b38dd6', trim: '#5f3f85' },
  piano: { h: 1.05, body: '#2b2a30', top: '#46454d', trim: '#f4f1e8' },
}
const TREASURE = { body: '#e0a526', top: '#ffd45c', glow: '#ffb300' }
/** Board group sits on the floor, just over the floor mesh. */
const LIFT = 0.075
const UP = new THREE.Vector3(0, 1, 0)

interface PieceView { g: THREE.Group; shown: THREE.Vector2; gone: number }

/** A piece's group: one block per square, bridged to its neighbours, lid on top, a few details. */
function buildPiece(s: ShapeId, treasure: boolean, mats: Map<string, THREE.Material>, geos: THREE.BufferGeometry[]) {
  const look = LOOK[s]
  const mat = (c: string, glow = 0) => {
    const k = `${c}:${glow}`
    if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, emissive: glow ? c : '#000000', emissiveIntensity: glow }))
    return mats.get(k)!
  }
  const box = (w: number, h: number, d: number) => { const b = new THREE.BoxGeometry(w, h, d); geos.push(b); return b }
  const g = new THREE.Group()
  const cells = SHAPES[s]
  const has = (a: number, b: number) => cells.some((c) => c[0] === a && c[1] === b)
  const h = treasure ? 0.9 : look.h
  const body = treasure ? mat(TREASURE.body, 0.35) : mat(look.body)
  const top = treasure ? mat(TREASURE.top, 0.6) : mat(look.top)
  const trim = mat(look.trim)
  const inset = 0.1
  const size = CELL - inset * 2
  // In the piece's own frame, square (a, b) is at local u = b*CELL, v = -a*CELL (see board.ts).
  const at = (a: number, b: number) => new THREE.Vector3(b * CELL, 0, -a * CELL)
  for (const [a, b] of cells) {
    const p = at(a, b)
    const m = new THREE.Mesh(box(size, h, size), body)
    m.position.set(p.x, h / 2, p.z)
    const lid = new THREE.Mesh(box(size * 0.86, 0.06, size * 0.86), top)
    lid.position.set(p.x, h + 0.03, p.z)
    g.add(m, lid)
    // Bridges to the right (+a) and down (+b) neighbours, so a piece reads as one thing.
    if (has(a + 1, b)) { const q = new THREE.Mesh(box(size, h, inset * 2 + 0.02), body); q.position.set(p.x, h / 2, p.z - CELL / 2); const l = new THREE.Mesh(box(size * 0.86, 0.06, inset * 2 + 0.3), top); l.position.set(p.x, h + 0.03, p.z - CELL / 2); g.add(q, l) }
    if (has(a, b + 1)) { const q = new THREE.Mesh(box(inset * 2 + 0.02, h, size), body); q.position.set(p.x + CELL / 2, h / 2, p.z); const l = new THREE.Mesh(box(inset * 2 + 0.3, 0.06, size * 0.86), top); l.position.set(p.x + CELL / 2, h + 0.03, p.z); g.add(q, l) }
    // Details that read from above.
    if (!treasure) {
      if (s === 'couch' || s === 'sofaL' || s === 'sofaJ' || s === 'bench') {
        const c = new THREE.Mesh(box(size * 0.7, 0.12, size * 0.7), trim); c.position.set(p.x, h + 0.09, p.z); g.add(c)
      } else if (s === 'shelf') {
        for (let k = -2; k <= 2; k++) { const bk = new THREE.Mesh(box(0.12, 0.08, size * 0.7), mat(['#d8463b', '#3b7dd8', '#e3b23c', '#4caf6a', '#9b59b6'][(k + 2 + a + b) % 5])); bk.position.set(p.x + k * 0.18, h + 0.1, p.z); g.add(bk) }
      } else if (s === 'dresser') {
        const k = new THREE.Mesh(box(0.08, 0.08, 0.3), trim); k.position.set(p.x + size / 2, h * 0.6, p.z); g.add(k)
      } else if (s === 'piano') {
        if (b === 0) { const keys = new THREE.Mesh(box(0.28, 0.05, size), trim); keys.position.set(p.x - size / 2 + 0.14, h + 0.07, p.z); g.add(keys) }
      } else if (s === 'table') {
        const plate = new THREE.Mesh(box(0.34, 0.03, 0.34), trim); plate.position.set(p.x, h + 0.075, p.z); g.add(plate)
      } else if (s === 'box') {
        const band = new THREE.Mesh(box(size * 1.01, 0.07, 0.1), trim); band.position.set(p.x, h + 0.04, p.z); g.add(band)
      }
    }
  }
  if (treasure) {
    // A price tag on a string, and a soft light so it glows on the floor.
    const tag = new THREE.Mesh(box(0.32, 0.02, 0.2), mat('#fff6d8', 0.4))
    tag.name = 'tag'
    tag.position.set(0, h + 0.5, 0)
    const light = new THREE.PointLight(TREASURE.glow, 2.5, 3.5, 2)
    light.position.set(0, h + 0.4, 0)
    g.add(tag, light)
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
  return g
}

/** The taped grid, a mat under it, and yellow-black stripes in the door rows. */
function buildFloor(s: FleaSession, geos: THREE.BufferGeometry[], mats: THREE.Material[]) {
  const g = new THREE.Group()
  const { W, H, door } = s.room
  const add = (w: number, d: number, c: string, u: number, v: number, y = 0) => {
    const geo = new THREE.PlaneGeometry(w, d); geos.push(geo)
    const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }); mats.push(m)
    const o = new THREE.Mesh(geo, m)
    o.rotation.x = -Math.PI / 2
    o.position.set(u, y, v)
    o.receiveShadow = true
    g.add(o)
  }
  const c0 = cellLocal(H, 0, 0), c1 = cellLocal(H, W - 1, H - 1)
  const mu = (c0.u + c1.u) / 2, mv = (c0.v + c1.v) / 2
  add(H * CELL + 0.3, W * CELL + 0.3, '#8d8578', mu, mv, 0)
  for (let x = 0; x <= W; x++) add(H * CELL, 0.05, '#e9d9a8', mu, cellLocal(H, x - 0.5, 0).v, 0.005)
  for (let y = 0; y <= H; y++) add(0.05, W * CELL, '#e9d9a8', cellLocal(H, 0, y - 0.5).u, mv, 0.005)
  // Door rows: hazard stripes on the threshold the treasure leaves over.
  for (let y = door[0]; y <= door[1]; y++) {
    const c = cellLocal(H, -1, y)
    for (let k = 0; k < 4; k++) add(CELL / 4 - 0.02, CELL * 0.7, k % 2 ? '#222222' : '#f2c53d', c.u - CELL * 3 / 8 + k * CELL / 4, c.v + 0.1, 0.004)
  }
  return g
}

export function FleaScene({ hm }: { hm: Heightmap }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const y0 = useMemo(() => {
    const b = layout.buildings.find((x) => x.id === 'shop')!
    return groundUnder(hm, b, groundRadius(b)) + LIFT
  }, [hm])
  const board = useMemo(() => {
    const g = new THREE.Group()
    g.name = 'flea-board'
    g.visible = false
    return g
  }, [])
  const moo = useMemo(() => buildMoomoo(), [])
  const hintMark = useMemo(() => {
    const g = new THREE.Group()
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 28), new THREE.MeshBasicMaterial({ color: '#7cf0ff', transparent: true, opacity: 0.85, depthWrite: false }))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.02
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.45, 12), new THREE.MeshBasicMaterial({ color: '#7cf0ff' }))
    arrow.name = 'arrow'
    arrow.position.y = 1.7
    g.add(ring, arrow)
    g.visible = false
    return g
  }, [])
  // A warm work light over the board, so the furniture's colours read inside the shed.
  const lamp = useMemo(() => new THREE.PointLight('#fff1d6', 28, 16, 1.6), [])
  const view = useMemo(() => ({
    session: null as FleaSession | null,
    pieces: [] as PieceView[],
    room: new THREE.Group(),
    geos: [] as THREE.BufferGeometry[],
    mats: [] as THREE.Material[],
    pieceMats: new Map<string, THREE.Material>(),
    moo: new THREE.Vector2(),
    step: 0,
    reach: 0,
    cam: { on: false, near: 0.5, pos: new THREE.Vector3(), look: new THREE.Vector3(), target: new THREE.Vector3(), tmp: new THREE.Vector3() },
  }), [])

  useEffect(() => {
    board.add(view.room, moo.root, hintMark, lamp)
    return () => {
      clearRoom()
      moo.dispose()
      hintMark.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => registerGameState('flea', fleaState), [])

  function clearRoom() {
    view.room.clear()
    view.geos.forEach((g) => g.dispose())
    view.mats.forEach((m) => m.dispose())
    view.pieceMats.forEach((m) => m.dispose())
    view.geos = []
    view.mats = []
    view.pieceMats.clear()
    view.pieces = []
  }

  function buildRoom(s: FleaSession) {
    clearRoom()
    view.room.add(buildFloor(s, view.geos, view.mats))
    view.pieces = s.pieces.map((p, i) => {
      const g = buildPiece(p.s, i === 0, view.pieceMats, view.geos)
      view.room.add(g)
      return { g, shown: new THREE.Vector2(p.x, p.y), gone: 0 }
    })
    view.moo.set(s.moo.x, s.moo.y)
  }

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const s = flea.session
    const on = flea.active && !!s
    board.visible = on
    if (!on || !s) {
      if (view.cam.on) {
        view.cam.on = false
        camera.near = view.cam.near
        camera.updateProjectionMatrix()
      }
      if (view.session) { view.session = null; clearRoom() }
      return
    }
    if (view.session !== s) {
      view.session = s
      buildRoom(s)
      const mid = cellLocal(s.room.H, (s.room.W - 1) / 2, (s.room.H - 1) / 2)
      lamp.position.set(mid.u, 3.2, mid.v)
    }
    const { H } = s.room
    board.position.set(SHOP.x, y0, SHOP.z)
    board.rotation.set(0, SHOP.rot, 0)
    const ease = 1 - Math.exp(-dt * 16)
    const t = clock.elapsedTime

    // Furniture slides to its square; a bonk wobbles it; the sold treasure rolls out the door and shrinks.
    s.pieces.forEach((p, i) => {
      const v = view.pieces[i]
      if (!v) return
      v.shown.x += (p.x - v.shown.x) * ease
      v.shown.y += (p.y - v.shown.y) * ease
      if (p.gone) v.gone = Math.min(1, v.gone + dt * 1.4)
      else v.gone = 0
      const l = cellLocal(H, v.shown.x - v.gone * 1.5, v.shown.y)
      v.g.position.set(l.u, 0, l.v)
      const w = flea.wobble[i] ?? 0
      v.g.rotation.y = w > 0 ? Math.sin(w * 60) * 0.05 * (w / 0.35) : 0
      v.g.scale.setScalar(1 - v.gone * 0.9)
      v.g.visible = v.gone < 1
      if (i === 0) {
        const tag = v.g.getObjectByName('tag')
        if (tag) { tag.rotation.z = Math.sin(t * 2.4) * 0.25; tag.position.y = 1.4 + Math.sin(t * 3) * 0.05 }
      }
    })

    // Moomoo walks square to square, faces where she last stepped, reaches out when holding.
    const mx = s.moo.x, my = s.moo.y
    const dist = Math.hypot(mx - view.moo.x, my - view.moo.y)
    view.moo.x += (mx - view.moo.x) * ease
    view.moo.y += (my - view.moo.y) * ease
    view.step = dist > 0.02 ? (view.step + dt * 4) % 1 : 0
    moo.setStep(view.step)
    view.reach += ((s.grab >= 0 || s.hands ? 1 : 0) - view.reach) * (1 - Math.exp(-dt * 12))
    moo.setReach(view.reach)
    const ml = cellLocal(H, view.moo.x, view.moo.y)
    moo.root.position.set(ml.u, 0, ml.v)
    // Facing (fx, fy) on the board is local (u, v) = (fy, -fx). Holding a piece, she faces it (and walks backwards).
    const hold = s.grab >= 0 ? DIRS.find(([dx, dy]) => s.pieceAt(mx + dx, my + dy) === s.grab) : undefined
    const [fx, fy] = hold ?? [s.moo.fx, s.moo.fy]
    const want = Math.atan2(fy, -fx)
    let d = want - moo.root.rotation.y
    d = Math.atan2(Math.sin(d), Math.cos(d))
    moo.root.rotation.y += d * (1 - Math.exp(-dt * 14))

    // Hint: a ring where to stand and an arrow the way to go.
    const h = flea.hint
    hintMark.visible = !!h
    if (h) {
      const hl = cellLocal(H, h.stand.x, h.stand.y)
      hintMark.position.set(hl.u, 0, hl.v)
      const arrow = hintMark.getObjectByName('arrow')!
      // The cone's tip (+y) turns to point along the move: board (dx, dy) is local (u, v) = (dy, -dx).
      arrow.quaternion.setFromUnitVectors(UP, view.cam.tmp.set(h.dy, 0, -h.dx))
      arrow.position.y = 1.7 + Math.sin(t * 5) * 0.08
    }

    // Camera: straight down the board, tipped 15 degrees toward the bottom edge, whole room in view.
    // The near plane cuts away the roof and the top of the walls.
    if (world().mode !== 'walk') world().setMode('walk')
    const aspect = camera.aspect || 16 / 9
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const spanAcross = (H + 1.6) * CELL, spanAlong = (s.room.W + 2.2) * CELL
    const dist0 = Math.max(spanAcross / 2 / tan, spanAlong / 2 / (tan * aspect)) * 1.05
    const c = cellLocal(H, (s.room.W - 2) / 2 + 0.15 * (view.moo.x - (s.room.W - 1) / 2), (H - 1) / 2 + 0.1 * (view.moo.y - (H - 1) / 2))
    const tilt = THREE.MathUtils.degToRad(15)
    const look = localToWorld(c.u, c.v)
    const eye = localToWorld(c.u + Math.sin(tilt) * dist0, c.v)
    view.cam.look.set(look.x, y0, look.z)
    const target = view.cam.target.set(eye.x, y0 + Math.cos(tilt) * dist0, eye.z)
    if (!view.cam.on) {
      view.cam.on = true
      view.cam.near = camera.near
      view.cam.pos.copy(target)
    } else view.cam.pos.lerp(target, 1 - Math.exp(-dt * 4))
    camera.position.copy(view.cam.pos)
    camera.lookAt(view.cam.look)
    const near = Math.max(0.5, Math.cos(tilt) * dist0 - 3.6)
    if (Math.abs(camera.near - near) > 0.01) { camera.near = near; camera.updateProjectionMatrix() }
  })

  return <primitive object={board} />
}
