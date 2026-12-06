import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { frameInput } from '../../controls/frameInput'
import { player } from '../../player/motor'
import { registerGameState } from '../../debug/testHooks'
import { getTarget } from '../targets'
import { balloonId, MARKS_KEPT, rangeSession, rangeState, switchRangeTool, TIN_ID } from './range'
import { rangeSpots, BOARD_BALE_BACK } from './spots'
import { useHelper } from './helper'
import { BOARD, HELPERS, LAYOUT, TIN } from './rules'

/**
 * The Hay Bale Range's props (bales, plank and posts modelled in Blender): a bale
 * backstop, bales behind the bullseyes, the can plank on sawhorses, T-posts for
 * the balloons, the clothesline with its pie tin, a wind sock, the helper sign
 * and the firing line. The targets themselves are drawn by <Games/>; this draws
 * the tin and the hit marks. Also swaps slingshot and blaster on Q / pad B.
 */

const mat = {
  hay: new THREE.MeshStandardMaterial({ color: '#d8a640', roughness: 0.95, flatShading: true }),
  hayEnd: new THREE.MeshStandardMaterial({ color: '#c08a2c', roughness: 1 }),
  wood: new THREE.MeshStandardMaterial({ color: '#8a6440', roughness: 0.9, flatShading: true }),
  plank: new THREE.MeshStandardMaterial({ color: '#a47a4e', roughness: 0.85, flatShading: true }),
  tpost: new THREE.MeshStandardMaterial({ color: '#2f5b3b', roughness: 0.6, metalness: 0.3, flatShading: true }),
  tip: new THREE.MeshStandardMaterial({ color: '#f2f0ea', roughness: 0.6 }),
  tin: new THREE.MeshStandardMaterial({ color: '#d4dadd', metalness: 0.75, roughness: 0.3, side: THREE.DoubleSide }),
  pole: new THREE.MeshStandardMaterial({ color: '#9aa3a7', metalness: 0.6, roughness: 0.4 }),
  sock: new THREE.MeshStandardMaterial({ color: '#f08a24', roughness: 0.7, side: THREE.DoubleSide, flatShading: true }),
  mark: new THREE.MeshBasicMaterial({ color: '#2a1d12' }),
  chalk: new THREE.MeshStandardMaterial({ color: '#f4efe2', roughness: 0.9 }),
}
const lineMat = new THREE.LineBasicMaterial({ color: '#efeae0' })
const stringMat = new THREE.LineBasicMaterial({ color: '#5a5550' })

const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rz = 0) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
  o.position.set(x, y, z)
  o.rotation.z = rz
  o.castShadow = o.receiveShadow = true
  return o
}

/** A painted sign: a canvas texture on a board. */
function signTexture(lines: string[]) {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 256
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#7d1d16'; ctx.fillRect(0, 0, 512, 256)
  ctx.strokeStyle = '#f4efe2'; ctx.lineWidth = 10; ctx.strokeRect(14, 14, 484, 228)
  ctx.fillStyle = '#f4efe2'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  lines.forEach((t, i) => {
    ctx.font = `900 ${i === 0 ? 64 : 46}px Nunito, sans-serif`
    ctx.fillText(t, 256, lines.length === 1 ? 128 : 84 + i * 92)
  })
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

const FARM_PROPS_URL = '/models/props/farmprops.glb'
const GEAR_URL = '/models/props/gear.glb'

/** A copy of a named model piece at the origin, casting and taking shadows. */
function piece(scene: THREE.Object3D, name: string) {
  const src = scene.getObjectByName(name)
  const o = src ? src.clone(true) : new THREE.Group()
  o.position.set(0, 0, 0)
  o.rotation.set(0, 0, 0)
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = m.receiveShadow = true })
  return o
}

/**
 * The range's wood and hay from the Blender models: the round bales (farmprops.glb, 0.75 m
 * radius, 1.2 m long along x) and the can plank and posts (gear.glb, weathered planks and
 * round posts). Until they load the range just lacks them.
 */
function RangeWood({ spots }: { spots: ReturnType<typeof rangeSpots> }) {
  const farm = useGLTF(FARM_PROPS_URL).scene
  const gear = useGLTF(GEAR_URL).scene
  const g = useMemo(() => {
    const g = new THREE.Group()
    const { radius: r, length: l } = LAYOUT.backstop
    const baleAt = (x: number, y: number, z: number, axis: 'x' | 'z') => {
      const b = piece(farm, 'bale')
      b.scale.set(l / 1.2, r / 0.75, r / 0.75)
      b.position.set(x, y, z)
      if (axis === 'z') b.rotation.y = Math.PI / 2
      g.add(b)
    }
    for (const b of spots.backstop) baleAt(b.x, b.y, b.z, 'x')
    for (const b of spots.boards) baleAt(b.x, b.ground, b.z - BOARD_BALE_BACK, 'z')
    // The can plank: a gear plank turned across the lane.
    const p = spots.plank, top = spots.plankTop
    const plank = piece(gear, 'plank_1')
    plank.rotation.y = Math.PI / 2
    plank.scale.set(0.26 / 0.28, 0.05 / 0.06, LAYOUT.plank.halfWidth * 2)
    plank.position.set(p.x, top, p.z)
    g.add(plank)
    const post = (x: number, y: number, z: number, h: number, w: number) => {
      const o = piece(gear, 'post')
      o.scale.set(w / 0.16, h, w / 0.16)
      o.position.set(x, y, z)
      g.add(o)
    }
    for (const s of [spots.line.west, spots.line.east]) post(s.x, s.y, s.z, LAYOUT.line.y + 0.15, 0.16)
    const sg = { x: spots.start.x - 5.5, y: spots.start.y, z: spots.start.z + 3 }
    for (const s of [-1, 1]) post(sg.x + s * 1.1, sg.y, sg.z + 0.05, 2.3, 0.12)
    return g
  }, [farm, gear, spots])
  return <primitive object={g} />
}

export function RangeScene({ hm }: { hm: Heightmap }) {
  const spots = useMemo(() => rangeSpots(hm), [hm])

  // Everything that doesn't move, built once.
  const statics = useMemo(() => {
    const g = new THREE.Group()
    // Bales, the can plank and the wooden posts come from Blender models (<RangeWood/>).
    // Two sawhorses under the plank.
    const p = spots.plank, top = spots.plankTop
    for (const sx of [-0.85, 0.85]) {
      const h = top - 0.05 - p.y
      g.add(box(0.08, 0.08, 0.5, mat.wood, p.x + sx, top - 0.09, p.z))
      for (const s of [-1, 1]) {
        const leg = box(0.06, h / Math.cos(0.25) + 0.05, 0.06, mat.wood, p.x + sx, p.y + h / 2, p.z + s * h * Math.tan(0.25) / 2)
        leg.rotation.set(s * 0.25, 0, 0)
        g.add(leg)
      }
    }
    // T-posts for the balloons.
    for (const t of spots.balloonPosts) {
      g.add(box(0.06, LAYOUT.balloons.postTop, 0.04, mat.tpost, t.x, t.y + LAYOUT.balloons.postTop / 2, t.z))
      g.add(box(0.065, 0.08, 0.045, mat.tip, t.x, t.y + LAYOUT.balloons.postTop - 0.04, t.z))
    }
    // Clothesline posts and line.
    const { west, east } = spots.line
    const lineY = (s: { y: number }) => s.y + LAYOUT.line.y
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(west.x, lineY(west), west.z), new THREE.Vector3(east.x, lineY(east), east.z),
    ]), lineMat)
    g.add(line)
    // Wind sock pole.
    const w = spots.windSock
    g.add(box(0.07, 3, 0.07, mat.pole, w.x, w.y + 1.5, w.z))
    // Firing line: a chalked board on the ground.
    g.add(box(3.2, 0.03, 0.12, mat.chalk, spots.start.x, spots.start.y + 0.015, spots.start.z - 2.6))
    // Range sign on two posts off the west side of the approach, clear of the lane view.
    const sg = { x: spots.start.x - 5.5, y: spots.start.y, z: spots.start.z + 3 }
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshStandardMaterial({ map: signTexture(['Hay Bale Range']), roughness: 0.8, side: THREE.DoubleSide }))
    board.position.set(sg.x, sg.y + 1.75, sg.z)
    g.add(board)
    return g
  }, [spots])

  // The helper sign shows the current level.
  const helper = useHelper((s) => s.level)
  const helperSign = useMemo(() => {
    const g = new THREE.Group()
    const s = spots.sign
    g.add(box(0.09, 1.3, 0.09, mat.wood, s.x, s.y + 0.65, s.z))
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.5), new THREE.MeshStandardMaterial({ map: signTexture(['Helper', HELPERS[helper].name]), roughness: 0.8, side: THREE.DoubleSide }))
    face.position.set(s.x, s.y + 1.35, s.z + 0.06)
    g.add(face)
    return g
  }, [spots, helper])
  useEffect(() => () => helperSign.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    o.geometry.dispose()
    const m = o.material as THREE.MeshStandardMaterial
    if (m !== mat.wood) { m.map?.dispose(); m.dispose() }
  }), [helperSign])

  // Things that move: the tin, balloon strings, the wind sock, hit marks.
  const tin = useMemo(() => {
    const g = new THREE.Group()
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(TIN.radius, TIN.radius * 0.85, 0.04, 20), mat.tin)
    disc.rotation.x = Math.PI / 2
    g.add(disc)
    const str = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, TIN.radius, 0), new THREE.Vector3(0, LAYOUT.line.y - LAYOUT.line.tinY, 0)]), stringMat)
    g.add(str)
    g.visible = false
    return g
  }, [])
  const strings = useMemo(() => spots.balloonPosts.map(() => {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), stringMat)
    l.frustumCulled = false
    return l
  }), [spots])
  const sock = useMemo(() => {
    const g = new THREE.Group()
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 1, 10, 1, true), mat.sock)
    cone.rotation.z = Math.PI / 2
    cone.position.x = 0.5
    g.add(cone)
    g.position.set(spots.windSock.x, spots.windSock.y + 2.9, spots.windSock.z)
    return g
  }, [spots])
  // A grey veil over a bullseye while it rests after scoring (BOARD_REST), fading as it gets ready.
  const veils = useMemo(() => spots.boards.map((b) => {
    const v = new THREE.Mesh(new THREE.CircleGeometry(BOARD.radius * 1.02, 32), new THREE.MeshBasicMaterial({ color: '#6b6b6b', transparent: true, opacity: 0.55, depthWrite: false }))
    v.position.set(b.x, b.y, b.z + 0.02)
    v.visible = false
    return v
  }), [spots])
  const marks = useMemo(() => Array.from({ length: spots.boards.length * MARKS_KEPT }, () => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.03, 10), mat.mark)
    m.visible = false
    return m
  }), [spots])
  const balloonIds = useMemo(() => spots.balloonPosts.map((_, i) => balloonId(i)), [spots])

  useEffect(() => registerGameState('range', rangeState), [])

  const swayT = useRef(0)
  useFrame((_, dt) => {
    swayT.current += dt
    const s = rangeSession()
    // Q / pad B is also the trampoline seat drop: only one of them takes it.
    if (s && frameInput.actions.has('seatDrop') && !player.motor?.bouncing) switchRangeTool()

    const t = getTarget(TIN_ID)
    tin.visible = !!t?.up
    if (t) tin.position.set(t.x, t.y, t.z)

    spots.balloonPosts.forEach((post, i) => {
      const b = getTarget(balloonIds[i])
      const l = strings[i]
      l.visible = !!b?.up
      if (!b?.up) return
      const pos = l.geometry.attributes.position as THREE.BufferAttribute
      pos.setXYZ(0, post.x, post.y + LAYOUT.balloons.postTop, post.z)
      pos.setXYZ(1, b.x, b.y - b.radius * 1.1, b.z)
      pos.needsUpdate = true
    })

    // The sock points downwind and fills with the wind; limp when still.
    const wind = s?.wind ?? 0
    const k = Math.min(1, Math.abs(wind) / 1.4)
    sock.rotation.y = wind < 0 ? Math.PI : 0
    sock.rotation.z = -(1 - k) * 1.2 + Math.sin(swayT.current * 2.3) * 0.05 * k
    sock.scale.set(0.6 + 0.4 * k, 1, 1)

    spots.boards.forEach((b, i) => {
      const rest = s?.boardRest[`range:board:${b.id}`] ?? 0
      veils[i].visible = rest > 0
      ;(veils[i].material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.min(1, rest / 0.6)
    })

    let m = 0
    if (s) {
      for (const b of spots.boards) {
        for (const h of s.marks[b.id]) {
          const mk = marks[m++]
          if (!mk) break
          mk.visible = true
          mk.position.set(b.x + h.x, b.y + h.y, b.z + 0.012)
        }
      }
    }
    for (; m < marks.length; m++) marks[m].visible = false
  })

  return (
    <>
      <primitive object={statics} />
      <Suspense fallback={null}>
        <RangeWood spots={spots} />
      </Suspense>
      <primitive object={helperSign} />
      <primitive object={tin} />
      <primitive object={sock} />
      {strings.map((l, i) => <primitive key={i} object={l} />)}
      {marks.map((mk, i) => <primitive key={`m${i}`} object={mk} />)}
      {veils.map((v, i) => <primitive key={`v${i}`} object={v} />)}
    </>
  )
}
