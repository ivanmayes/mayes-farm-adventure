import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { player } from '../../player/motor'
import { registerGameState } from '../../debug/testHooks'
import { fx, juice } from '../fx'
import { playerRequests } from '../playerApi'
import { buildMole, animateMole, isMoleFur, useMoleModel } from '../mole/moleModel'
import { whack, whackState } from './whack'
import { BED, CARROTS, HOLES, LATE, SLAM, START, SWING, holeAt, type HoleState, type WhackSession } from './rules'
import { feel, malletAngle, malletImpact, MALLET, type FeelEvent } from './feel'
import { useModel } from '../../scene/useModel'

/** Blender props (scripts/blender/props/garden.py); the code shapes below stand in until it loads. */
export const GARDEN_URL = '/models/props/garden.glb'
type Model = THREE.Object3D | null

/** A clone of one named part of the Blender garden kit, casting shadows; null before it loads. */
function part(model: Model, name: string): THREE.Object3D | null {
  const src = model?.getObjectByName(name)
  if (!src) return null
  const o = src.clone()
  o.position.set(0, 0, 0)
  o.rotation.set(0, 0, 0)
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = c.receiveShadow = true
      c.userData.shared = true // geometry belongs to the loaded model: never dispose it here
    }
  })
  return o
}

/**
 * Garden Guard's garden in the west field: a plank-edged bed of tilled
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

/** A raised ring of dirt with a dark opening. */
function moundGeometry() {
  const pts = [
    new THREE.Vector2(0.26, 0.1), new THREE.Vector2(0.32, 0.16), new THREE.Vector2(0.42, 0.14),
    new THREE.Vector2(0.55, 0.06), new THREE.Vector2(0.66, -0.03),
  ]
  return new THREE.LatheGeometry(pts, 14)
}

function carrot(model: Model = null) {
  const g = new THREE.Group()
  const m = part(model, 'carrot')
  if (m) { g.add(m); return g }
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

function scarecrow(model: Model) {
  const g = new THREE.Group()
  const m = part(model, 'scarecrow')
  if (m) { g.add(m); return g }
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
  /** The cat's ears (twitch), with their rest pose. */
  ears: { o: THREE.Object3D; x: number }[]
  stars: THREE.Group
  ground: number
  mound: THREE.Group
  loot: THREE.Group
}

/** The code barn cat, for before the Blender kit loads. */
function buildCodeCat(cat: THREE.Group, ears: THREE.Object3D[]) {
  cat.add(mesh(new THREE.SphereGeometry(0.2, 16, 12), mat.cat, 0, 0.3, 0))
  cat.add(mesh(new THREE.SphereGeometry(0.1, 10, 8), mat.catLight, 0, 0.24, 0.13))
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.ConeGeometry(0.07, 0.15, 4), mat.cat, s * 0.11, 0.5, -0.01)
    ear.rotation.z = -s * 0.25
    cat.add(ear)
    ears.push(ear)
    cat.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), mat.catEye, s * 0.07, 0.35, 0.17))
  }
  cat.add(mesh(new THREE.SphereGeometry(0.025, 8, 6), mat.catNose, 0, 0.29, 0.21))
  cat.add(mesh(new THREE.SphereGeometry(0.17, 14, 10), mat.cat, 0, 0.05, -0.02))
}

function moleRig(hm: Heightmap, i: number, model: THREE.Object3D | null, kit: Model): MoleRig {
  const c = holeAt(i)
  const ground = sampleHeight(hm, c.x, c.z)
  const base = new THREE.Group()
  base.position.set(c.x, ground, c.z)
  const pop = new THREE.Group()
  base.add(pop)

  const mole = buildMole(model)
  mole.scale.setScalar(MOLE_SCALE)
  mole.rotation.x = MOLE_TILT
  pop.add(mole)
  // The coat swaps to gold for a gold mole: remember which meshes wear fur.
  const moleMeshes: MoleRig['moleMeshes'] = []
  mole.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    if (isMoleFur(o)) moleMeshes.push({ m: o, fur: o.material as THREE.Material })
  })

  const hat = new THREE.Group()
  const hatModel = part(kit, 'hard_hat')
  if (hatModel) hat.add(hatModel)
  else {
    hat.add(mesh(new THREE.SphereGeometry(0.16, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat.hardHat))
    hat.add(mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.025, 16), mat.hardHat))
    hat.add(mesh(new THREE.BoxGeometry(0.04, 0.05, 0.3), mat.hardHat, 0, 0.14, 0))
  }
  hat.position.set(0, 0.42, -0.15)
  hat.rotation.x = -0.45
  pop.add(hat)

  const cat = new THREE.Group()
  const catModel = part(kit, 'cat_decoy')
  const ears: THREE.Object3D[] = []
  if (catModel) {
    cat.add(catModel)
    for (const n of ['cat_ear_l', 'cat_ear_r']) { const e = catModel.getObjectByName(n); if (e) ears.push(e) }
  } else buildCodeCat(cat, ears)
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
  const moundModel = part(kit, 'mound')
  mound.add(moundModel ?? mesh(MOUND_GEO, mat.mound))
  const d = new THREE.Mesh(HOLE_GEO, mat.hole)
  d.position.y = moundModel ? 0.075 : 0.105 // the Blender mound's throat is a little deeper
  mound.add(d)
  // A thief dives with a carrot in its paws.
  const loot = carrot(kit)
  loot.scale.setScalar(0.9)
  loot.rotation.x = -1.9
  loot.position.set(0, 0.5, 0.2)
  loot.visible = false
  pop.add(loot)
  return { base, pop, mole, moleMeshes, hat, cat, ears: ears.map((o) => ({ o, x: o.rotation.x })), stars, ground, mound, loot }
}

function mallet(kit: Model) {
  const g = new THREE.Group()
  const arm = new THREE.Group() // swings about the hand
  g.add(arm)
  const handle = part(kit, 'mallet_handle')
  arm.add(handle ?? mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.7, 8), mat.handle, 0, 0.3, 0))
  const head = new THREE.Group()
  head.position.y = 0.66
  // The barrel lies along the swing (local z), so the flat end leads and hits
  // the mole, not the round side.
  const headModel = part(kit, 'mallet_head') // its barrel lies along x: turn it to z
  let headMesh: THREE.Mesh
  if (headModel) {
    headModel.rotation.y = Math.PI / 2
    head.add(headModel)
    headMesh = (headModel.getObjectByName('head_wood') as THREE.Mesh | undefined) ?? (headModel.children[0] as THREE.Mesh)
  } else {
    headMesh = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 14), mat.head)
    head.add(headMesh)
    for (const s of [-1, 1]) head.add(mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.03, 14), mat.band, 0, s * 0.12, 0))
    head.rotation.x = Math.PI / 2
  }
  const headMat = headMesh.material as THREE.Material
  arm.add(head)
  // Motion smear: two faint copies of the head that trail it on the way down.
  const ghostGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.32, 10)
  const ghosts = [0, 1].map(() => {
    const gh = new THREE.Group()
    const m = new THREE.Mesh(ghostGeo, mat.ghost)
    m.position.y = 0.66
    m.rotation.x = Math.PI / 2
    gh.add(m)
    gh.visible = false
    g.add(gh)
    return gh
  })
  g.visible = false
  return { g, arm, head, headMesh, headMat, ghosts }
}

export function GardenScene({ hm }: { hm: Heightmap }) {
  const kit = useModel(GARDEN_URL)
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
    const sc = scarecrow(kit)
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
  }, [hm, kit])

  const carrots = useMemo(() => CARROTS.map((c) => {
    const o = carrot(kit)
    const x = BED.x + c.dx, z = BED.z + c.dz
    o.position.set(x, sampleHeight(hm, x, z) + 0.04, z)
    o.rotation.y = c.dx
    o.scale.setScalar(1.6)
    return o
  }), [hm, kit])
  const model = useMoleModel()
  const rigs = useMemo(() => HOLES.map((_, i) => moleRig(hm, i, model, kit)), [hm, model, kit])
  const hammer = useMemo(() => mallet(kit), [kit])
  // Per-carrot tug (seconds since a mole grabbed it), per-hole cat puff, the round they belong to.
  const anim = useMemo(() => ({ session: null as WhackSession | null, tug: CARROTS.map(() => -1), puff: HOLES.map(() => 0), dust: HOLES.map(() => 0), arm: MALLET.rest }), [])

  useEffect(() => registerGameState('whack', whackState), [])
  useEffect(() => () => {
    statics.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.shared) return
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
          juice.ring(p.x, gy(p.x, p.z), p.z, SLAM.radius, '#fff3c4')
          juice.clods(p.x, gy(p.x, p.z) + 0.1, p.z, 14, '#7a5232', 2.2)
        } else {
          const hx = p.x + Math.sin(s.swingHeading) * 0.9, hz = p.z + Math.cos(s.swingHeading) * 0.9
          juice.clods(hx, gy(hx, hz) + 0.08, hz, 4, '#7a5232', 1.2)
        }
        return
      }
      if (e.kind === 'steal') { anim.tug[e.carrot] = 0; feel.shown.tugs++; return }
      if (!('hole' in e)) return
      const c = holeAt(e.hole), y = gy(c.x, c.z)
      if (e.kind === 'dust') anim.dust[e.hole] = 0.35
      else if (e.kind === 'pop') juice.clods(c.x, y + 0.2, c.z, 6, '#7a5232', 1.6)
      else if (e.kind === 'clank') juice.ring(c.x, y, c.z, 0.7, '#ffcf2e')
      else if (e.kind === 'cat') {
        anim.puff[e.hole] = 0.6
        juice.popup(c.x, y + 1.3, c.z, '-20', 'mrrow!', '#ff8a7a')
      } else if (e.kind === 'bonk') {
        const gold = e.moleKind === 'gold'
        juice.clods(c.x, y + 0.2, c.z, gold ? 14 : 9, '#7a5232', 2)
        juice.ring(c.x, y, c.z, gold ? 1.4 : 0.9, gold ? '#ffd23f' : '#fff3c4')
        const sub = s && s.big > 0 ? 'Frenzy x2' : e.combo >= 3 ? `${e.combo} in a row!` : ''
        juice.popup(c.x, y + 1.4, c.z, `+${e.points}`, sub, gold ? '#ffd23f' : e.moleKind === 'hat' ? '#ffcf2e' : '#ffffff')
      }
    }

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
        if (tg - dt < 0.3) { juice.clods(x, y + 0.05, z, 7, '#7a5232', 1.4); fx.puff(x, y + 0.1, z, 0.4) }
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
      const leaving = h.phase === 'up' && h.kind !== 'cat' && h.up - h.t < LATE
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
        r.ears.forEach((e, k) => { e.o.rotation.x = e.x - Math.max(0, Math.sin(t * 5 + k * 2)) * 0.3 })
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
      // Turn to the swing quickly but not in one frame (the shortest way round).
      const yaw = s.swinging ? s.swingHeading : whack.facing
      const dy = Math.atan2(Math.sin(yaw - hammer.g.rotation.y), Math.cos(yaw - hammer.g.rotation.y))
      if (!frozen) hammer.g.rotation.y += dy * (1 - Math.exp(-dt * (s.swinging ? 40 : 12)))
      // Lift behind the shoulder, whip down onto the mole at the hit, bounce, carry; held still in a hit-stop.
      const st = s.swinging ? SWING.time - s.swingLeft : 0
      // Aim the face at the top of a mole 0.9 m ahead of the player, from wherever the hand is.
      const hand = playerRequests.hand
      const ax = p.x + Math.sin(yaw) * 0.9 - hand.x, az = p.z + Math.cos(yaw) * 0.9 - hand.z
      const ahead = ax * Math.sin(yaw) + az * Math.cos(yaw)
      const impact = malletImpact(ahead, gy(p.x + Math.sin(yaw) * 0.9, p.z + Math.cos(yaw) * 0.9) + 0.3 - hand.y)
      if (!frozen) anim.arm = s.swinging ? malletAngle(st, SWING.time, SWING.hitAt, impact) : anim.arm + (MALLET.rest - anim.arm) * (1 - Math.exp(-dt * 14))
      hammer.arm.rotation.x = anim.arm
      // Smear: ghost heads trail the head on the whip down and just after.
      const down = s.swinging && st > SWING.hitAt * 0.6 && st < SWING.hitAt + 0.06
      hammer.ghosts.forEach((gh, n) => {
        gh.visible = down
        gh.rotation.x = anim.arm - (n + 1) * 0.3
      })
      const big = s.big > 0
      hammer.g.scale.setScalar(big ? 1.5 + Math.sin(t * 12) * 0.05 : 1)
      hammer.headMesh.material = big ? mat.bigHead : hammer.headMat
    }
  })

  return (
    <>
      <primitive object={statics} />
      {carrots.map((c, i) => <primitive key={`c${i}`} object={c} />)}
      {rigs.map((r, i) => <primitive key={`m${i}`} object={r.base} />)}
      {rigs.map((r, i) => <primitive key={`h${i}`} object={r.mound} />)}
      <primitive object={hammer.g} />
    </>
  )
}
