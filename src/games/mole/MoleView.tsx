import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { frameInput } from '../../controls/frameInput'
import { useWorld, world, type PlayerStatus } from '../../world/store'
import { useFade } from '../../ui/hud/travel'
import { registerGameState } from '../../debug/testHooks'
import { activeRun } from '../activities'
import { DEN, mole, moleMode, tickMole, type MoleMode } from './mole'
import { MOLE } from './moleSim'
import { HAWK } from './hawk'
import { animateMole, buildMole, useMoleModel } from './moleModel'
import { modelPart } from '../../scene/modelPart'
import { useModel } from '../../scene/useModel'

/** Blender hawk, worm, treasures and deep-dig roots (scripts/blender/props/molekit.py). */
export const MOLE_KIT_URL = '/models/props/molekit.glb'
import { DeepDigView } from './DeepDigView'
import { foundTreasures, TREASURES, type Treasure } from './deepDig'
import { rumble } from '../../controls/rumble'
import { loop } from '../../audio/sfx'
import { playerRequests } from '../playerApi'
import { moleJuice } from './moleJuice'

/**
 * The playable mole in the scene: the den molehill (a mole peeks out of it),
 * the dirt ridge and molehills it leaves, the mole itself with an x-ray ghost
 * while it's under the grass, worms, the hawk and its shadow, and the camera
 * while you're the mole. The rules are in mole.ts; Player.tsx steps aside.
 * Mount after <Player/> so it runs after the character each frame.
 */
export function MoleView({ hm }: { hm: Heightmap }) {
  const camera = useThree((s) => s.camera)
  const model = useMoleModel()
  const moleObj = useMemo(() => buildMole(model), [model])
  const ghost = useMemo(() => ghostOf(moleObj), [moleObj])
  const peeker = useMemo(() => buildMole(model), [model])
  const kit = useModel(MOLE_KIT_URL)
  const hawk = useMemo(() => buildHawk(kit), [kit])
  const shadow = useMemo(() => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.9, 24), new THREE.MeshBasicMaterial({ color: '#1e1a14', transparent: true, opacity: 0.35, depthWrite: false, depthTest: false }))
    m.rotation.x = -Math.PI / 2
    m.renderOrder = 2
    return m
  }, [])
  const ridge = useMemo(() => new Ridge(hm), [hm])
  const hills = useMemo(() => new Hills(hm), [hm])
  const worms = useMemo(() => new WormsView(hm), [hm])
  const spray = useMemo(() => new DirtSpray(), [])
  const shelf = useMemo(() => buildShelf(hm), [hm])
  const baseScale = useMemo(() => moleObj.scale.clone(), [moleObj])
  const den = useMemo(() => {
    const m = new THREE.Mesh(hillGeo, dirtMat)
    m.scale.set(1.6, 1.4, 1.6)
    m.position.set(DEN.x, sampleHeight(hm, DEN.x, DEN.z) - 0.02, DEN.z)
    m.receiveShadow = true
    return m
  }, [hm])
  // The Blender molehill (0.3 m round like hillGeo) once the mole model is in.
  useEffect(() => {
    const part = model?.parent && modelPart(model.parent, 'molehill')
    if (!part) return
    for (const m of [den, hills.mesh]) { m.geometry = part.geometry; m.material = part.material; m.castShadow = true }
    return () => { for (const m of [den, hills.mesh]) { m.geometry = hillGeo; m.material = dirtMat } }
  }, [model, den, hills])
  // The Blender worm and treasures once the kit is in.
  useEffect(() => {
    const w = kit && modelPart(kit, 'worm')
    if (w) worms.setGeometry(w.geometry)
    if (kit) shelf.useModels(kit)
  }, [kit, worms, shelf])
  const cam = useRef({ pos: new THREE.Vector3(), target: new THREE.Vector3(), hud: 0, snap: true, mode: '' as MoleMode, t: 0, seen: { bonk: -9, eat: -9, swoop: -9, pop: -9, dive: -9, treasure: -9 }, shelfN: -1 })

  useEffect(() => registerGameState('mole', () => ({
    mode: moleMode(),
    x: mole.sim ? Math.round(mole.sim.x * 100) / 100 : null,
    z: mole.sim ? Math.round(mole.sim.z * 100) / 100 : null,
    eaten: mole.eaten,
    hills: mole.sim?.hillCount ?? 0,
    ridge: mole.sim?.trailCount ?? 0,
    wormsAlive: mole.worms ? mole.worms.list.filter((w) => w.alive).length : 0,
    nearestWorm: (() => {
      const sim = mole.sim
      if (!sim || !mole.worms) return null
      let best: { dx: number; dz: number; d: number } | null = null
      for (const w of mole.worms.list) {
        const d = Math.hypot(w.x - sim.x, w.z - sim.z)
        if (w.alive && (!best || d < best.d)) best = { dx: Math.round((w.x - sim.x) * 10) / 10, dz: Math.round((w.z - sim.z) * 10) / 10, d: Math.round(d * 10) / 10 }
      }
      return best
    })(),
    hawk: mole.hawk.state,
    swoops: mole.hawk.swoops,
    deep: mole.deep ? { r: mole.deep.mole.r, c: mole.deep.mole.c, eaten: mole.deep.eaten, found: mole.deep.found } : null,
    message: mole.message,
  })), [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    const c = cam.current
    c.t += dt
    const sim = mole.sim
    peeker.visible = !mole.active && !activeRun()
    if (peeker.visible) {
      // A mole peeking out of the den, sniffing, to say "come and play".
      const y = sampleHeight(hm, DEN.x, DEN.z)
      peeker.position.set(DEN.x, y + 0.02 + Math.max(0, Math.sin(c.t * 0.8)) * 0.06, DEN.z)
      peeker.rotation.set(-0.5, c.t * 0.3, 0)
      animateMole(peeker, c.t, { sniff: 1 })
    }

    if (mole.active && sim) {
      const w = world()
      const playing = w.mode === 'walk' && !w.uiBlocking
      const inp = frameInput
      if (playing) {
        mole.camYaw -= inp.lookX
        mole.camPitch = THREE.MathUtils.clamp(mole.camPitch - inp.lookY, -1.2, 0.15)
      }
      // The hawk is coming: tip the camera up so its shadow and the bird are in view.
      if (mole.hawk.state === 'circling' && mole.camPitch < 0.1 && inp.lookY === 0) mole.camPitch += (0.1 - mole.camPitch) * (1 - Math.exp(-dt * 1.5))
      const fx = -Math.sin(mole.camYaw), fz = -Math.cos(mole.camYaw)
      const rx = Math.cos(mole.camYaw), rz = -Math.sin(mole.camYaw)
      const mx = playing ? inp.moveX : 0, my = playing ? inp.moveY : 0
      tickMole(dt, {
        wishX: fx * my + rx * mx, wishZ: fz * my + rz * mx, fast: playing && inp.sprint,
        actions: playing ? inp.actions : new Set(), stickX: mx, stickY: my,
      })
    }

    // Fade through black going into or out of the deep dig.
    const mode = moleMode()
    if ((mode === 'deep') !== (c.mode === 'deep') && c.mode !== '' && mode !== '') {
      useFade.setState({ on: true })
      setTimeout(() => useFade.setState({ on: false }), 200)
    }
    if (mode !== c.mode) c.snap = true
    c.mode = mode

    // ---- The mole, its ghost, the ridge and the hills ----
    ridge.update(sim, c.t)
    hills.update(sim)
    const showMole = mode === 'under' || mode === 'up'
    moleObj.visible = ghost.visible = showMole
    if (showMole && sim) {
      const y = sim.y - (sim.under ? 0.1 : 0)
      moleObj.position.set(sim.x, y, sim.z)
      moleObj.rotation.set(0, sim.heading, 0)
      ghost.rotation.copy(moleObj.rotation)
      // Squash and stretch: a springy hop out of a pop, a squash going into a dive, a squish on a bonk.
      const now = mole.time
      const spring = (at: number, len = 0.5) => { const a = now - at; return a >= 0 && a < len ? Math.exp(-a * 7) * Math.cos(a * 20) : 0 }
      const pop = spring(mole.popAt), dive = spring(mole.diveAt), bonk = spring(mole.bonkAt, 0.35)
      const sy = 1 + 0.3 * pop - 0.3 * dive - 0.15 * bonk
      const sxz = 1 - 0.15 * pop + 0.18 * dive + 0.12 * bonk
      moleObj.scale.set(baseScale.x * sxz, baseScale.y * sy, baseScale.z * (sxz - 0.1 * bonk))
      const hop = now - mole.popAt < 0.4 ? Math.sin(((now - mole.popAt) / 0.4) * Math.PI) * 0.18 : 0
      moleObj.position.y += hop
      ghost.scale.copy(moleObj.scale)
      ghost.position.copy(moleObj.position)
      const moving = sim.speed > 0.1 ? 1 : 0
      animateMole(moleObj, c.t, { dig: moving, sniff: moving ? 0.3 : 1 })
      animateMole(ghost, c.t, { dig: moving, sniff: moving ? 0.3 : 1 })
    }
    worms.update(mode === 'under' || mode === 'up', c.t)

    // Dirt chunks flicked up behind a burrowing mole, and a burst on pops and dives.
    if (sim && showMole) {
      const fwdX = Math.sin(sim.heading), fwdZ = Math.cos(sim.heading)
      spray.gold = moleJuice.frenzy > 0
      if (sim.under && sim.speed > 0.1) spray.emit(dt * (18 + sim.speed * 10), sim.x - fwdX * 0.15, sim.ground() + 0.03, sim.z - fwdZ * 0.15, -fwdX, -fwdZ, 1)
      const sn = c.seen
      if (mole.popAt !== sn.pop) { sn.pop = mole.popAt; spray.burst(14, sim.x, sim.ground() + 0.05, sim.z) }
      if (mole.diveAt !== sn.dive) { sn.dive = mole.diveAt; spray.burst(10, sim.x, sim.ground() + 0.05, sim.z) }
    }
    spray.update(dt, hm)

    // Sound that keeps going: digging follows speed; a low hum in the deep dig.
    loop('dig', mode === 'under' && sim ? Math.min(1, sim.speed / MOLE.burrowFast) : 0)
    loop('hum', mode === 'deep' ? 1 : 0)

    // Shake and rumble when something happens: a bonk, a worm, the hawk.
    const sn = c.seen
    let shake = 0
    const kick = (at: number, amp: number, len: number) => { const a = mole.time - at; if (a >= 0 && a < len) shake = Math.max(shake, amp * (1 - a / len)) }
    if (mole.active) {
      kick(mole.bonkAt, 0.05, 0.3); kick(mole.eatAt, mole.eatGold ? 0.04 : 0.015, 0.25); kick(mole.swoopAt, 0.1, 0.5)
      if (mole.bonkAt !== sn.bonk) { sn.bonk = mole.bonkAt; rumble(0.6, 0.2, 120) }
      if (mole.eatAt !== sn.eat) { sn.eat = mole.eatAt; rumble(mole.eatGold ? 0.4 : 0.1, mole.eatGold ? 0.7 : 0.35, mole.eatGold ? 220 : 70) }
      if (mole.swoopAt !== sn.swoop) { sn.swoop = mole.swoopAt; rumble(1, 0.6, 350) }
      if (mole.treasureAt !== sn.treasure) { sn.treasure = mole.treasureAt; rumble(0.3, 0.8, 400) }
      // The shared kit's shake (juice.shake) goes to the player's camera, which is idle while you're the mole: play it here.
      if (playerRequests.shake > 0.002) { shake = Math.max(shake, playerRequests.shake); playerRequests.shake *= Math.exp(-dt * 16) } else playerRequests.shake = 0
    }

    // The treasure shelf by the den shows what's been found.
    const found = foundTreasures()
    if (found.length !== c.shelfN && c.hud === 0) { c.shelfN = found.length; shelf.show(found) }

    // ---- The hawk ----
    const hk = mole.hawk
    hawk.visible = shadow.visible = showMole && hk.visible
    if (hawk.visible && sim) {
      const gy = sampleHeight(hm, hk.x, hk.z)
      hawk.position.set(hk.x, gy + hk.alt, hk.z)
      // Fly along the circle (tangent), wings flapping lazily.
      hawk.rotation.y = Math.atan2(hk.x - sim.x, hk.z - sim.z)
      const flap = Math.sin(c.t * (hk.state === 'swoop' ? 2 : 5)) * 0.35
      ;(hawk.userData.wings as THREE.Object3D[])[0].rotation.x = -flap
      ;(hawk.userData.wings as THREE.Object3D[])[1].rotation.x = flap
      shadow.position.set(hk.x, gy + 0.04, hk.z)
      const near = 1 - Math.min(1, hk.alt / HAWK.alt)
      shadow.scale.setScalar(0.7 + near * 0.6)
      ;(shadow.material as THREE.MeshBasicMaterial).opacity = 0.2 + near * 0.3
    }

    // ---- Camera (the deep dig has its own) ----
    if ((mode === 'under' || mode === 'up') && sim) {
      const target = new THREE.Vector3(sim.x, sim.ground() + 0.25, sim.z)
      const cp = Math.cos(mole.camPitch)
      const off = new THREE.Vector3(Math.sin(mole.camYaw) * cp, -Math.sin(mole.camPitch), Math.cos(mole.camYaw) * cp)
      // Far and high enough to see over the standing hay (0.6-0.9 m) on the hay field.
      const want = target.clone().addScaledVector(off, 3.6)
      want.y = Math.max(want.y, sampleHeight(hm, want.x, want.z) + 0.35)
      if (c.snap) { c.pos.copy(want); c.target.copy(target) }
      else { c.pos.lerp(want, 1 - Math.exp(-dt * 12)); c.target.lerp(target, 1 - Math.exp(-dt * 16)) }
      camera.position.copy(c.pos)
      if (shake > 0) camera.position.add(new THREE.Vector3(Math.sin(c.t * 61) * shake, Math.sin(c.t * 53 + 1) * shake, Math.sin(c.t * 47 + 2) * shake))
      camera.lookAt(c.target)
      c.snap = false
    }

    // ---- HUD, a few times a second ----
    c.hud += dt
    if (c.hud > 0.15) {
      c.hud = 0
      const w = world()
      if (w.mole !== mode) useWorld.setState({ mole: mode })
      if (mode) {
        const status: PlayerStatus = mode === 'deep' ? 'digging' : mode === 'under' ? 'burrowing' : 'scurrying'
        const hawkNote = hk.state === 'circling' ? 'A hawk! Dig back in!' : ''
        const deepNote = mole.deep?.message || `Treasures found: ${foundTreasures().length} of ${TREASURES.length}`
        const prompt = mole.message || (mode === 'deep' ? deepNote : hawkNote)
        if (w.status !== status || w.prompt !== prompt) useWorld.setState({ status, prompt })
      }
    }
  })

  return (
    <>
      <primitive object={den} />
      <primitive object={peeker} />
      <primitive object={moleObj} />
      <primitive object={ghost} />
      <primitive object={ridge.mesh} />
      <primitive object={hills.mesh} />
      <primitive object={worms.group} />
      <primitive object={hawk} />
      <primitive object={shadow} />
      <primitive object={spray.mesh} />
      <primitive object={shelf.group} />
      <DeepDigView hm={hm} />
    </>
  )
}

const dirtMat = new THREE.MeshLambertMaterial({ color: '#6e4b30', flatShading: true })
const goldDirtMat = new THREE.MeshLambertMaterial({ color: '#e8b53a', emissive: '#5a3c00', flatShading: true })
/** A molehill: a squashed lumpy dome, ~0.6 m across. */
const hillGeo = (() => {
  const g = new THREE.SphereGeometry(0.3, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const k = 1 + 0.12 * Math.sin(x * 23 + z * 17)
    p.setXYZ(i, x * k, y * 0.55 * k, z * k)
  }
  g.computeVertexNormals()
  return g
})()

/** The same mole drawn as a soft glow only where the ground hides it, so you can see it under the grass. */
function ghostOf(src: THREE.Group) {
  const mat = new THREE.MeshBasicMaterial({ color: '#ffe2b0', transparent: true, opacity: 0.45, depthWrite: false, depthFunc: THREE.GreaterDepth })
  const g = src.clone(true)
  g.userData = { ...src.userData }
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh
      m.material = mat
      m.castShadow = false
      m.renderOrder = 5
    }
  })
  return g
}
/** A friendly round red-tailed hawk: body, two wings (children 1 and 2, flap about x), a tail fan, a head. Faces +x. */
function buildHawk(kit: THREE.Object3D | null) {
  const g = new THREE.Group()
  const src = kit?.getObjectByName('hawk')
  if (src) {
    const m = src.clone()
    m.position.set(0, 0, 0)
    m.traverse((o) => { o.castShadow = true })
    g.add(m)
    g.userData.wings = [m.getObjectByName('wing_l')!, m.getObjectByName('wing_r')!]
    return g
  }
  const brown = new THREE.MeshLambertMaterial({ color: '#7a5634' })
  const pale = new THREE.MeshLambertMaterial({ color: '#e6d3b0' })
  const rust = new THREE.MeshLambertMaterial({ color: '#b5553a' })
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8), pale)
  body.scale.set(1.6, 0.8, 0.8)
  const wingGeo = new THREE.SphereGeometry(1, 12, 6)
  const wing = (side: 1 | -1) => {
    const pivot = new THREE.Group()
    const w = new THREE.Mesh(wingGeo, brown)
    w.scale.set(0.28, 0.03, 0.55)
    w.position.set(-0.05, 0, side * 0.55)
    w.rotation.y = side * 0.25
    pivot.add(w)
    return pivot
  }
  // A rounded rust-red tail fan.
  const tail = new THREE.Mesh(new THREE.CircleGeometry(0.22, 12, Math.PI * 0.7, Math.PI * 0.6), rust)
  tail.rotation.x = -Math.PI / 2
  tail.position.x = -0.2
  ;(tail.material as THREE.Material).side = THREE.DoubleSide
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), brown)
  head.position.x = 0.38
  g.add(body, wing(1), wing(-1), tail, head)
  g.userData.wings = [g.children[1], g.children[2]]
  return g
}

/**
 * The raised dirt ridge behind a burrowing mole: a ribbon with a little hump
 * profile following MoleSim's ring buffer of trail points, one segment per
 * pair of points in the same run. Written incrementally.
 */
class Ridge {
  static readonly PROFILE: [number, number][] = [[-0.2, -0.01], [-0.12, 0.04], [0, 0.065], [0.12, 0.04], [0.2, -0.01]]
  readonly mesh: THREE.Mesh
  private readonly pos: THREE.BufferAttribute
  private readonly col: THREE.BufferAttribute
  private written = 0
  /** Segments before this one are fully risen; the newest few heave up with a little overshoot. */
  private settled = 0
  private readonly born: Float32Array
  private readonly perSeg = (Ridge.PROFILE.length - 1) * 6
  static readonly HEAVE = 0.4

  private readonly hm: Heightmap

  constructor(hm: Heightmap) {
    this.hm = hm
    this.born = new Float32Array(MOLE.trailCap)
    const n = MOLE.trailCap * this.perSeg
    const geo = new THREE.BufferGeometry()
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3)
    this.col = new THREE.BufferAttribute(new Float32Array(n * 3), 3)
    this.pos.setUsage(THREE.DynamicDrawUsage)
    this.col.setUsage(THREE.DynamicDrawUsage)
    geo.setAttribute('position', this.pos)
    geo.setAttribute('color', this.col)
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
    this.mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }

  update(sim: { trailCount: number; trailX: Float32Array; trailZ: Float32Array; trailRun: Int32Array } | null, t: number) {
    if (!sim) return
    const cap = MOLE.trailCap
    if (sim.trailCount < this.written) this.written = this.settled = 0
    for (let i = this.written; i < sim.trailCount; i++) this.born[i % cap] = t
    // Rewrite every segment still rising (and any new ones); the rest stay as written.
    const from = Math.max(this.settled, sim.trailCount - cap + 1, 1)
    if (from >= sim.trailCount) { this.written = sim.trailCount; return }
    // (three clears the update ranges once uploaded; more than one update can come before a render.)
    let settled = from
    for (let i = from; i < sim.trailCount; i++) {
      const age = t - this.born[i % cap]
      if (age >= Ridge.HEAVE && settled === i) settled = i + 1
      this.writeSeg(sim, i, heave(age))
    }
    this.settled = settled
    this.written = sim.trailCount
    this.pos.needsUpdate = true
    this.col.needsUpdate = true
  }

  private writeSeg(sim: { trailX: Float32Array; trailZ: Float32Array; trailRun: Int32Array }, i: number, rise = 1) {
    const cap = MOLE.trailCap
    const a = (i - 1) % cap, b = i % cap
    const slot = b * this.perSeg
    const p = this.pos.array as Float32Array, c = this.col.array as Float32Array
    const start = slot * 3, len = this.perSeg * 3
    this.pos.addUpdateRange(start, len)
    this.col.addUpdateRange(start, len)
    if (sim.trailRun[a] !== sim.trailRun[b]) { p.fill(0, start, start + len); return }
    const ax = sim.trailX[a], az = sim.trailZ[a], bx = sim.trailX[b], bz = sim.trailZ[b]
    let dx = bx - ax, dz = bz - az
    const l = Math.hypot(dx, dz) || 1
    dx /= l; dz /= l
    // Side vector, and a touch of overlap so segments join without gaps.
    const sx = -dz, sz = dx
    const ex = dx * 0.04, ez = dz * 0.04
    const pt = (x: number, z: number, k: number, out: number[]) => {
      const [o, h] = Ridge.PROFILE[k]
      const px = x + sx * o, pz = z + sz * o
      out.push(px, sampleHeight(this.hm, px, pz) + (h + 0.01) * rise - 0.01 * (1 - rise), pz)
    }
    const v: number[] = []
    for (let k = 0; k < Ridge.PROFILE.length - 1; k++) {
      const A: number[] = [], B: number[] = []
      pt(ax - ex, az - ez, k, A); pt(ax - ex, az - ez, k + 1, A)
      pt(bx + ex, bz + ez, k, B); pt(bx + ex, bz + ez, k + 1, B)
      // Two triangles: a0 a1 b0, a1 b1 b0 (counter-clockwise from above, so they face up).
      v.push(A[0], A[1], A[2], A[3], A[4], A[5], B[0], B[1], B[2])
      v.push(A[3], A[4], A[5], B[3], B[4], B[5], B[0], B[1], B[2])
    }
    p.set(v, start)
    // Fresh dark soil along the top, drier crumbs on the flanks, a little variation.
    const tone = 0.85 + 0.3 * cellNoise(i)
    for (let k = 0; k < this.perSeg; k++) {
      const quad = Math.floor(k / 6)
      const col = quad === 1 || quad === 2 ? RIDGE_TOP : RIDGE_FLANK
      c[start + k * 3] = col.r * tone; c[start + k * 3 + 1] = col.g * tone; c[start + k * 3 + 2] = col.b * tone
    }
  }
}

/** How high a new ridge segment stands at this age: pushes up past full height, then settles. */
const heave = (age: number) => (age >= Ridge.HEAVE ? 1 : Math.max(0, 1 - Math.exp(-age * 9) * Math.cos(age * 14)))

const RIDGE_TOP = new THREE.Color('#4b3121')
const RIDGE_FLANK = new THREE.Color('#6a4d33')
const cellNoise = (i: number) => (Math.sin(i * 12.9898) * 43758.5453) % 1 * 0.5 + 0.5

/** Every molehill the mole has made (pops, dives, the den), as one instanced mesh. */
class Hills {
  readonly mesh: THREE.InstancedMesh
  private seen = -1
  private readonly m = new THREE.Matrix4()
  private readonly q = new THREE.Quaternion()
  private readonly s = new THREE.Vector3()
  private readonly p = new THREE.Vector3()

  private readonly hm: Heightmap

  constructor(hm: Heightmap) {
    this.hm = hm
    this.mesh = new THREE.InstancedMesh(hillGeo, dirtMat, MOLE.hillCap)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.receiveShadow = true
  }

  update(sim: { hills: { x: number; z: number }[]; hillCount: number } | null) {
    if (!sim || sim.hillCount === this.seen) return
    this.seen = sim.hillCount
    sim.hills.forEach((h, i) => {
      const k = 0.85 + 0.3 * ((Math.sin(h.x * 12.9 + h.z * 78.2) + 1) / 2)
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, h.x * 3.1)
      this.p.set(h.x, sampleHeight(this.hm, h.x, h.z) - 0.02, h.z)
      this.s.setScalar(k)
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s))
    })
    this.mesh.count = sim.hills.length
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

/**
 * Worms that are close by (or sniffed out with worm sense) wriggle up out of
 * the soil: pink, or gold for golden worms. Sensed worms further off get a
 * soft glowing ring so you know which way to dig.
 */
class WormsView {
  readonly group = new THREE.Group()
  private readonly pink: THREE.InstancedMesh
  private readonly gold: THREE.InstancedMesh
  private readonly rings: THREE.InstancedMesh
  /** A glowing bead over each worm you can see, above the standing hay. */
  private readonly beads: THREE.InstancedMesh
  private readonly m = new THREE.Matrix4()
  private readonly e = new THREE.Euler()
  private readonly q = new THREE.Quaternion()
  private readonly s = new THREE.Vector3()
  private readonly p = new THREE.Vector3()

  private readonly hm: Heightmap

  constructor(hm: Heightmap) {
    this.hm = hm
    const geo = new THREE.CapsuleGeometry(0.035, 0.16, 4, 8)
    geo.translate(0, 0.08, 0)
    this.pink = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#e58c8c' }), 24)
    this.gold = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#f4c542', emissive: '#6b4c00' }), 8)
    const ring = new THREE.RingGeometry(0.35, 0.5, 24)
    ring.rotateX(-Math.PI / 2)
    this.rings = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ color: '#fff1a8', transparent: true, opacity: 0.6, depthWrite: false, depthTest: false }), 32)
    this.beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }), 32)
    for (const m of [this.pink, this.gold, this.rings, this.beads]) { m.count = 0; m.frustumCulled = false }
    this.group.add(this.pink, this.gold, this.rings, this.beads)
  }

  /** The Blender worm (upright, origin at its bottom); its vertex colours carry the saddle band. */
  setGeometry(geo: THREE.BufferGeometry) {
    for (const m of [this.pink, this.gold]) {
      m.geometry = geo
      ;(m.material as THREE.MeshLambertMaterial).vertexColors = !!geo.attributes.color
      ;(m.material as THREE.Material).needsUpdate = true
    }
  }

  update(on: boolean, t: number) {
    const sim = mole.sim
    this.group.visible = on && !!sim
    if (!this.group.visible || !sim || !mole.worms) return
    let np = 0, ng = 0, nr = 0, nb = 0
    for (const w of mole.worms.list) {
      if (!mole.worms.shown(w, sim.x, sim.z)) continue
      const y = sampleHeight(this.hm, w.x, w.z)
      const d = Math.hypot(w.x - sim.x, w.z - sim.z)
      if (d < 6) {
        const mesh = w.gold ? this.gold : this.pink
        const i = w.gold ? ng++ : np++
        if (i >= mesh.instanceMatrix.count) continue
        this.e.set(Math.sin(t * 6 + w.id) * 0.5, w.id, Math.cos(t * 5 + w.id) * 0.4)
        this.p.set(w.x, y - 0.06 + 0.04 * Math.sin(t * 3 + w.id), w.z)
        this.s.setScalar(1)
        mesh.setMatrixAt(i, this.m.compose(this.p, this.q.setFromEuler(this.e), this.s))
      }
      if (nb < 32) {
        this.p.set(w.x, y + 1.0 + 0.08 * Math.sin(t * 3 + w.id), w.z)
        this.s.setScalar(w.gold ? 1.4 : 1)
        this.beads.setMatrixAt(nb, this.m.compose(this.p, this.q.identity(), this.s))
        this.beads.setColorAt(nb++, w.gold ? BEAD_GOLD : BEAD_PINK)
      }
      if (d >= 4 && nr < 32) {
        this.p.set(w.x, y + 0.05, w.z)
        this.s.setScalar(1 + 0.25 * Math.sin(t * 4 + w.id))
        this.rings.setMatrixAt(nr++, this.m.compose(this.p, this.q.identity(), this.s))
      }
    }
    this.pink.count = np
    this.gold.count = ng
    this.rings.count = nr
    this.beads.count = nb
    this.pink.instanceMatrix.needsUpdate = this.gold.instanceMatrix.needsUpdate = this.rings.instanceMatrix.needsUpdate = this.beads.instanceMatrix.needsUpdate = true
    if (this.beads.instanceColor) this.beads.instanceColor.needsUpdate = true
  }
}

const BEAD_PINK = new THREE.Color('#ff9fb0')
const BEAD_GOLD = new THREE.Color('#ffd34d')

/**
 * Clods of dirt flicked up behind the mole's paws: small lumps that arc, land
 * and sink away. One instanced mesh, a fixed pool reused round-robin.
 */
class DirtSpray {
  static readonly CAP = 96
  readonly mesh: THREE.InstancedMesh
  private readonly px = new Float32Array(DirtSpray.CAP)
  private readonly py = new Float32Array(DirtSpray.CAP)
  private readonly pz = new Float32Array(DirtSpray.CAP)
  private readonly vx = new Float32Array(DirtSpray.CAP)
  private readonly vy = new Float32Array(DirtSpray.CAP)
  private readonly vz = new Float32Array(DirtSpray.CAP)
  private readonly age = new Float32Array(DirtSpray.CAP).fill(9)
  private readonly size = new Float32Array(DirtSpray.CAP)
  private next = 0
  private carry = 0
  private seed = 1
  private readonly m = new THREE.Matrix4()
  private readonly q = new THREE.Quaternion()
  private readonly e = new THREE.Euler()
  private readonly s = new THREE.Vector3()
  private readonly p = new THREE.Vector3()
  static readonly LIFE = 0.9

  /** Dig Frenzy: the clods come out gold. */
  set gold(on: boolean) { this.mesh.material = on ? goldDirtMat : dirtMat }

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.03, 0), dirtMat, DirtSpray.CAP)
    this.mesh.count = 0
    this.mesh.frustumCulled = false
    this.mesh.castShadow = false
  }

  private rnd() {
    this.seed = (this.seed * 16807) % 2147483647
    return this.seed / 2147483647
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const i = this.next
    this.next = (this.next + 1) % DirtSpray.CAP
    this.px[i] = x; this.py[i] = y; this.pz[i] = z
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz
    this.age[i] = 0
    this.size[i] = 0.6 + this.rnd() * 0.9
  }

  /** Spray `count` (may be fractional, it carries over) chunks backwards along (bx, bz). */
  emit(count: number, x: number, y: number, z: number, bx: number, bz: number, k: number) {
    this.carry += count
    while (this.carry >= 1) {
      this.carry -= 1
      const side = (this.rnd() - 0.5) * 1.6
      const back = (0.6 + this.rnd() * 1.0) * k
      this.spawn(x, y, z, bx * back - bz * side, 1.4 + this.rnd() * 1.4, bz * back + bx * side)
    }
  }

  /** A ring of chunks all round (popping out, diving in). */
  burst(n: number, x: number, y: number, z: number) {
    for (let j = 0; j < n; j++) {
      const a = this.rnd() * Math.PI * 2, sp = 0.8 + this.rnd() * 1.4
      this.spawn(x, y, z, Math.sin(a) * sp, 1.8 + this.rnd() * 1.6, Math.cos(a) * sp)
    }
  }

  update(dt: number, hm: Heightmap) {
    let n = 0
    for (let i = 0; i < DirtSpray.CAP; i++) {
      if (this.age[i] >= DirtSpray.LIFE) continue
      this.age[i] += dt
      const g = sampleHeight(hm, this.px[i], this.pz[i])
      if (this.py[i] > g) {
        this.vy[i] -= 9.8 * dt
        this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt
      } else {
        this.py[i] = g // landed: lie there and sink away
      }
      const life = this.age[i] / DirtSpray.LIFE
      const sc = this.size[i] * (life < 0.7 ? 1 : 1 - (life - 0.7) / 0.3)
      this.e.set(this.age[i] * 9 + i, i, this.age[i] * 7)
      this.p.set(this.px[i], this.py[i], this.pz[i])
      this.mesh.setMatrixAt(n++, this.m.compose(this.p, this.q.setFromEuler(this.e), this.s.setScalar(Math.max(0.01, sc))))
    }
    this.mesh.count = n
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

/**
 * The treasure shelf next to the den: a little plank on two posts (above the
 * standing hay) with three spots, and whatever the deep dig has turned up sitting on it (an arrowhead,
 * a glass marble, a horseshoe). The empty spots have a small dirt mound.
 */
function buildShelf(hm: Heightmap) {
  const group = new THREE.Group()
  const x = DEN.x + 1.8, z = DEN.z - 0.6
  group.position.set(x, sampleHeight(hm, x, z), z)
  group.rotation.y = -0.4
  const wood = new THREE.MeshLambertMaterial({ color: '#8a5a36' })
  const plank = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.3), wood)
  plank.position.y = 0.95
  const post = new THREE.BoxGeometry(0.07, 0.95, 0.07)
  const p1 = new THREE.Mesh(post, wood), p2 = new THREE.Mesh(post, wood)
  p1.position.set(-0.5, 0.475, 0); p2.position.set(0.5, 0.475, 0)
  for (const m of [plank, p1, p2]) { m.castShadow = true; m.receiveShadow = true }
  group.add(plank, p1, p2)
  const items: Record<Treasure, THREE.Object3D> = {
    arrowhead: (() => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.18, 3), new THREE.MeshLambertMaterial({ color: '#9a8f86', flatShading: true }))
      m.scale.z = 0.35
      m.position.y = 0.09
      return m
    })(),
    marble: (() => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshStandardMaterial({ color: '#4f9fd9', roughness: 0.1, metalness: 0, transparent: true, opacity: 0.85 }))
      m.position.y = 0.06
      return m
    })(),
    horseshoe: (() => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 6, 14, Math.PI * 1.4), new THREE.MeshLambertMaterial({ color: '#8b4a2b' }))
      m.rotation.z = -Math.PI * 0.2
      m.position.y = 0.11
      return m
    })(),
  }
  const mound = new THREE.SphereGeometry(0.06, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2)
  const slots = TREASURES.map((t, i) => {
    const slot = new THREE.Group()
    slot.position.set(-0.36 + i * 0.36, 0.975, 0)
    slot.scale.setScalar(1.6)
    const empty = new THREE.Mesh(mound, dirtMat)
    empty.scale.y = 0.6
    slot.add(empty, items[t])
    group.add(slot)
    return { t, empty, item: items[t] }
  })
  let shown: readonly Treasure[] = []
  return {
    group,
    /** Swap the code treasures for the Blender ones (lying on the plank). */
    useModels(kit: THREE.Object3D) {
      const lay: Record<Treasure, (o: THREE.Object3D) => void> = {
        arrowhead: (o) => { o.rotation.set(-Math.PI / 2, 0, 0.5); o.position.y = 0.012 },
        marble: (o) => { o.position.y = 0.06 },
        horseshoe: (o) => { o.rotation.y = 0.6; o.position.y = 0.012 },
      }
      for (const s of slots) {
        const src = kit.getObjectByName(s.t)
        if (!src) continue
        const o = src.clone()
        o.position.set(0, 0, 0)
        lay[s.t](o)
        o.traverse((c) => { c.castShadow = true })
        s.item.parent?.remove(s.item)
        s.item = o
        s.empty.parent?.add(o)
      }
      this.show(shown)
    },
    show(found: readonly Treasure[]) {
      shown = found
      for (const s of slots) {
        const has = found.includes(s.t)
        s.item.visible = has
        s.empty.visible = !has
      }
    },
  }
}
