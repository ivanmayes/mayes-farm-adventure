import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { player } from '../../player/motor'
import { registerGameState } from '../../debug/testHooks'
import { fx } from '../fx'
import { playerRequests } from '../playerApi'
import { buildMole, animateMole } from '../mole/moleModel'
import { whack, whackState } from './whack'
import { BED, CARROTS, HOLES, SLAM, START, SWING, holeAt, type HoleState, type WhackSession } from './rules'
import { feel, type FeelEvent } from './feel'

/**
 * Garden Guard's garden on the north hay field: a plank-edged bed of tilled
 * soil, nine dirt mounds, a row of carrots, a scarecrow and a painted sign.
 * During a round it pops the storybook mole (mole/moleModel.ts) out of the
 * mounds, swaps in a hard hat, a gold coat or the barn cat, and puts a mallet
 * in the character's hand. Moles hide below the ground, which hides them.
 */

const mat = {
  soil: new THREE.MeshStandardMaterial({ color: '#4f3420', roughness: 1 }),
  furrow: new THREE.MeshStandardMaterial({ color: '#3f2918', roughness: 1 }),
  mound: new THREE.MeshStandardMaterial({ color: '#8c6038', roughness: 1, flatShading: true, side: THREE.DoubleSide }),
  hole: new THREE.MeshBasicMaterial({ color: '#1b110a' }),
  plank: new THREE.MeshStandardMaterial({ color: '#8f6a43', roughness: 0.9, flatShading: true }),
  post: new THREE.MeshStandardMaterial({ color: '#6b4c30', roughness: 0.9, flatShading: true }),
  carrot: new THREE.MeshStandardMaterial({ color: '#f07a1c', roughness: 0.7 }),
  leaf: new THREE.MeshStandardMaterial({ color: '#5aa335', roughness: 0.8, flatShading: true }),
  shirt: new THREE.MeshStandardMaterial({ color: '#b8452c', roughness: 0.9, flatShading: true }),
  straw: new THREE.MeshStandardMaterial({ color: '#e2c26c', roughness: 1, flatShading: true }),
  hatBrim: new THREE.MeshStandardMaterial({ color: '#8a6a2a', roughness: 1, flatShading: true }),
  hardHat: new THREE.MeshStandardMaterial({ color: '#ffcf2e', roughness: 0.45 }),
  gold: new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.3, metalness: 0.6 }),
  goldLight: new THREE.MeshStandardMaterial({ color: '#ffe27a', roughness: 0.3, metalness: 0.5 }),
  cat: new THREE.MeshStandardMaterial({ color: '#e98a2c', roughness: 0.9 }),
  catLight: new THREE.MeshStandardMaterial({ color: '#ffe0b5', roughness: 0.9 }),
  catEye: new THREE.MeshStandardMaterial({ color: '#3aa04a', roughness: 0.3 }),
  catNose: new THREE.MeshStandardMaterial({ color: '#d0607a', roughness: 0.6 }),
  star: new THREE.MeshBasicMaterial({ color: '#ffd23f' }),
  handle: new THREE.MeshStandardMaterial({ color: '#a8743f', roughness: 0.8 }),
  head: new THREE.MeshStandardMaterial({ color: '#c58b52', roughness: 0.75, flatShading: true }),
  band: new THREE.MeshStandardMaterial({ color: '#5d3d22', roughness: 0.8 }),
  clod: new THREE.MeshStandardMaterial({ color: '#7a5232', roughness: 1, flatShading: true }),
  ring: new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
  ghost: new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0.25, depthWrite: false }),
  bigHead: new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.3, metalness: 0.5, emissive: '#5a3c00' }),
}

/** The mole is storybook size; in the garden it's scaled up a bit so it reads at a game's distance. */
const MOLE_SCALE = 2
/** Tilt so its nose points up out of the mound, a little toward whoever it's looking at. */
const MOLE_TILT = -1.2
/** How far below the mound top a hidden mole waits. */
const HIDE = 0.85

const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(geo, m)
  o.position.set(x, y, z)
  o.castShadow = o.receiveShadow = true
  return o
}

const MOUND_GEO = moundGeometry()
const HOLE_GEO = new THREE.CircleGeometry(0.27, 14).rotateX(-Math.PI / 2)

const easeOutBack = (x: number) => 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2)

/** Flying dirt: a pool of clods with gravity, drawn as one instanced mesh. */
const CLODS = 64
function clodPool() {
  const geo = new THREE.DodecahedronGeometry(0.055, 0)
  const im = new THREE.InstancedMesh(geo, mat.clod, CLODS)
  im.castShadow = true
  im.frustumCulled = false
  const live = Array.from({ length: CLODS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, spin: 0, s: 1, floor: 0 }))
  let next = 0
  const o = new THREE.Object3D()
  const burst = (x: number, y: number, z: number, n: number, speed: number) => {
    for (let k = 0; k < n; k++) {
      const c = live[next]
      next = (next + 1) % CLODS
      const a = Math.random() * Math.PI * 2
      const r = speed * (0.5 + Math.random() * 0.7)
      c.p.set(x + Math.cos(a) * 0.15, y, z + Math.sin(a) * 0.15)
      c.v.set(Math.cos(a) * r, speed * (1.4 + Math.random()), Math.sin(a) * r)
      c.life = 0.9 + Math.random() * 0.4
      c.spin = Math.random() * 10
      c.s = 0.6 + Math.random() * 0.8
      c.floor = y - 0.05
    }
    feel.shown.clods += n
  }
  const update = (dt: number) => {
    live.forEach((c, i) => {
      if (c.life > 0) {
        c.life -= dt
        c.v.y -= 9.8 * dt
        c.p.addScaledVector(c.v, dt)
        if (c.p.y < c.floor) { c.p.y = c.floor; c.v.multiplyScalar(0.3); c.v.y = Math.abs(c.v.y) * 0.4 }
        c.spin += dt * 8
      }
      const sc = c.life > 0 ? c.s * Math.min(1, c.life * 3) : 0
      o.position.copy(c.p)
      o.rotation.set(c.spin, c.spin * 0.7, 0)
      o.scale.setScalar(sc)
      o.updateMatrix()
      im.setMatrixAt(i, o.matrix)
    })
    im.instanceMatrix.needsUpdate = true
  }
  return { im, burst, update }
}

/** Flat shockwave rings on the soil: a bonk, a big slam. */
function ringPool() {
  const geo = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2)
  const rings = Array.from({ length: 5 }, () => {
    const m = new THREE.Mesh(geo, mat.ring.clone())
    m.visible = false
    m.renderOrder = 2
    return { m, t: 0, life: 0, size: 1 }
  })
  let next = 0
  const spawn = (x: number, y: number, z: number, size: number, colour: string) => {
    const r = rings[next]
    next = (next + 1) % rings.length
    r.m.position.set(x, y + 0.08, z)
    ;(r.m.material as THREE.MeshBasicMaterial).color.set(colour)
    r.t = 0
    r.life = 0.35 + size * 0.12
    r.size = size
    r.m.visible = true
    feel.shown.rings++
  }
  const update = (dt: number) => {
    for (const r of rings) {
      if (!r.m.visible) continue
      r.t += dt
      const k = r.t / r.life
      if (k >= 1) { r.m.visible = false; continue }
      r.m.scale.setScalar(r.size * (0.25 + 0.75 * (1 - Math.pow(1 - k, 3))))
      ;(r.m.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k)
    }
  }
  return { meshes: rings.map((r) => r.m), spawn, update }
}

/** "+10" floating up from a bonked mole: canvas sprites, reused. */
function popupPool() {
  const items = Array.from({ length: 8 }, () => {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 128
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }))
    sp.visible = false
    sp.renderOrder = 10
    return { sp, canvas, tex, t: 0, y0: 0 }
  })
  let next = 0
  const spawn = (x: number, y: number, z: number, text: string, sub: string, colour: string) => {
    const it = items[next]
    next = (next + 1) % items.length
    const g = it.canvas.getContext('2d')
    if (!g) return
    g.clearRect(0, 0, 256, 128)
    g.textAlign = 'center'
    g.lineJoin = 'round'
    g.font = '900 64px Nunito, system-ui, sans-serif'
    g.lineWidth = 12
    g.strokeStyle = '#3a2412'
    g.strokeText(text, 128, sub ? 66 : 84)
    g.fillStyle = colour
    g.fillText(text, 128, sub ? 66 : 84)
    if (sub) {
      g.font = '800 30px Nunito, system-ui, sans-serif'
      g.lineWidth = 8
      g.strokeText(sub, 128, 110)
      g.fillStyle = '#fff3c4'
      g.fillText(sub, 128, 110)
    }
    it.tex.needsUpdate = true
    it.sp.position.set(x, y, z)
    it.y0 = y
    it.t = 0
    it.sp.visible = true
    feel.shown.popups++
  }
  const update = (dt: number) => {
    for (const it of items) {
      if (!it.sp.visible) continue
      it.t += dt
      if (it.t > 0.95) { it.sp.visible = false; continue }
      const pop = it.t < 0.12 ? 0.6 + (it.t / 0.12) * 0.6 : 1.2 - Math.min(0.2, (it.t - 0.12) * 0.8)
      it.sp.scale.set(1.3 * pop, 0.65 * pop, 1)
      it.sp.position.y = it.y0 + it.t * 0.9
      it.sp.material.opacity = it.t > 0.6 ? 1 - (it.t - 0.6) / 0.35 : 1
    }
  }
  return { sprites: items.map((i) => i.sp), spawn, update }
}

/** A raised ring of dirt with a dark opening. */
function moundGeometry() {
  const pts = [
    new THREE.Vector2(0.26, 0.1), new THREE.Vector2(0.32, 0.16), new THREE.Vector2(0.42, 0.14),
    new THREE.Vector2(0.55, 0.06), new THREE.Vector2(0.66, -0.03),
  ]
  return new THREE.LatheGeometry(pts, 14)
}

function carrot() {
  const g = new THREE.Group()
  const root = mesh(new THREE.ConeGeometry(0.06, 0.22, 8), mat.carrot, 0, 0.02, 0)
  root.rotation.x = Math.PI // point down into the soil, the top showing
  g.add(root)
  for (let i = 0; i < 4; i++) {
    const leaf = mesh(new THREE.ConeGeometry(0.025, 0.3, 4), mat.leaf, 0, 0.26, 0)
    leaf.rotation.set(Math.cos(i * 1.6) * 0.35, i * 1.6, Math.sin(i * 1.6) * 0.35)
    g.add(leaf)
  }
  return g
}

function scarecrow() {
  const g = new THREE.Group()
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.1, 6), mat.post, 0, 1.05, 0))
  g.add(mesh(new THREE.BoxGeometry(1.4, 0.08, 0.08), mat.post, 0, 1.55, 0))
  g.add(mesh(new THREE.BoxGeometry(0.55, 0.65, 0.28), mat.shirt, 0, 1.4, 0))
  g.add(mesh(new THREE.SphereGeometry(0.2, 10, 8), mat.straw, 0, 1.95, 0))
  g.add(mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 12), mat.hatBrim, 0, 2.1, 0))
  g.add(mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.22, 10), mat.hatBrim, 0, 2.22, 0))
  for (const s of [-1, 1]) g.add(mesh(new THREE.ConeGeometry(0.08, 0.2, 5), mat.straw, s * 0.74, 1.55, 0))
  return g
}

function signTexture() {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 256
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#2f5b2a'; ctx.fillRect(0, 0, 512, 256)
  ctx.strokeStyle = '#f4efe2'; ctx.lineWidth = 10; ctx.strokeRect(14, 14, 484, 228)
  ctx.fillStyle = '#f4efe2'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.font = '900 70px Nunito, sans-serif'; ctx.fillText('Garden Guard', 256, 100)
  ctx.font = '800 40px Nunito, sans-serif'; ctx.fillStyle = '#ffb066'; ctx.fillText('mind the carrots!', 256, 178)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** The bed's soil: a grid that follows the ground, a few cm up. */
function soil(hm: Heightmap, half: number, lift: number, m: THREE.Material) {
  const n = 18
  const geo = new THREE.PlaneGeometry(half * 2, half * 2, n, n)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = BED.x + pos.getX(i), z = BED.z + pos.getZ(i)
    pos.setY(i, sampleHeight(hm, x, z) + lift)
  }
  geo.computeVertexNormals()
  const o = new THREE.Mesh(geo, m)
  o.position.set(BED.x, 0, BED.z)
  o.receiveShadow = true
  return o
}

interface MoleRig {
  /** At the hole, turned to face the player. */
  base: THREE.Group
  /** Moves up and down out of the mound. */
  pop: THREE.Group
  mole: THREE.Group
  moleMeshes: { m: THREE.Mesh; fur: THREE.Material }[]
  hat: THREE.Group
  cat: THREE.Group
  stars: THREE.Group
  ground: number
  mound: THREE.Group
  loot: THREE.Group
}

function moleRig(hm: Heightmap, i: number): MoleRig {
  const c = holeAt(i)
  const ground = sampleHeight(hm, c.x, c.z)
  const base = new THREE.Group()
  base.position.set(c.x, ground, c.z)
  const pop = new THREE.Group()
  base.add(pop)

  const mole = buildMole()
  mole.scale.setScalar(MOLE_SCALE)
  mole.rotation.x = MOLE_TILT
  pop.add(mole)
  // The coat swaps to gold for a gold mole: remember which meshes wear fur.
  const moleMeshes: MoleRig['moleMeshes'] = []
  mole.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const hex = (o.material as THREE.MeshStandardMaterial).color?.getHexString()
    if (hex === '4a4048' || hex === '5d5259') moleMeshes.push({ m: o, fur: o.material as THREE.Material })
  })

  const hat = new THREE.Group()
  hat.add(mesh(new THREE.SphereGeometry(0.16, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat.hardHat))
  hat.add(mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.025, 16), mat.hardHat))
  hat.add(mesh(new THREE.BoxGeometry(0.04, 0.05, 0.3), mat.hardHat, 0, 0.14, 0))
  hat.position.set(0, 0.42, -0.15)
  hat.rotation.x = -0.45
  pop.add(hat)

  const cat = new THREE.Group()
  cat.add(mesh(new THREE.SphereGeometry(0.2, 16, 12), mat.cat, 0, 0.3, 0))
  cat.add(mesh(new THREE.SphereGeometry(0.1, 10, 8), mat.catLight, 0, 0.24, 0.13))
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.ConeGeometry(0.07, 0.15, 4), mat.cat, s * 0.11, 0.5, -0.01)
    ear.rotation.z = -s * 0.25
    cat.add(ear)
    cat.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), mat.catEye, s * 0.07, 0.35, 0.17))
  }
  cat.add(mesh(new THREE.SphereGeometry(0.025, 8, 6), mat.catNose, 0, 0.29, 0.21))
  cat.add(mesh(new THREE.SphereGeometry(0.17, 14, 10), mat.cat, 0, 0.05, -0.02))
  pop.add(cat)

  const stars = new THREE.Group()
  for (let k = 0; k < 3; k++) {
    const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), mat.star)
    st.position.set(Math.cos((k * Math.PI * 2) / 3) * 0.24, 0, Math.sin((k * Math.PI * 2) / 3) * 0.24)
    stars.add(st)
  }
  stars.position.y = 0.72
  pop.add(stars)
  // The mound is its own object (always shown) so it can shake before a mole comes up.
  const mound = new THREE.Group()
  mound.position.set(c.x, ground, c.z)
  mound.add(mesh(MOUND_GEO, mat.mound))
  const d = new THREE.Mesh(HOLE_GEO, mat.hole)
  d.position.y = 0.105
  mound.add(d)
  // A thief dives with a carrot in its paws.
  const loot = carrot()
  loot.scale.setScalar(0.9)
  loot.rotation.x = -1.9
  loot.position.set(0, 0.5, 0.2)
  loot.visible = false
  pop.add(loot)
  return { base, pop, mole, moleMeshes, hat, cat, stars, ground, mound, loot }
}

function mallet() {
  const g = new THREE.Group()
  const arm = new THREE.Group() // swings about the hand
  g.add(arm)
  arm.add(mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.7, 8), mat.handle, 0, 0.3, 0))
  const head = new THREE.Group()
  head.position.y = 0.66
  const headMesh = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 14), mat.head)
  head.add(headMesh)
  for (const s of [-1, 1]) head.add(mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.03, 14), mat.band, 0, s * 0.12, 0))
  head.rotation.z = Math.PI / 2
  arm.add(head)
  // Motion smear: two faint copies of the head that trail it on the way down.
  const ghostGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.32, 10)
  const ghosts = [0, 1].map(() => {
    const gh = new THREE.Group()
    const m = new THREE.Mesh(ghostGeo, mat.ghost)
    m.position.y = 0.66
    m.rotation.z = Math.PI / 2
    gh.add(m)
    gh.visible = false
    g.add(gh)
    return gh
  })
  g.visible = false
  return { g, arm, head, headMesh, ghosts }
}

export function GardenScene({ hm }: { hm: Heightmap }) {
  const statics = useMemo(() => {
    const g = new THREE.Group()
    g.add(soil(hm, BED.half, 0.04, mat.soil))
    // Furrows between the mound rows.
    for (const dz of [-1.2, 1.2]) {
      for (let k = -3; k <= 3; k++) {
        const x = BED.x + k * 1.2, z = BED.z + dz
        const f = mesh(new THREE.BoxGeometry(1.1, 0.05, 0.22), mat.furrow, x, sampleHeight(hm, x, z) + 0.06, z)
        f.castShadow = false
        g.add(f)
      }
    }
    // Plank edging round the bed.
    const h = (x: number, z: number) => sampleHeight(hm, x, z)
    for (const s of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(BED.half * 2 + 0.3, 0.2, 0.12), mat.plank, BED.x, h(BED.x, BED.z + s * BED.half) + 0.08, BED.z + s * BED.half))
      g.add(mesh(new THREE.BoxGeometry(0.12, 0.2, BED.half * 2 + 0.3), mat.plank, BED.x + s * BED.half, h(BED.x + s * BED.half, BED.z) + 0.08, BED.z))
    }
    // Corner posts.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = BED.x + sx * BED.half, z = BED.z + sz * BED.half
      g.add(mesh(new THREE.BoxGeometry(0.16, 0.5, 0.16), mat.post, x, h(x, z) + 0.2, z))
    }
    // Scarecrow in the south-east corner, sign by the start ring.
    const sc = scarecrow()
    const sx = BED.x + BED.half + 1.3, sz = BED.z + BED.half - 0.5
    sc.position.set(sx, h(sx, sz), sz)
    sc.rotation.y = Math.PI
    g.add(sc)
    const sg = { x: BED.x - 3.2, z: BED.z + START.dz + 0.8 }
    for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.1, 1.9, 0.1), mat.post, sg.x + s * 0.95, h(sg.x, sg.z) + 0.95, sg.z))
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.05), new THREE.MeshStandardMaterial({ map: signTexture(), roughness: 0.8, side: THREE.DoubleSide }))
    board.position.set(sg.x, h(sg.x, sg.z) + 1.45, sg.z)
    board.rotation.y = Math.PI // face the road (north)
    g.add(board)
    return g
  }, [hm])

  const carrots = useMemo(() => CARROTS.map((c) => {
    const o = carrot()
    const x = BED.x + c.dx, z = BED.z + c.dz
    o.position.set(x, sampleHeight(hm, x, z) + 0.04, z)
    o.rotation.y = c.dx
    o.scale.setScalar(1.6)
    return o
  }), [hm])
  const rigs = useMemo(() => HOLES.map((_, i) => moleRig(hm, i)), [hm])
  const hammer = useMemo(() => mallet(), [])
  const clods = useMemo(() => clodPool(), [])
  const rings = useMemo(() => ringPool(), [])
  const popups = useMemo(() => popupPool(), [])
  // Per-carrot tug (seconds since a mole grabbed it), per-hole cat puff, the round they belong to.
  const anim = useMemo(() => ({ session: null as WhackSession | null, tug: CARROTS.map(() => -1), puff: HOLES.map(() => 0), dust: HOLES.map(() => 0), arm: 0.35 }), [])

  useEffect(() => registerGameState('whack', whackState), [])
  useEffect(() => () => {
    statics.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      o.geometry.dispose()
      const m = o.material as THREE.MeshStandardMaterial
      if (m.map) { m.map.dispose(); m.dispose() }
    })
  }, [statics])

  useFrame(({ clock }, dt) => {
    const s = whack.session
    const t = clock.elapsedTime
    const gy = (x: number, z: number) => sampleHeight(hm, x, z)
    if (anim.session !== s) {
      anim.session = s
      anim.tug.fill(-1)
      anim.puff.fill(0)
      anim.dust.fill(0)
    }

    // What happened this frame: dirt, rings, pop-ups.
    for (const e of feel.queue.splice(0)) onFeel(e)
    function onFeel(e: FeelEvent) {
      if (e.kind === 'slam' || e.kind === 'whiff') {
        const p = player.motor?.pos
        if (!p || !s) return
        if (e.kind === 'slam') {
          rings.spawn(p.x, gy(p.x, p.z), p.z, SLAM.radius, '#fff3c4')
          clods.burst(p.x, gy(p.x, p.z) + 0.1, p.z, 14, 2.2)
        } else {
          const hx = p.x + Math.sin(s.swingHeading) * 0.9, hz = p.z + Math.cos(s.swingHeading) * 0.9
          clods.burst(hx, gy(hx, hz) + 0.08, hz, 4, 1.2)
        }
        return
      }
      if (e.kind === 'steal') { anim.tug[e.carrot] = 0; feel.shown.tugs++; return }
      if (!('hole' in e)) return
      const c = holeAt(e.hole), y = gy(c.x, c.z)
      if (e.kind === 'dust') anim.dust[e.hole] = 0.35
      else if (e.kind === 'pop') clods.burst(c.x, y + 0.2, c.z, 6, 1.6)
      else if (e.kind === 'clank') rings.spawn(c.x, y, c.z, 0.7, '#ffcf2e')
      else if (e.kind === 'cat') {
        anim.puff[e.hole] = 0.6
        popups.spawn(c.x, y + 1.3, c.z, '-20', 'mrrow!', '#ff8a7a')
      } else if (e.kind === 'bonk') {
        const gold = e.moleKind === 'gold'
        clods.burst(c.x, y + 0.2, c.z, gold ? 14 : 9, 2)
        rings.spawn(c.x, y, c.z, gold ? 1.4 : 0.9, gold ? '#ffd23f' : '#fff3c4')
        const sub = s && s.big > 0 ? 'big mallet x2' : e.combo >= 3 ? `${e.combo} in a row!` : ''
        popups.spawn(c.x, y + 1.4, c.z, `+${e.points}`, sub, gold ? '#ffd23f' : e.moleKind === 'hat' ? '#ffcf2e' : '#ffffff')
      }
    }
    clods.update(dt)
    rings.update(dt)
    popups.update(dt)

    // Carrots: a grabbed one shivers, then gets yanked down into the dirt.
    carrots.forEach((c, i) => {
      const base = CARROTS[i]
      const x = BED.x + base.dx, z = BED.z + base.dz, y = gy(x, z) + 0.04
      const tg = anim.tug[i]
      if (!s || s.carrots[i]) {
        c.visible = true
        c.position.y = y
        c.rotation.z = s && feel.rush ? Math.sin(t * 30 + i) * 0.05 : 0
        return
      }
      if (tg < 0) { c.visible = false; return }
      anim.tug[i] = tg + dt
      c.visible = tg < 0.75
      if (tg < 0.3) { c.rotation.z = Math.sin(tg * 60) * 0.25; c.position.y = y }
      else {
        const k = (tg - 0.3) / 0.45
        c.rotation.z = 0
        c.position.y = y - k * k * 0.9
        if (tg - dt < 0.3) { clods.burst(x, y + 0.05, z, 7, 1.4); fx.puff(x, y + 0.1, z, 0.4) }
      }
    })

    const p = player.motor?.pos
    const frozen = feel.hitStop > 0
    rigs.forEach((r, i) => {
      const h: HoleState | undefined = s?.holes[i]
      // The mound: shakes before a mole comes up, rumbles in the rush.
      if (anim.dust[i] > 0) anim.dust[i] = Math.max(0, anim.dust[i] - dt)
      const quake = (anim.dust[i] > 0 ? 0.04 : 0) + (s && feel.rush ? 0.012 : 0) + (h && h.phase === 'pre' ? 0.03 : 0)
      r.mound.position.x = holeAt(i).x + (quake ? Math.sin(t * 61 + i) * quake : 0)
      r.mound.position.z = holeAt(i).z + (quake ? Math.cos(t * 53 + i * 2) * quake : 0)
      r.mound.scale.y = 1 + (h && (h.phase === 'pre' || h.phase === 'rise') ? 0.25 : 0)
      const out = h ? (h.phase === 'rise' ? easeOutBack(h.h) : h.h) : 0
      r.base.visible = out > 0.001
      if (!r.base.visible || !h) return
      if (frozen && h.phase === 'bonk') return // hit-stop: hold the squash
      const leaving = h.phase === 'up' && h.kind !== 'cat' && h.up - h.t < 0.45
      // Look at the player; a mole about to leave glances back at the carrots.
      const wantAt = leaving ? { x: BED.x, z: BED.z + 6 } : p
      if (wantAt) {
        const want = Math.atan2(wantAt.x - r.base.position.x, wantAt.z - r.base.position.z)
        let d = want - r.base.rotation.y
        d = Math.atan2(Math.sin(d), Math.cos(d))
        r.base.rotation.y += d * Math.min(1, dt * (leaving ? 14 : 8))
      }
      const bonked = h.phase === 'bonk'
      r.pop.position.y = -HIDE + out * HIDE
      if (bonked) {
        // Squashed flat, then a wobbly spring back while the stars go round.
        const k = h.t
        const wob = Math.exp(-k * 7) * Math.sin(k * 30)
        r.pop.scale.set(1.25 + wob * 0.15, 0.62 - wob * 0.18, 1.25 + wob * 0.15)
        r.pop.rotation.z = Math.sin(k * 18) * 0.25 * Math.exp(-k * 3)
      } else {
        // Landing settle after the pop, a little wobble while up, a fast jitter just before it goes.
        const settle = h.phase === 'up' && h.t < 0.3 ? Math.exp(-h.t * 12) * Math.sin(h.t * 40) * 0.12 : 0
        r.pop.scale.set(1 - settle * 0.5, 1 + settle, 1 - settle * 0.5)
        r.pop.rotation.z = h.phase === 'up' ? Math.sin(t * (leaving ? 30 : 7) + i) * (leaving ? 0.06 : 0.08) : 0
      }
      const isCat = h.kind === 'cat'
      r.mole.visible = !isCat
      r.cat.visible = isCat
      if (isCat) {
        // Ears twitch; a bonked cat puffs up, offended.
        if (anim.puff[i] > 0) anim.puff[i] = Math.max(0, anim.puff[i] - dt)
        const pf = anim.puff[i] > 0 ? 1 + 0.25 * Math.sin((anim.puff[i] / 0.6) * Math.PI) : 1
        r.cat.scale.setScalar(pf)
        r.cat.children.forEach((ch, k) => { if (k === 2 || k === 4) ch.rotation.x = Math.max(0, Math.sin(t * 5 + k)) * 0.3 })
      }
      r.hat.visible = h.kind === 'hat' && h.hp > 1
      r.loot.visible = h.thief && h.phase === 'dive'
      for (const { m, fur } of r.moleMeshes) m.material = h.kind === 'gold' ? ((fur as THREE.MeshStandardMaterial).color.getHexString() === '4a4048' ? mat.gold : mat.goldLight) : fur
      if (!isCat) animateMole(r.mole, t + i, { dig: h.phase === 'rise' || h.phase === 'dive' || leaving ? 1 : 0.15, sniff: 1 })
      r.stars.visible = bonked
      if (bonked) r.stars.rotation.y = t * 9
    })

    // The mallet in the right hand while a round runs.
    hammer.g.visible = !!s && !!p
    if (s && p) {
      hammer.g.position.copy(playerRequests.hand)
      hammer.g.rotation.y = s.swinging ? s.swingHeading : whack.facing
      // Raised behind the shoulder, then down in front at the hit; held still in a hit-stop.
      const k = s.swinging ? 1 - s.swingLeft / SWING.time : 0
      const hit = SWING.hitAt / SWING.time
      const a = !s.swinging ? 0.35 : k < hit ? -1.6 + (k / hit) * 0.4 : -1.2 + Math.min(1, (k - hit) / 0.25) * 3
      if (!frozen) anim.arm = a
      hammer.arm.rotation.x = anim.arm
      // Smear: ghost heads trail the head on the way down.
      const down = s.swinging && k >= hit && k < hit + 0.45
      hammer.ghosts.forEach((gh, n) => {
        gh.visible = down
        gh.rotation.x = anim.arm - (n + 1) * 0.28
      })
      const big = s.big > 0
      hammer.g.scale.setScalar(big ? 1.5 + Math.sin(t * 12) * 0.05 : 1)
      hammer.headMesh.material = big ? mat.bigHead : mat.head
    }
  })

  return (
    <>
      <primitive object={statics} />
      {carrots.map((c, i) => <primitive key={`c${i}`} object={c} />)}
      {rigs.map((r, i) => <primitive key={`m${i}`} object={r.base} />)}
      {rigs.map((r, i) => <primitive key={`h${i}`} object={r.mound} />)}
      <primitive object={hammer.g} />
      <primitive object={clods.im} />
      {rings.meshes.map((m, i) => <primitive key={`r${i}`} object={m} />)}
      {popups.sprites.map((sp, i) => <primitive key={`p${i}`} object={sp} />)}
    </>
  )
}
