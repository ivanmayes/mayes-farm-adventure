import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerGameState } from '../../debug/testHooks'
import { player } from '../../player/motor'
import { animalState } from '../../animals/state'
import { mulberry32 } from '../../world/geometry'
import { eggRaid, eggRaidState, nearestEgg } from './eggs'
import { DEN, GRASS, GROUND_NESTS, SHELF, SHELF_MID, COOP, boxZ, EggSession, type Chicken, type EggKind } from './rules'
import { eggSpots } from './spots'
import { RAMP_ANGLE } from './shelf'

/**
 * Egg Raid's world, always there: the nest-box shelf on the little red barn's
 * west wall (lean-to roof, six straw boxes, a ramp board), straw nests round the
 * yard, the snake's rock pile and patches of long grass to hide in. Hens scratch
 * about and lay even when nobody's playing; during a round it draws that round's
 * eggs and chickens, the lumps in the snake (snakeModel), and a glow on the eggs
 * when the snake tastes the air.
 */

const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...extra })
const mat = {
  board: std('#9a7651'),
  boardDark: std('#6c4f33'),
  boardRed: std('#8e2f24'),
  tin: std('#8d9194', { roughness: 0.55, metalness: 0.35 }),
  straw: std('#e2c36c', { roughness: 1 }),
  strawDark: std('#b99545', { roughness: 1 }),
  rock: std('#8b867d'),
  rockDark: std('#6e6a63'),
  rockWarm: std('#9c8f7c'),
  grass: new THREE.MeshStandardMaterial({ color: '#7d8c3a', roughness: 1, side: THREE.DoubleSide, vertexColors: true }),
  glow: new THREE.MeshBasicMaterial({ color: '#ffe27a', transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  gold: new THREE.MeshStandardMaterial({ color: '#f5c431', emissive: '#a06c00', emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.7 }),
  egg: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55 }),
}
const EGG_COLOUR: Record<Exclude<EggKind, 'gold'>, string> = { white: '#f6f1e6', brown: '#c48a5a', blue: '#a9d7cf', rotten: '#a3ad6a' }
/** Eggs are drawn a bit bigger than life (like the garden's mole) so they read from the snake's eye. */
const EGG_H = 0.105

const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(geo, m)
  o.position.set(x, y, z)
  o.castShadow = o.receiveShadow = true
  return o
}

function eggGeometry() {
  const pts: THREE.Vector2[] = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    // Wider low down, pointed at the top.
    const r = Math.sin(Math.PI * t) ** 0.85 * 0.4 * (1 + 0.18 * (1 - t))
    pts.push(new THREE.Vector2(Math.max(0.001, r) * EGG_H, t * EGG_H))
  }
  return new THREE.LatheGeometry(pts, 12)
}

/** A ring of straw with a hollow middle, about 34 cm across. */
function nest(rand: () => number) {
  const g = new THREE.Group()
  g.add(mesh(new THREE.TorusGeometry(0.13, 0.055, 6, 14).rotateX(Math.PI / 2), mat.straw, 0, 0.03, 0))
  g.add(mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.03, 12), mat.strawDark, 0, 0.012, 0))
  // Loose straws sticking out.
  for (let i = 0; i < 9; i++) {
    const a = rand() * Math.PI * 2
    const s = mesh(new THREE.BoxGeometry(0.012, 0.006, 0.16 + rand() * 0.08), rand() < 0.5 ? mat.straw : mat.strawDark, Math.sin(a) * 0.16, 0.04 + rand() * 0.02, Math.cos(a) * 0.16)
    s.rotation.set(rand() * 0.4, a + (rand() - 0.5) * 0.8, 0)
    s.castShadow = false
    g.add(s)
  }
  return g
}

/** The nest-box shelf, its lean-to roof and the ramp, in the barn's frame (metres, floor at y = 0). */
function shelf(rand: () => number) {
  const g = new THREE.Group()
  const { back, depth, z0, z1, top, thick, boxes } = SHELF
  const len = z1 - z0, front = back + depth
  g.add(mesh(new THREE.BoxGeometry(depth, thick, len), mat.board, SHELF_MID, top - thick / 2, 0))
  // Box tops, dividers and a low lip so the straw stays in.
  const boxH = 0.42
  g.add(mesh(new THREE.BoxGeometry(depth, 0.035, len), mat.board, SHELF_MID, top + boxH, 0))
  for (let i = 0; i <= boxes; i++) g.add(mesh(new THREE.BoxGeometry(depth, boxH, 0.03), mat.boardDark, SHELF_MID, top + boxH / 2, z0 + (i * len) / boxes))
  g.add(mesh(new THREE.BoxGeometry(0.035, 0.07, len), mat.boardDark, front - 0.02, top + 0.035, 0))
  // Legs under the front edge.
  for (const z of [z0 + 0.08, -0.9, 0.9, z1 - 0.08]) g.add(mesh(new THREE.BoxGeometry(0.07, top - thick, 0.07), mat.boardDark, front - 0.06, (top - thick) / 2, z))
  // Straw in every box, spilling a little over the lip.
  for (let i = 0; i < boxes; i++) {
    const n = nest(rand)
    n.position.set(SHELF_MID + 0.04, top, boxZ(i))
    n.scale.setScalar(0.95)
    g.add(n)
  }
  // Lean-to roof: corrugated tin on two posts, high at the wall.
  const roofY = top + boxH + 0.55
  const roof = mesh(new THREE.BoxGeometry(depth + 0.55, 0.03, len + 0.5), mat.tin, back + (depth + 0.55) / 2, roofY, 0)
  roof.rotation.z = -0.32
  g.add(roof)
  for (let i = 0; i < 14; i++) {
    const rib = mesh(new THREE.BoxGeometry(depth + 0.55, 0.02, 0.02), mat.tin, back + (depth + 0.55) / 2, roofY + 0.02, z0 - 0.2 + (i * (len + 0.4)) / 13)
    rib.rotation.z = -0.32
    rib.castShadow = false
    g.add(rib)
  }
  for (const z of [z0 - 0.1, z1 + 0.1]) g.add(mesh(new THREE.BoxGeometry(0.08, roofY - 0.1, 0.08), mat.boardDark, front + 0.15, (roofY - 0.1) / 2, z))
  // A painted board over the boxes.
  const sign = mesh(new THREE.BoxGeometry(0.02, 0.16, 1.4), new THREE.MeshStandardMaterial({ map: signTexture(), roughness: 0.8 }), back + 0.012, top + boxH + 0.13, 0)
  sign.castShadow = false
  g.add(sign)
  // The ramp board with its cleats, from the shelf's north end down to the ground.
  const hyp = Math.hypot(SHELF.rampLen, top)
  const ramp = new THREE.Group()
  ramp.position.set(SHELF_MID, top, z1)
  ramp.rotation.x = RAMP_ANGLE
  ramp.add(mesh(new THREE.BoxGeometry(SHELF.rampWidth, thick, hyp + 0.06), mat.board, 0, -thick / 2, hyp / 2))
  for (let i = 1; i < 7; i++) ramp.add(mesh(new THREE.BoxGeometry(SHELF.rampWidth * 0.9, 0.02, 0.025), mat.boardDark, 0, 0.008, (i * hyp) / 7))
  g.add(ramp)
  return g
}

function signTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 64
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#efe5cf'
  ctx.fillRect(0, 0, 512, 64)
  ctx.fillStyle = '#8e2f24'
  ctx.font = '900 44px Nunito, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('FRESH EGGS', 256, 34)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  // The board faces out of the wall (local +x), where a box face's u already runs left to right.
  return tex
}

/** The snake's rocks: a sunning slab and a jumble with a dark gap underneath. */
function rocks(hm: Heightmap, rand: () => number) {
  const g = new THREE.Group()
  const list: [number, number, number, number, THREE.Material][] = [
    [-0.4, -0.5, 0.95, 0.42, mat.rock], [0.7, -0.9, 0.7, 0.55, mat.rockDark], [-1.2, 0.3, 0.6, 0.6, mat.rockWarm],
    [0.2, 0.7, 0.55, 0.5, mat.rock], [1.1, 0.2, 0.45, 0.6, mat.rockWarm], [-0.9, -1.3, 0.5, 0.55, mat.rockDark],
  ]
  for (const [dx, dz, r, squash, m] of list) {
    const x = DEN.x + dx, z = DEN.z + dz
    const o = mesh(new THREE.DodecahedronGeometry(r, 0), m, x, sampleHeight(hm, x, z) + r * squash * 0.35, z)
    o.scale.set(1, squash, 0.8 + rand() * 0.4)
    o.rotation.set(rand() * 0.3, rand() * 6, rand() * 0.3)
    g.add(o)
  }
  return g
}

/** Long grass: instanced tufts of tapered blades, gold at the tips. */
function longGrass(hm: Heightmap, rand: () => number) {
  const blades: number[] = [], cols: number[] = []
  const base = new THREE.Color('#4f6a22'), tip = new THREE.Color('#c9b45c')
  for (let b = 0; b < 7; b++) {
    const a = (b / 7) * Math.PI * 2 + rand() * 0.5, lean = 0.12 + rand() * 0.15
    const h = 0.55 + rand() * 0.35, w = 0.035
    const ox = Math.sin(a) * 0.05, oz = Math.cos(a) * 0.05
    const tx = ox + Math.sin(a) * lean, tz = oz + Math.cos(a) * lean
    const px = Math.cos(a) * w, pz = -Math.sin(a) * w
    blades.push(ox - px, 0, oz - pz, ox + px, 0, oz + pz, tx, h, tz)
    cols.push(...base.toArray(), ...base.toArray(), ...tip.toArray())
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  geo.computeVertexNormals()
  const spots: THREE.Matrix4[] = []
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3()
  for (const patch of GRASS) {
    const n = Math.round(patch.r * patch.r * Math.PI * 5)
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * patch.r
      const x = patch.x + Math.sin(a) * r, z = patch.z + Math.cos(a) * r
      // Thinner towards the edge of the patch.
      if (r > patch.r * 0.7 && rand() < 0.5) continue
      p.set(x, sampleHeight(hm, x, z) - 0.02, z)
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2)
      const k = 0.75 + rand() * 0.5
      s.set(k, k * (1 - (r / patch.r) * 0.35), k)
      spots.push(new THREE.Matrix4().compose(p, q, s))
    }
  }
  const im = new THREE.InstancedMesh(geo, mat.grass, spots.length)
  spots.forEach((m, i) => im.setMatrixAt(i, m))
  im.receiveShadow = true
  return im
}

// ---- Chickens ----

interface ChickenRig {
  root: THREE.Group
  body: THREE.Group
  head: THREE.Group
  wings: THREE.Group[]
  legs: THREE.Group[]
  bang: THREE.Sprite
  phase: number
  kind: 'hen' | 'rooster'
}

const HEN_COLOURS = ['#f3eee4', '#8f3d1f', '#d8a65b']
function bangTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffd23f'
  ctx.strokeStyle = '#7a1e12'
  ctx.lineWidth = 10
  ctx.beginPath()
  ctx.arc(64, 64, 52, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#7a1e12'
  ctx.font = '900 92px Nunito, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('!', 64, 70)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
const bangMat = new THREE.SpriteMaterial({ depthTest: false, transparent: true })

function chicken(kind: 'hen' | 'rooster', colour: string): ChickenRig {
  const feather = std(colour)
  const red = std('#d1281f', { roughness: 0.6 }), yellow = std('#f0a51c', { roughness: 0.6 }), eye = std('#161210', { roughness: 0.3 })
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  const k = kind === 'rooster' ? 1.22 : 1
  body.scale.setScalar(k)
  // Body: a plump egg shape, breast forward (+z).
  const torso = mesh(new THREE.SphereGeometry(0.15, 10, 8), feather, 0, 0.27, 0)
  torso.scale.set(0.95, 0.9, 1.25)
  body.add(torso)
  // Tail: a fan up at the back; the rooster's is long dark sickle feathers.
  if (kind === 'rooster') {
    const tailMat = std('#1d3a2b', { roughness: 0.4, metalness: 0.2 })
    for (let i = 0; i < 5; i++) {
      const f = mesh(new THREE.TorusGeometry(0.16, 0.018, 4, 8, Math.PI * 0.8), tailMat, (i - 2) * 0.03, 0.34, -0.2)
      f.rotation.set(0, Math.PI / 2, -0.4 - i * 0.12)
      body.add(f)
    }
    const hackle = mesh(new THREE.ConeGeometry(0.09, 0.16, 8), std('#e0a040'), 0, 0.38, 0.12)
    hackle.rotation.x = 0.3
    body.add(hackle)
  } else {
    const tail = mesh(new THREE.ConeGeometry(0.08, 0.18, 6), feather, 0, 0.36, -0.17)
    tail.rotation.x = -0.6
    body.add(tail)
  }
  const wings = [-1, 1].map((sd) => {
    const w = new THREE.Group()
    w.position.set(sd * 0.13, 0.31, 0.02)
    const m = mesh(new THREE.SphereGeometry(0.1, 8, 6), feather, sd * 0.01, -0.04, -0.03)
    m.scale.set(0.28, 0.75, 1.3)
    w.add(m)
    body.add(w)
    return w
  })
  // Head on a neck pivot, so it can bob and peck.
  const head = new THREE.Group()
  head.position.set(0, 0.34, 0.12)
  body.add(head)
  head.add(mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.12, 8), feather, 0, 0.04, 0.02))
  head.add(mesh(new THREE.SphereGeometry(0.058, 10, 8), feather, 0, 0.12, 0.05))
  const beak = mesh(new THREE.ConeGeometry(0.02, 0.055, 6), yellow, 0, 0.11, 0.115)
  beak.rotation.x = Math.PI / 2
  head.add(beak)
  for (const sd of [-1, 1]) head.add(mesh(new THREE.SphereGeometry(0.011, 6, 4), eye, sd * 0.042, 0.135, 0.08))
  const combN = kind === 'rooster' ? 5 : 3
  for (let i = 0; i < combN; i++) head.add(mesh(new THREE.SphereGeometry(kind === 'rooster' ? 0.03 : 0.022, 6, 5), red, 0, 0.18 + Math.sin((i / (combN - 1)) * Math.PI) * 0.02, 0.09 - i * 0.025))
  head.add(mesh(new THREE.SphereGeometry(kind === 'rooster' ? 0.022 : 0.016, 6, 5), red, 0, 0.065, 0.1))
  const legs = [-1, 1].map((sd) => {
    const l = new THREE.Group()
    l.position.set(sd * 0.05, 0.15, 0)
    l.add(mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.15, 5), yellow, 0, -0.075, 0))
    for (let t = -1; t <= 1; t++) {
      const toe = mesh(new THREE.BoxGeometry(0.012, 0.008, 0.055), yellow, Math.sin(t * 0.5) * 0.02, -0.148, 0.02)
      toe.rotation.y = t * 0.5
      l.add(toe)
    }
    body.add(l)
    return l
  })
  bangMat.map ??= bangTexture()
  const bang = new THREE.Sprite(bangMat)
  bang.scale.setScalar(0.22)
  bang.position.set(0, 0.68 * k, 0)
  bang.visible = false
  bang.renderOrder = 10
  root.add(bang)
  root.visible = false
  return { root, body, head, wings, legs, bang, phase: Math.random() * 6, kind }
}

function animateChicken(r: ChickenRig, c: Chicken, hm: Heightmap, t: number, dt: number) {
  r.root.visible = true
  r.root.position.set(c.x, sampleHeight(hm, c.x, c.z), c.z)
  r.root.rotation.y = c.heading
  const run = c.mode === 'chase' || c.mode === 'flee'
  r.phase += dt * (4 + c.speed * 9)
  const stride = Math.min(1, c.speed / 0.6)
  r.legs[0].rotation.x = Math.sin(r.phase) * 0.7 * stride
  r.legs[1].rotation.x = -Math.sin(r.phase) * 0.7 * stride
  r.body.position.y = Math.abs(Math.sin(r.phase)) * 0.025 * stride
  // Head: bobs back and forth while walking, dips to peck, up and stiff when alert.
  const alert = c.mode === 'alert'
  r.head.position.z = 0.12 + Math.sin(r.phase * 2) * 0.025 * stride
  r.head.rotation.x = THREE.MathUtils.lerp(r.head.rotation.x, c.peck > 0 ? 1.25 * Math.sin(c.peck * Math.PI) : alert ? -0.35 : run ? 0.35 : 0, 1 - Math.exp(-14 * dt))
  // Wings: tucked, flapping when running, half out when puffed up.
  const flap = run ? 0.4 + Math.sin(t * 28) * 0.55 : alert ? 0.35 : c.mode === 'rest' ? 0.15 + Math.sin(t * 18) * 0.1 : 0
  r.wings[0].rotation.z = -flap
  r.wings[1].rotation.z = flap
  const puff = alert ? 1.15 : 1
  const k = r.kind === 'rooster' ? 1.22 : 1
  r.body.scale.setScalar(THREE.MathUtils.lerp(r.body.scale.x, k * puff, 1 - Math.exp(-10 * dt)))
  r.bang.visible = alert || (c.mode === 'chase' && c.t < 1.5)
  r.bang.position.y = 0.68 * k + Math.sin(t * 10) * 0.02
}

export function EggScene({ hm }: { hm: Heightmap }) {
  const spots = useMemo(() => eggSpots(hm), [hm])
  const statics = useMemo(() => {
    const rand = mulberry32(57)
    const g = new THREE.Group()
    const barn = new THREE.Group()
    barn.position.set(COOP.x, spots.floorY, COOP.z)
    barn.rotation.y = COOP.rot
    barn.add(shelf(rand))
    g.add(barn)
    GROUND_NESTS.forEach((_, i) => {
      const n = nest(rand)
      const p = spots.ground[i]
      n.position.set(p.x, p.y - 0.03, p.z)
      n.rotation.y = rand() * 6
      g.add(n)
    })
    g.add(rocks(hm, rand))
    g.add(longGrass(hm, rand))
    return g
  }, [hm, spots])

  const dyn = useMemo(() => {
    const eggGeo = eggGeometry()
    const eggs = new THREE.InstancedMesh(eggGeo, mat.egg, 24)
    eggs.castShadow = true
    eggs.count = 0
    const gold = Array.from({ length: 2 }, () => { const m = mesh(eggGeo, mat.gold); m.visible = false; return m })
    const glows = Array.from({ length: 24 }, () => {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.17, 20).rotateX(-Math.PI / 2), mat.glow)
      m.visible = false
      m.renderOrder = 5
      return m
    })
    const chickens = [
      chicken('hen', HEN_COLOURS[0]), chicken('hen', HEN_COLOURS[1]), chicken('hen', HEN_COLOURS[2]), chicken('rooster', '#a2471f'),
    ]
    const g = new THREE.Group()
    g.add(eggs, ...gold, ...glows, ...chickens.map((c) => c.root))
    return { g, eggs, gold, glows, chickens }
  }, [])

  // Between rounds the hens still scratch about and lay (Hatchling rules, nobody to chase).
  const ambient = useMemo(() => new EggSession('hatchling', 5, spots), [spots])

  useEffect(() => registerGameState('eggs', eggRaidState), [])
  useEffect(() => () => {
    for (const g of [statics, dyn.g]) g.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      o.geometry.dispose()
    })
  }, [statics, dyn])

  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1), p: new THREE.Vector3(), c: new THREE.Color() }), [])
  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.1)
    const t = clock.elapsedTime
    const run = eggRaid.session
    const pl = player.motor?.pos
    // Far away: nothing to draw or tick (the static boards stay).
    const far = !pl || Math.hypot(pl.x - COOP.x, pl.z - COOP.z) > 150
    dyn.g.visible = !far || !!run
    if (!dyn.g.visible) return
    const s = run ?? ambient
    if (!run) {
      ambient.tick(dt, 0, { x: 1e6, y: 0, z: 1e6, coiled: false, striking: false, sensing: false })
      ambient.events.length = 0
    }
    // Eggs: instanced; golden ones get their own shiny mesh.
    const snake = run && pl ? pl : null
    const showGlow = !!run && (run.level.guide || (eggRaid.testSnake?.sensing ?? false) || animalState.senseT > 0)
    const near = run && snake ? nearestEgg(run, snake) : null
    let n = 0, g = 0, gl = 0
    s.eggs.forEach((e, i) => {
      if (!e.alive) return
      if (e.kind === 'gold') {
        const m = dyn.gold[g++]
        if (m) {
          m.visible = true
          m.position.set(e.x, e.y + Math.sin(t * 3) * 0.02, e.z)
          m.rotation.y = t * 1.5
        }
      } else if (n < dyn.eggs.instanceMatrix.count) {
        tmp.q.setFromAxisAngle(tmp.p.set(Math.sin(i * 2.3), 0, Math.cos(i * 2.3)), 0.18)
        tmp.m.compose(tmp.p.set(e.x + Math.sin(i * 1.7) * 0.02, e.y - 0.01, e.z + Math.cos(i * 1.7) * 0.02), tmp.q, tmp.s)
        dyn.eggs.setMatrixAt(n, tmp.m)
        dyn.eggs.setColorAt(n, tmp.c.set(EGG_COLOUR[e.kind]))
        n++
      }
      // A soft ring under eggs the snake can smell (the nearest one pulses harder).
      if (showGlow && e.kind !== 'rotten' && snake && Math.hypot(e.x - snake.x, e.z - snake.z) < 28 && gl < dyn.glows.length) {
        const r = dyn.glows[gl++]
        r.visible = true
        const nearest = near?.i === i
        r.position.set(e.x, e.y + 0.01, e.z)
        r.scale.setScalar((nearest ? 1.4 : 1) * (1 + 0.25 * Math.sin(t * 5 + i)))
      }
    })
    dyn.eggs.count = n
    dyn.eggs.instanceMatrix.needsUpdate = true
    if (dyn.eggs.instanceColor) dyn.eggs.instanceColor.needsUpdate = true
    for (let i = g; i < dyn.gold.length; i++) dyn.gold[i].visible = false
    for (let i = gl; i < dyn.glows.length; i++) dyn.glows[i].visible = false
    // Chickens: hens first, then the rooster (rigs 0-2 are hens, 3 the rooster).
    let hen = 0
    const used = new Set<ChickenRig>()
    for (const c of s.chickens) {
      const r = c.kind === 'rooster' ? dyn.chickens[3] : dyn.chickens[hen++]
      if (!r) continue
      used.add(r)
      animateChicken(r, c, hm, t, dt)
    }
    for (const r of dyn.chickens) if (!used.has(r)) r.root.visible = false
  })

  return (
    <group>
      <primitive object={statics} />
      <primitive object={dyn.g} />
    </group>
  )
}
