import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { player } from '../../player/motor'
import { registerGameState } from '../../debug/testHooks'
import { playerRequests } from '../playerApi'
import { buildMole, animateMole } from '../mole/moleModel'
import { whack, whackState } from './whack'
import { BED, CARROTS, HOLES, START, SWING, holeAt, type HoleState } from './rules'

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
  return { base, pop, mole, moleMeshes, hat, cat, stars, ground }
}

function mallet() {
  const g = new THREE.Group()
  const arm = new THREE.Group() // swings about the hand
  g.add(arm)
  arm.add(mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.7, 8), mat.handle, 0, 0.3, 0))
  const head = new THREE.Group()
  head.position.y = 0.66
  head.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 14), mat.head))
  for (const s of [-1, 1]) head.add(mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.03, 14), mat.band, 0, s * 0.12, 0))
  head.rotation.z = Math.PI / 2
  arm.add(head)
  g.visible = false
  return { g, arm, head }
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
    // Mounds.
    const mg = moundGeometry()
    const disc = new THREE.CircleGeometry(0.27, 14)
    disc.rotateX(-Math.PI / 2)
    HOLES.forEach((_, i) => {
      const c = holeAt(i), y = h(c.x, c.z)
      g.add(mesh(mg, mat.mound, c.x, y, c.z))
      const d = new THREE.Mesh(disc, mat.hole)
      d.position.set(c.x, y + 0.105, c.z)
      g.add(d)
    })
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
    // Carrots: all in the ground between rounds; stolen ones are gone until the next.
    carrots.forEach((c, i) => { c.visible = !s || s.carrots[i] })

    const p = player.motor?.pos
    rigs.forEach((r, i) => {
      const h: HoleState | undefined = s?.holes[i]
      const out = h ? h.h : 0
      r.base.visible = out > 0.001
      if (!r.base.visible || !h) return
      // Look at the player.
      if (p) {
        const want = Math.atan2(p.x - r.base.position.x, p.z - r.base.position.z)
        let d = want - r.base.rotation.y
        d = Math.atan2(Math.sin(d), Math.cos(d))
        r.base.rotation.y += d * Math.min(1, dt * 8)
      }
      const bonked = h.phase === 'bonk'
      r.pop.position.y = -HIDE + out * HIDE
      // Squash on a bonk, a little wobble while up.
      const sq = bonked ? Math.max(0, 1 - h.t / 0.15) : 0
      r.pop.scale.set(1 + 0.25 * (bonked ? 1 : 0) - 0.1 * sq, bonked ? 0.68 : 1, 1 + 0.25 * (bonked ? 1 : 0))
      r.pop.rotation.z = h.phase === 'up' ? Math.sin(t * 7 + i) * 0.08 : 0
      const isCat = h.kind === 'cat'
      r.mole.visible = !isCat
      r.cat.visible = isCat
      r.hat.visible = h.kind === 'hat' && h.hp > 1
      for (const { m, fur } of r.moleMeshes) m.material = h.kind === 'gold' ? ((fur as THREE.MeshStandardMaterial).color.getHexString() === '4a4048' ? mat.gold : mat.goldLight) : fur
      if (!isCat) animateMole(r.mole, t + i, { dig: h.phase === 'rise' || h.phase === 'dive' ? 1 : 0.15, sniff: 1 })
      r.stars.visible = bonked
      if (bonked) r.stars.rotation.y = t * 9
    })

    // The mallet in the right hand while a round runs.
    hammer.g.visible = !!s && !!p
    if (s && p) {
      hammer.g.position.copy(playerRequests.hand)
      hammer.g.rotation.y = s.swinging ? s.swingHeading : whack.facing
      // Raised behind the shoulder, then down in front at the hit.
      const k = s.swinging ? 1 - s.swingLeft / SWING.time : 0
      const hit = SWING.hitAt / SWING.time
      const a = !s.swinging ? 0.35 : k < hit ? -1.6 + (k / hit) * 0.4 : -1.2 + Math.min(1, (k - hit) / 0.25) * 3
      hammer.arm.rotation.x = a
      hammer.g.scale.setScalar(s.big > 0 ? 1.5 + Math.sin(t * 12) * 0.05 : 1)
    }
  })

  return (
    <>
      <primitive object={statics} />
      {carrots.map((c, i) => <primitive key={`c${i}`} object={c} />)}
      {rigs.map((r, i) => <primitive key={`m${i}`} object={r.base} />)}
      <primitive object={hammer.g} />
    </>
  )
}
