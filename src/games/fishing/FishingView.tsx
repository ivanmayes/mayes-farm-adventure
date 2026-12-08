/**
 * What fishing looks like: the plank dock on the house pond (walkable), the rod
 * rack and the mode sign, and while you fish the rod in your hand (bending with
 * the tension), the line, the red-and-white bobber, the "!" on a bite, the
 * hooked fish near the end and the catch held up. Reads fishing.ts each frame;
 * no React state changes in the frame loop.
 */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { DOCK, POND_SPOTS, addDockCollider, dockTop } from '../../world/fishingSpot'
import { getWater, pondAt } from '../../world/water'
import { newShadows, stepShadows, type Shadows } from './shadows'
import type { PondSpot } from '../../world/fishingSpot'
import { aimState } from '../aim'
import { playerRequests } from '../playerApi'
import { RELEASE_TIME, fishing, holdPoint, rodHeld, useFishingHud } from './fishing'
import { JUMP_TIME, LEAP_TIME, NIBBLE_TIME } from './session'
import { disposeFish, loadFishModels, makeFish } from './fishMesh'

loadFishModels()
import type { ModeId } from './species'

const darkWood = new THREE.MeshStandardMaterial({ color: '#5e4630', roughness: 0.95 })
const rodMat = new THREE.MeshStandardMaterial({ color: '#2f3b2a', roughness: 0.4 })
const reelMat = new THREE.MeshStandardMaterial({ color: '#c9c3b4', metalness: 0.6, roughness: 0.35 })
const MODE_COLOUR: Record<ModeId, string> = { helper: '#5bab5b', normal: '#e0b040', pro: '#c8402f' }

const ROD_LEN = 2.2
const SEGMENTS = 5

/**
 * The Blender gear (scripts/blender/props/gear.py): rod_seg_0..4 (each 0..ROD_LEN/5 along +z,
 * the grip and reel on the first), bobber, plank_0..2, beam, post, rack, sign + sign_board.
 */
const GEAR_URL = '/models/props/gear.glb'
useGLTF.preload(GEAR_URL)
const useGear = () => useGLTF(GEAR_URL).scene

/** A copy of one named piece of the gear, reset to the origin, casting shadows. */
function piece(gear: THREE.Object3D, name: string): THREE.Object3D {
  const src = gear.getObjectByName(name)
  if (!src) return new THREE.Group()
  const o = src.clone(true)
  o.position.set(0, 0, 0)
  o.rotation.set(0, 0, 0)
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = m.receiveShadow = true })
  return o
}

export function FishingView({ hm }: { hm: Heightmap }) {
  return (
    <>
      <Dock hm={hm} />
      {POND_SPOTS.map((spot) => <RackAndSign key={spot.pond} hm={hm} spot={spot} />)}
      <RodAndLine />
      <FishShadows />
    </>
  )
}

/** A fish silhouette, 1 m long, nose along +z, flat on the water (scaled per fish). */
const shadowGeo = (() => {
  const sh = new THREE.Shape()
  // Drawn with the nose at -y, so laying it flat puts the nose along +z.
  sh.moveTo(0, -0.5)
  sh.bezierCurveTo(0.16, -0.42, 0.16, 0.1, 0.04, 0.3)
  sh.lineTo(0.16, 0.5)
  sh.lineTo(-0.16, 0.5)
  sh.lineTo(-0.04, 0.3)
  sh.bezierCurveTo(-0.16, 0.1, -0.16, -0.42, 0, -0.5)
  const g = new THREE.ShapeGeometry(sh, 8)
  g.rotateX(-Math.PI / 2)
  return g
})()
const shadowMat = new THREE.MeshBasicMaterial({ color: '#0a100c', transparent: true, opacity: 0.62, depthWrite: false,
  // The pond surface writes depth with its own polygon offset; pull these further forward so it doesn't hide them.
  polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
})
const SHADOW_COUNT = 4

/** Dark shapes cruising in the pond you're fishing (or standing by with a rod), one swimming up to take the bobber. */
function FishShadows() {
  const group = useRef<THREE.Group>(null)
  // Drawn after the pond's see-through water, so they show under its surface.
  const meshes = useMemo(() => Array.from({ length: SHADOW_COUNT }, () => Object.assign(new THREE.Mesh(shadowGeo, shadowMat), { renderOrder: 5 })), [])
  const sim = useRef<{ id: string; sh: Shadows } | null>(null)
  useFrame(({ clock }, dt) => {
    const g = group.current
    if (!g) return
    const s = fishing.session
    const line = s.state === 'floating' || s.state === 'bite' || s.state === 'fight'
    let pond = line ? pondAt(s.bobber.x, s.bobber.z) : null
    if (!pond && rodHeld()) {
      const here = fishing.at
      pond = getWater().ponds.find((p) => Math.hypot(here.x - p.center[0], here.z - p.center[1]) < Math.max(p.radius[0], p.radius[1]) + 20) ?? null
    }
    g.visible = !!pond
    if (!pond) { sim.current = null; return }
    if (sim.current?.id !== pond.id) sim.current = { id: pond.id, sh: newShadows(pond, SHADOW_COUNT, Math.random) }
    const sh = sim.current.sh
    stepShadows(sh, Math.min(dt, 0.1), { bobber: line ? s.bobber : null, untilBite: s.untilBite, hooked: s.state === 'fight', rng: Math.random })
    const t = clock.elapsedTime
    sh.fish.forEach((f, i) => {
      const m = meshes[i]
      m.position.set(f.x, pond.level + 0.015, f.z)
      m.rotation.y = f.heading + Math.sin(t * (4 + f.speed * 6) + i) * 0.12
      m.scale.setScalar(0.7 + f.size * 1.4) // read from the bank, bigger than life
      m.visible = true
      if (s.state === 'fight' && i === Math.max(0, sh.taker)) {
        // On the line: thrashing at the end of it, until it's close enough to see (or jumping).
        const close = (s.fight?.distance ?? 0) < 4 || fishing.jump >= 0
        m.visible = !close
        f.x = s.bobber.x; f.z = s.bobber.z
        m.position.set(f.x, pond.level + 0.015, f.z)
        m.rotation.y = s.heading + Math.sin(t * 14) * 0.5
      }
    })
  })
  return (
    <group ref={group}>
      {meshes.map((m, i) => <primitive key={i} object={m} />)}
    </group>
  )
}

/** Planks on stringers and posts, plus the walkable collider. */
function Dock({ hm }: { hm: Heightmap }) {
  const gear = useGear()
  const { world, rapier } = useRapier()
  useEffect(() => {
    const c = addDockCollider(rapier, world, hm)
    return () => { if (world.getCollider(c.handle)) world.removeCollider(c, false) }
  }, [world, rapier, hm])
  const group = useMemo(() => {
    const g = new THREE.Group()
    const top = dockTop(hm)
    const len = DOCK.x1 - DOCK.x0
    const plankW = 0.28
    const n = Math.floor(len / (plankW + 0.03))
    for (let i = 0; i < n; i++) {
      // Planks: three weathered variants, a few millimetres of give in height and twist.
      const m = piece(gear, `plank_${(i * 7) % 3}`)
      m.position.set(DOCK.x0 + 0.15 + i * (plankW + 0.03), top - 0.004 * ((i * 5) % 3), DOCK.z)
      m.rotation.y = (((i * 13) % 5) - 2) * 0.004
      m.scale.set(1, 1, DOCK.width)
      g.add(m)
    }
    for (const side of [-1, 1]) {
      const beam = piece(gear, 'beam')
      beam.position.set((DOCK.x0 + DOCK.x1) / 2, top - DOCK.thickness - 0.07, DOCK.z + side * (DOCK.width / 2 - 0.15))
      beam.scale.set(len, 1, 1)
      g.add(beam)
      for (let x = DOCK.x0 + 1.5; x <= DOCK.x1 + 0.01; x += 2.5) {
        const ground = sampleHeight(hm, x, DOCK.z)
        const h = top - ground + 0.3
        const post = piece(gear, 'post')
        post.position.set(x, top - h + 0.05, DOCK.z + side * (DOCK.width / 2 - 0.1))
        post.scale.set(1, h, 1)
        g.add(post)
      }
    }
    return g
  }, [hm, gear])
  return <primitive object={group} />
}

function buildRod(gear?: THREE.Object3D): { root: THREE.Group; joints: THREE.Group[]; tip: THREE.Object3D } {
  const root = new THREE.Group()
  const joints: THREE.Group[] = []
  let parent: THREE.Object3D = root
  const seg = ROD_LEN / SEGMENTS
  if (gear?.getObjectByName('rod_seg_0')) {
    // The Blender rod: one section per joint, so it still bends with the line tension.
    for (let i = 0; i < SEGMENTS; i++) {
      const j = new THREE.Group()
      if (i > 0) j.position.z = seg
      j.add(piece(gear, `rod_seg_${i}`))
      parent.add(j)
      joints.push(j)
      parent = j
    }
    const tip = new THREE.Object3D()
    tip.position.z = seg
    parent.add(tip)
    return { root, joints, tip }
  }
  for (let i = 0; i < SEGMENTS; i++) {
    const j = new THREE.Group()
    if (i > 0) j.position.z = seg
    const r0 = 0.014 - i * 0.0024, r1 = 0.014 - (i + 1) * 0.0024
    const m = new THREE.Mesh(new THREE.CylinderGeometry(Math.max(0.003, r1), r0, seg, 6), i === 0 ? darkWood : rodMat)
    m.rotation.x = Math.PI / 2
    m.position.z = seg / 2
    m.castShadow = true
    j.add(m)
    parent.add(j)
    joints.push(j)
    parent = j
  }
  const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12), reelMat)
  reel.rotation.z = Math.PI / 2
  reel.position.set(0, -0.04, 0.12)
  root.add(reel)
  const tip = new THREE.Object3D()
  tip.position.z = seg
  parent.add(tip)
  return { root, joints, tip }
}

/** A rack with a rod on it (empty while you hold the rod you took from it) and the mode sign, coloured by mode. */
function RackAndSign({ hm, spot }: { hm: Heightmap; spot: PondSpot }) {
  const gear = useGear()
  const rackRod = useRef<THREE.Group>(null)
  // The rail runs along the bank; the sign's board faces the water.
  const yaw = spot.facing + Math.PI / 2
  const parts = useMemo(() => {
    const g = new THREE.Group()
    g.position.set(spot.rack.x, sampleHeight(hm, spot.rack.x, spot.rack.z), spot.rack.z)
    g.rotation.y = yaw
    g.add(piece(gear, 'rack'))
    // A tackle box and bait bucket just past the end of the rail.
    const tackle = piece(gear, 'tackle')
    tackle.position.set(-0.05, 0, 1.0)
    tackle.rotation.y = 0.3
    g.add(tackle)
    const s = new THREE.Group()
    s.position.set(spot.sign.x, sampleHeight(hm, spot.sign.x, spot.sign.z), spot.sign.z)
    s.rotation.y = yaw
    const sign = piece(gear, 'sign')
    s.add(sign)
    // The painted board gets its own material so each sign can show the mode colour.
    let board: THREE.MeshStandardMaterial | null = null
    sign.getObjectByName('sign_board')?.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      board = (m.material as THREE.MeshStandardMaterial).clone()
      m.material = board
    })
    return { g, s, board: board as THREE.MeshStandardMaterial | null }
  }, [hm, spot, yaw, gear])
  const rod = useMemo(() => buildRod(gear).root, [gear])
  const shownMode = useRef<ModeId | null>(null)
  useFrame(() => {
    if (rackRod.current) rackRod.current.visible = !(rodHeld() && fishing.rackFrom === spot.pond)
    const mode = useFishingHud.getState().mode
    if (parts.board && mode !== shownMode.current) {
      shownMode.current = mode
      parts.board.color.set(MODE_COLOUR[mode])
    }
  })
  return (
    <>
      <primitive object={parts.g}>
        <group ref={rackRod} position={[0.08, 0.05, -0.4]} rotation={[-1.25, 0, 0]}>
          <primitive object={rod} />
        </group>
      </primitive>
      <primitive object={parts.s} />
    </>
  )
}

const LINE_PTS = 16
const v = { a: new THREE.Vector3(), b: new THREE.Vector3(), d: new THREE.Vector3(), p: new THREE.Vector3() }

/** The rod in the hand, the line, the bobber, the bite marker and the fish. */
function RodAndLine() {
  const gear = useGear()
  const rod = useMemo(() => buildRod(gear), [gear])
  const line = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LINE_PTS * 3), 3))
    const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#f4f1e8', transparent: true, opacity: 0.85 }))
    l.frustumCulled = false
    return l
  }, [])
  const bobber = useMemo(() => {
    if (gear.getObjectByName('bobber')) {
      const g = new THREE.Group()
      g.add(piece(gear, 'bobber'))
      return g
    }
    const g = new THREE.Group()
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#e0342a', emissive: '#5a0d08', roughness: 0.4 }))
    const bot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f6f3ea', roughness: 0.4 }))
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), new THREE.MeshStandardMaterial({ color: '#d8322a' }))
    stem.position.y = 0.065
    g.add(top, bot, stem)
    // Bigger than a real one, so it reads from the bank 15 m away (the nibbles are the game).
    g.scale.setScalar(1.8)
    return g
  }, [gear])
  const marker = useMemo(() => {
    const m = new THREE.MeshBasicMaterial({ color: '#f0c86a', depthTest: false })
    const g = new THREE.Group()
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.08), m)
    bar.position.y = 0.25
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), m)
    g.add(bar, dot)
    g.renderOrder = 11
    return g
  }, [])
  const fishGroup = useRef<THREE.Group>(null)
  const shown = useRef<{ key: string; obj: THREE.Object3D | null }>({ key: '', obj: null })

  useFrame(({ clock }) => {
    const s = fishing.session
    const held = rodHeld()
    // Put down while you hold the fish up.
    rod.root.visible = held && !(fishing.held && s.state === 'landed' && s.t >= LEAP_TIME)
    const t = clock.elapsedTime
    const out = s.lineOut && s.state !== 'landed'
    // Where the rod points: at the bobber while the line is out, else where you look.
    const hand = playerRequests.hand
    const target = s.state === 'flying' && fishing.lure ? fishing.lure.pos : s.bobber
    if (out) v.d.set(target.x - hand.x, 0, target.z - hand.z)
    else v.d.set(aimState.dir.x, 0, aimState.dir.z)
    if (v.d.lengthSq() < 1e-6) v.d.set(0, 0, 1)
    v.d.normalize()
    const tension = s.state === 'fight' ? s.fight!.tension : s.state === 'bite' ? 0.4 : 0
    if (held) {
      rod.root.position.copy(hand)
      const pitch = out ? 0.6 - tension * 0.25 : 0.9
      rod.root.rotation.set(-pitch, Math.atan2(v.d.x, v.d.z), 0, 'YXZ')
      const shake = s.state === 'fight' && tension > 0.85 ? Math.sin(t * 60) * 0.02 : 0
      for (let i = 1; i < rod.joints.length; i++) rod.joints[i].rotation.x = tension * 0.09 * i + shake
    }

    bobber.visible = held && s.lineOut && s.state !== 'landed'
    marker.visible = false
    if (bobber.visible) {
      if (s.state === 'flying') bobber.position.copy(target as THREE.Vector3)
      else {
        let dip = Math.sin(t * 2.1) * 0.012
        if (s.state === 'floating' && s.sinceNibble < NIBBLE_TIME) dip -= Math.sin((s.sinceNibble / NIBBLE_TIME) * Math.PI) * 0.05
        if (s.state === 'bite') dip -= 0.1 + Math.sin(t * 25) * 0.02
        if (s.state === 'fight') dip -= 0.04 + tension * 0.05
        bobber.position.set(s.bobber.x, s.bobber.y + dip, s.bobber.z)
      }
      if (s.state === 'bite') {
        marker.visible = true
        marker.position.set(s.bobber.x, s.bobber.y + 0.5 + Math.sin(t * 10) * 0.04, s.bobber.z)
        marker.scale.setScalar(1 + Math.sin(t * 12) * 0.1)
      }
    }

    // Line: rod tip to bobber, sagging when slack.
    line.visible = bobber.visible
    if (line.visible) {
      rod.root.updateMatrixWorld(true)
      rod.tip.getWorldPosition(v.a)
      v.b.copy(bobber.position).setY(bobber.position.y + 0.16)
      const sag = s.state === 'flying' ? 0 : (1 - Math.min(1, tension)) * 0.06 * v.a.distanceTo(v.b)
      const pos = line.geometry.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < LINE_PTS; i++) {
        const k = i / (LINE_PTS - 1)
        v.p.lerpVectors(v.a, v.b, k)
        v.p.y -= sag * 4 * k * (1 - k)
        pos.setXYZ(i, v.p.x, v.p.y, v.p.z)
      }
      pos.needsUpdate = true
    }

    // The fish: under the bobber in the last 4 m of the fight, then held up after landing.
    const g = fishGroup.current
    if (!g) return
    const jumping = s.state === 'fight' && fishing.jump >= 0
    const fight = s.state === 'fight' && s.fight && (s.fight.distance < 4 || jumping)
    const landed = fishing.held
    const rel = !landed && !fight ? fishing.release : null
    const key = landed ? `held:${landed.species.id}:${landed.length}` : fight ? `fight:${s.species!.id}:${s.length}` : rel ? `rel:${rel.species.id}:${rel.length}` : ''
    if (key !== shown.current.key) {
      if (shown.current.obj) { g.remove(shown.current.obj); disposeFish(shown.current.obj) }
      const sp = landed?.species ?? (fight ? s.species : rel?.species)
      shown.current = { key, obj: key && sp ? makeFish(sp, landed?.length ?? (fight ? s.length : rel!.length)) : null }
      if (shown.current.obj) g.add(shown.current.obj)
    }
    const obj = shown.current.obj
    if (!obj) return
    if (landed) {
      const hold = holdPoint(v.p)
      const k = Math.min(1, s.t / LEAP_TIME)
      const across = s.heading + Math.PI / 2
      if (k < 1) {
        // The leap: out of the water in an arc, flipping, into your hands.
        const e = 1 - (1 - k) * (1 - k)
        obj.position.set(
          THREE.MathUtils.lerp(s.bobber.x, hold.x, e),
          THREE.MathUtils.lerp(s.bobber.y, hold.y, e) + Math.sin(Math.PI * k) * 1.6,
          THREE.MathUtils.lerp(s.bobber.z, hold.z, e),
        )
        obj.rotation.set(0, s.heading + Math.PI, Math.PI * 2 * k)
        obj.scale.setScalar(1)
      } else {
        // Held up across your chest, side on to the camera, flapping now and then.
        const flap = Math.max(0, Math.sin(t * 3)) * Math.sin(t * 22) * 0.25
        obj.position.copy(hold)
        obj.rotation.set(0, across + flap, Math.sin(t * 1.3) * 0.08)
        // Small fish are shown off a bit bigger, so you can see what you caught.
        obj.scale.setScalar(Math.min(2, Math.max(1, 0.32 / (landed.length * 0.0254))))
      }
    } else if (rel) {
      // Let go: it flips out of your hands in an arc and dives back in.
      const k = Math.min(1, rel.t / RELEASE_TIME)
      obj.position.lerpVectors(rel.from, rel.to, k).y += Math.sin(Math.PI * k) * 0.8
      obj.rotation.set(-0.9 + k * 1.8, s.heading, Math.PI * k)
      obj.scale.setScalar(1)
    } else if (jumping) {
      // A jump: straight up out of the water, shaking its head at the top, and back in.
      const k = Math.min(1, fishing.jump / JUMP_TIME)
      const up = Math.sin(Math.PI * k)
      obj.position.set(s.bobber.x, s.bobber.y + up * 1.6 - 0.1, s.bobber.z)
      obj.rotation.set(-1.2 + k * 2.4, Math.atan2(-v.d.x, -v.d.z) + Math.sin(t * 30) * 0.6 * up, Math.sin(t * 25) * 0.4 * up)
      // Shown big: it's 10 m out and this is the moment to see it.
      obj.scale.setScalar(1.6)
    } else {
      obj.position.set(s.bobber.x, s.bobber.y - 0.12, s.bobber.z)
      obj.rotation.set(0, Math.atan2(-v.d.x, -v.d.z) + Math.sin(t * 9) * 0.5, Math.sin(t * 7) * 0.3)
      obj.scale.setScalar(1)
    }
  })

  return (
    <>
      <primitive object={rod.root} />
      <primitive object={line} />
      <primitive object={bobber} />
      <primitive object={marker} />
      <group ref={fishGroup} />
    </>
  )
}
