import { useEffect, useMemo } from 'react'
import { useModel } from '../../scene/useModel'
import { DENS_URL } from '../animals/Dens'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerGameState } from '../../debug/testHooks'
import { player } from '../../player/motor'
import { animalState } from '../../animals/state'
import { mulberry32 } from '../../world/geometry'
import { eggRaid, eggRaidState, nearestEgg } from './eggs'
import { BALES, DEN, GRASS, GROUND_NESTS, COOP, EggSession, type EggKind } from './rules'
import { eggSpots } from './spots'
import { eggBales } from './shelf'

/**
 * Egg Raid's world, always there: hay bales up to the chicken coop's nest
 * boxes, straw nests round the yard (bigger ones for a clutch), the snake's rock pile and patches of long
 * grass to hide in, and eggs in the nests. During a round it draws that round's
 * eggs, a "!" over chickens that have seen you and a glow on the eggs when the
 * snake tastes the air. The coop (scene/ChickenCoop.tsx) and the chickens
 * (scene/Chickens.tsx, the farm flock; eggs.ts claims the round's birds) are the farm's.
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

/** Straw running along a small square bale: streaky gold, a few dark stalks. */
function baleTexture() {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = '#d6b55c'
  g.fillRect(0, 0, 128, 64)
  const rand = mulberry32(91)
  for (let i = 0; i < 260; i++) {
    const y = rand() * 64, x = rand() * 128, len = 12 + rand() * 40
    g.strokeStyle = ['#e8cd7a', '#bf9a45', '#f0dc94', '#a98838'][Math.floor(rand() * 4)]
    g.lineWidth = 1 + rand() * 1.5
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + len, y + (rand() - 0.5) * 3)
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}
let baleMat: THREE.MeshStandardMaterial | null = null
const twineMat = std('#c2462e')

/**
 * The hay bales against the coop's nest boxes (shelf.ts): small square bales with two strings
 * of twine round each.
 */
function baleMeshes(hm: Heightmap) {
  baleMat ??= new THREE.MeshStandardMaterial({ map: baleTexture(), roughness: 1 })
  const g = new THREE.Group()
  const { w, h, l } = BALES
  const geo = new THREE.BoxGeometry(w, h, l)
  const band = new THREE.BoxGeometry(w + 0.012, h + 0.012, 0.018)
  for (const b of eggBales(hm)) {
    const ground = sampleHeight(hm, b.x, b.z)
    for (let k = 0, y = b.top - h / 2; y + h / 2 > ground + 0.03 && k < 3; k++, y -= h) {
      const bale = new THREE.Group()
      bale.position.set(b.x, y, b.z)
      bale.quaternion.copy(b.q)
      // A touch untidy: each bale sits a little off square.
      bale.rotateY((k % 2 ? 1 : -1) * 0.035)
      bale.add(mesh(geo, baleMat))
      for (const z of [-l * 0.27, l * 0.27]) bale.add(mesh(band, twineMat, 0, 0, z))
      g.add(bale)
    }
  }
  return g
}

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

export function EggScene({ hm }: { hm: Heightmap }) {
  const spots = useMemo(() => eggSpots(hm), [hm])
  const dens = useModel(DENS_URL)
  const statics = useMemo(() => {
    const rand = mulberry32(57)
    const g = new THREE.Group()
    g.add(baleMeshes(hm))
    GROUND_NESTS.forEach((gn, i) => {
      const n = nest(rand)
      const p = spots.nests[i]
      n.position.set(p.x, p.y - 0.03, p.z)
      if ((gn.clutch ?? 1) > 1) n.scale.setScalar(1.45)
      n.rotation.y = rand() * 6
      g.add(n)
    })
    const sun = dens?.getObjectByName('snake_rocks')
    if (sun) {
      // The Blender sunning rocks: the same six spots as the code rocks, sunk to the lowest ground under them.
      const o = sun.clone()
      let y = sampleHeight(hm, DEN.x, DEN.z)
      for (let k = 0; k < 8; k++) y = Math.min(y, sampleHeight(hm, DEN.x + Math.sin(k * 0.785) * 1.2, DEN.z + Math.cos(k * 0.785) * 1.2))
      o.position.set(DEN.x, y - 0.03, DEN.z)
      o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = c.receiveShadow = true; c.userData.shared = true } })
      g.add(o)
      for (let k = 0; k < 18; k++) rand() // keep the rest of the scene's random layout the same
    } else g.add(rocks(hm, rand))
    g.add(longGrass(hm, rand))
    return g
  }, [hm, spots, dens])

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
    // "!" over a chicken that has seen you (the chickens themselves are the farm flock, scene/Chickens.tsx).
    if (!bangMat.map) bangMat.map = bangTexture()
    const bangs = Array.from({ length: 4 }, () => {
      const b = new THREE.Sprite(bangMat)
      b.scale.setScalar(0.24)
      b.visible = false
      b.renderOrder = 10
      return b
    })
    const g = new THREE.Group()
    g.add(eggs, ...gold, ...glows, ...bangs)
    return { g, eggs, gold, glows, bangs }
  }, [])

  // Between rounds the nests still hold eggs (a round starts from the same seed).
  const ambient = useMemo(() => new EggSession('hatchling', 5, spots), [spots])

  useEffect(() => registerGameState('eggs', eggRaidState), [])
  useEffect(() => () => {
    for (const g of [statics, dyn.g]) g.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.shared) return
      o.geometry.dispose()
    })
  }, [statics, dyn])

  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), s: new THREE.Vector3(1, 1, 1), p: new THREE.Vector3(), c: new THREE.Color() }), [])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const run = eggRaid.session
    const pl = player.motor?.pos
    // Far away: nothing to draw or tick (the bales and nests stay).
    const far = !pl || Math.hypot(pl.x - COOP.x, pl.z - COOP.z) > 150
    dyn.g.visible = !far || !!run
    if (!dyn.g.visible) return
    const s = run ?? ambient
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
    // "!" over the round's chickens while they're alarmed or just set off after you.
    const cs = run?.chickens ?? []
    dyn.bangs.forEach((b, i) => {
      const c = cs[i]
      b.visible = !!c && (c.mode === 'alert' || (c.mode === 'chase' && c.t < 1.5))
      if (b.visible) b.position.set(c.x, sampleHeight(hm, c.x, c.z) + (c.kind === 'rooster' ? 0.95 : 0.78) + Math.sin(t * 10) * 0.02, c.z)
    })
  })

  return (
    <group>
      <primitive object={statics} />
      <primitive object={dyn.g} />
    </group>
  )
}
