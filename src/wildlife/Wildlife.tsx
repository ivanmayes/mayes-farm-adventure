import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { waterLevelAt } from '../world/water'
import { useTime } from '../world/time'
import { world } from '../world/store'
import { player } from '../player/motor'
import { garage } from '../vehicles/garage'
import { treeSpots } from '../scene/Trees'
import { registerGameState } from '../debug/testHooks'
import { bakeHabitat } from './habitat'
import { Population } from './spawner'
import { FLYOVER, TreeIndex, type Agent, type Threat, type Verb } from './brain'
import { collectThreats } from './threats'
import { wildlifeLive } from './live'
import { wildlifeTrees } from './trees'
import { PROCEDURAL_MODELS, type Species } from './species'
import { bakePose } from './pose'
import { playCalls } from './calls'
import { animalFx } from './effects'
import { useSpotted } from './spotted'
import { hud } from '../ui/hud/hudStore'
import { sfx } from '../audio/sfx'
import { fxCount } from '../games/fx'
import { mulberry32 } from '../world/geometry'

/**
 * Ozark wildlife on the farm (README.md, "Wildlife"):
 * deer, coyotes, foxes, birds and whatever else has a model, seeded by habitat.
 *
 * Drawing: up to SKINNED_CAP animated (skinned) animals, nearest first within
 * SKINNED_DIST; everyone else out to DRAW_DIST is a frozen pose in one
 * InstancedMesh per model. Birds and bats without a model are a small
 * procedural mesh whose wings flap in the vertex shader.
 *
 * #wildlife=elk (or bear, eagle; comma separated) puts a rare animal out today.
 */

const SKINNED_CAP = 24
const SKINNED_DIST = 75
const DRAW_DIST = 650
const SEED = 2026

interface ManifestModel {
  file: string
  clips: string[]
  verbs: Partial<Record<Verb, string>>
  length: number
}
interface Manifest {
  models: Record<string, ManifestModel>
}

const base = `${import.meta.env.BASE_URL}models/wildlife/`
const forcedFromHash = () => {
  const m = typeof location === 'undefined' ? null : location.hash.match(/wildlife=([a-z,]+)/)
  return m ? m[1].split(',') : []
}

export function Wildlife({ hm }: { hm: Heightmap }) {
  const [manifest, setManifest] = useState<Manifest | null>(null)
  useEffect(() => {
    let live = true
    fetch(`${base}manifest.json`)
      .then((r) => (r.ok ? r.json() : { models: {} }))
      .catch(() => ({ models: {} }))
      .then((m: Manifest) => live && setManifest(m))
    return () => { live = false }
  }, [])
  if (!manifest) return null
  // Own boundary: models loading late must not blank the rest of the world.
  return (
    <Suspense fallback={null}>
      <WildlifeScene hm={hm} manifest={manifest} />
    </Suspense>
  )
}

/** Verb -> clip, falling back to a near verb when the model lacks one. */
const FALLBACK: Record<Verb, Verb[]> = {
  idle: ['idle'], eat: ['eat', 'idle'], walk: ['walk', 'idle'], run: ['run', 'walk'],
  fly: ['fly', 'run', 'walk'], glide: ['glide', 'fly', 'idle'], dead: ['dead', 'idle'],
}

interface Source {
  scene: THREE.Object3D
  clips: THREE.AnimationClip[]
  verbs: Partial<Record<Verb, string>>
  /** Measured longest horizontal size and the height of its lowest point (model units). */
  length: number
  minY: number
  pose: THREE.BufferGeometry
  /** One material per texture group of `pose`. */
  materials: THREE.MeshStandardMaterial[]
}

interface Slot {
  model: string
  root: THREE.Group
  mixer: THREE.AnimationMixer
  actions: Map<string, THREE.AnimationAction>
  current: THREE.AnimationAction | null
  /** The head bone, its rest rotation, and how far (radians) it is turned to watch a threat. */
  head: THREE.Bone | null
  headRest: THREE.Quaternion
  look: number
  materials: THREE.MeshStandardMaterial[]
  baseColors: THREE.Color[]
  agent: Agent | null
}

function birdGeometry(bat: boolean) {
  // A small arrow body along +z and two wings; aWing = how far out along a wing (0 on the body).
  const body = bat
    ? [0, 0, 0.18, -0.05, 0, -0.1, 0.05, 0, -0.1, 0, 0.05, 0, 0, 0, 0.18, 0.05, 0, -0.1, 0, 0.05, 0, -0.05, 0, -0.1, 0, 0, 0.18]
    : [0, 0, 0.5, -0.07, 0, -0.1, 0.07, 0, -0.1, 0, 0.08, 0.05, -0.07, 0, -0.1, 0, 0, -0.5, 0, 0.08, 0.05, 0, 0, -0.5, 0.07, 0, -0.1]
  const wing = bat
    ? [0, 0, 0.12, -0.5, 0, 0.05, -0.05, 0, -0.12, 0, 0, 0.12, 0.05, 0, -0.12, 0.5, 0, 0.05]
    : [0, 0, 0.15, -0.8, 0, -0.05, -0.05, 0, -0.18, 0, 0, 0.15, 0.05, 0, -0.18, 0.8, 0, -0.05]
  const pos = [...body, ...wing]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  const w = new Float32Array(pos.length / 3)
  for (let i = body.length / 3; i < w.length; i++) w[i] = Math.abs(pos[i * 3])
  g.setAttribute('aWing', new THREE.BufferAttribute(w, 1))
  g.computeVertexNormals()
  return g
}

/** Wings beat in the vertex shader: aFlap per instance (1 flying, small perched or gliding). */
function flapMaterial(speed: number) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide })
  m.userData.uTime = { value: 0 }
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = m.userData.uTime
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWing;\nattribute float aFlap;\nattribute float aPhase;\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed.y += aWing * sin(uTime * ${speed.toFixed(1)} + aPhase * 6.2832) * 0.9 * aFlap;`)
  }
  return m
}

function WildlifeScene({ hm, manifest }: { hm: Heightmap; manifest: Manifest }) {
  const available = useMemo(() => new Set(Object.keys(manifest.models)), [manifest])
  const pop = useMemo(() => {
    const trees = new TreeIndex(wildlifeTrees(treeSpots(hm)))
    const wet = (x: number, z: number) => waterLevelAt(x, z) > sampleHeight(hm, x, z)
    return new Population(bakeHabitat(hm), { seed: SEED, available, trees, wet, forced: forcedFromHash() })
  }, [hm, available])

  useEffect(() => {
    wildlifeLive.agents = pop.agents
    return () => { wildlifeLive.agents = [] }
  }, [pop])

  // Only the models some species actually uses.
  const used = useMemo(() => {
    const ids = new Set<string>()
    for (const a of pop.agents) ids.add(a.model)
    for (const sp of pop.species) {
      ids.add(pop.models.get(sp)!)
      if (sp.leaderModel && available.has(sp.leaderModel)) ids.add(sp.leaderModel)
    }
    return [...ids].filter((m) => !PROCEDURAL_MODELS.has(m)).sort()
  }, [pop, available])
  const gltfs = useGLTF(used.map((id) => base + manifest.models[id].file))

  const sources = useMemo(() => {
    const out = new Map<string, Source>()
    used.forEach((id, k) => {
      const g = gltfs[k]
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        m.castShadow = true
        const mat = m.material as THREE.MeshStandardMaterial
        mat.roughness = 0.85
      })
      g.scene.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(g.scene, true)
      const size = box.getSize(new THREE.Vector3())
      const verbs = manifest.models[id].verbs
      const clip = g.animations.find((c) => c.name === (verbs.eat ?? verbs.idle))
      const { geometry: pose, maps } = bakePose(g.scene, clip)
      const materials = maps.map((map) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, map }))
      out.set(id, { scene: g.scene, clips: g.animations, verbs, length: Math.max(size.x, size.z), minY: box.min.y, pose, materials })
    })
    return out
  }, [used, gltfs, manifest])

  // ---- Far instanced meshes, one per model (procedural birds included) ----
  const instanced = useMemo(() => {
    const out = new Map<string, THREE.InstancedMesh>()
    const capacity = (id: string) => pop.residents.filter((a) => a.model === id).length + 40
    for (const [id, s] of sources) {
      const m = new THREE.InstancedMesh(s.pose, s.materials.length === 1 ? s.materials[0] : s.materials, capacity(id))
      // Far away only big animals' shadows show; small critters skip the shadow pass.
      m.castShadow = pop.species.some((sp) => sp.length >= 1 && (sp.models.includes(id) || sp.leaderModel === id))
      m.frustumCulled = false
      m.count = 0
      out.set(id, m)
    }
    for (const id of PROCEDURAL_MODELS) {
      const n = capacity(id)
      const g = birdGeometry(id === 'proc-bat')
      g.setAttribute('aFlap', new THREE.InstancedBufferAttribute(new Float32Array(n), 1))
      g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => (i * 0.618) % 1), 1))
      const m = new THREE.InstancedMesh(g, flapMaterial(id === 'proc-bat' ? 30 : 16), n)
      m.frustumCulled = false
      m.count = 0
      out.set(id, m)
    }
    for (const m of out.values()) m.setColorAt(0, new THREE.Color(1, 1, 1))
    return out
  }, [sources, pop])

  // ---- Skinned pool, grown on demand up to SKINNED_CAP ----
  const pool = useMemo(() => new SkinnedPool(sources), [sources])
  useEffect(() => () => pool.dispose(), [pool])

  const stats = useRef({ skinned: 0, instanced: 0, ready: false })
  const lastCounts = useRef(new Map<THREE.InstancedMesh, number>())
  useEffect(() => {
    return registerGameState('wildlife', () => {
      const p = player.motor?.pos
      const counts: Record<string, number> = {}
      for (const a of pop.agents) if (a.present && !a.hidden) counts[a.sp.id] = (counts[a.sp.id] ?? 0) + 1
      const near = p
        ? pop.agents
            .filter((a) => a.present && Math.hypot(a.x - p.x, a.z - p.z) < 150)
            .map((a) => ({ id: a.id, species: a.sp.id, model: a.model, state: a.state, verb: a.verb, x: Math.round(a.x), z: Math.round(a.z), lift: +a.lift.toFixed(1), meter: +a.meter.toFixed(2), hidden: a.hidden, dist: Math.round(Math.hypot(a.x - p.x, a.z - p.z)) }))
        : []
      return {
        ready: stats.current.ready,
        species: pop.species.map((s) => s.id),
        dayKey: pop.dayKey,
        rare: pop.rare,
        counts,
        residents: pop.residents.length,
        /** Where each present resident is (herds, coyotes, vultures, herons). */
        herds: pop.residents.filter((a) => a.present).map((a) => ({ id: a.id, species: a.sp.id, state: a.state, x: Math.round(a.x), z: Math.round(a.z) })),
        ambient: pop.ambientCount,
        skinned: stats.current.skinned,
        instanced: stats.current.instanced,
        /** Animals (ids) turning their heads to watch you. */
        watching: pool.watching(),
        /** Species spotted so far, and effects fired (all games share the counts). */
        spotted: useSpotted.getState().seen,
        fx: { ...fxCount },
        near,
      }
    })
  }, [pop, pool])

  const threats = useRef<Threat[]>([])
  const frustum = useMemo(() => new THREE.Frustum(), [])
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), e: new THREE.Euler(), c: new THREE.Color(), v: new THREE.Vector3() }), [])
  const tints = useMemo(() => new Map(pop.species.map((sp) => [sp, (sp.tints ?? []).map((t) => new THREE.Color(t))])), [pop])
  const nearList = useRef<{ a: Agent; d: number }[]>([])
  const callRand = useMemo(() => mulberry32(99), [])
  const updateTimer = useRef(1)
  const elapsed = useRef(0)

  // ---- Spotting: the first sight of each species pops a toast and joins the collection ----
  useEffect(() => useSpotted.getState().setAll(pop.species.map((sp) => ({ id: sp.id, name: sp.name }))), [pop])
  const tintOf = useMemo(() => (a: Agent) => a.sp.tints?.[a.tint] ?? '#8a7a66', [])
  /** One new species a call at most: in view, close enough to make out (big ones and flocks overhead farther). */
  function spotNew(cx: number, cz: number) {
    const { seen, spot } = useSpotted.getState()
    for (const a of pop.agents) {
      if (!a.present || a.hidden || seen.includes(a.sp.id)) continue
      const range = a.sp.length >= 1 || a.tile === FLYOVER ? 90 : 30
      if (Math.hypot(a.x - cx, a.z - cz) > range) continue
      if (!frustum.containsPoint(tmp.v.set(a.x, sampleHeight(hm, a.x, a.z) + a.lift + 0.4, a.z))) continue
      if (!spot(a.sp.id)) continue
      const { seen: now, all } = useSpotted.getState()
      hud().toast({ tone: 'spotted', title: `Spotted: ${a.sp.name}!`, detail: `${now.length} of ${all.length} animals spotted` })
      sfx.ding(0.5)
      return
    }
  }

  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    elapsed.current += dt
    const car = garage.driving
    const me = car ? car.pos : world().mode === 'walk' && player.motor ? player.motor.pos : camera.position
    const px = me.x, pz = me.z
    const { hour, season } = useTime.getState()

    // Who is out (a few times a second), then everyone thinks.
    updateTimer.current += dt
    if (updateTimer.current > 0.25) {
      updateTimer.current = 0
      tmp.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      frustum.setFromProjectionMatrix(tmp.m)
      pop.update(px, pz, hour, season, (x, z) => frustum.containsPoint(tmp.v.set(x, sampleHeight(hm, x, z) + 1, z)))
      spotNew(camera.position.x, camera.position.z)
      // Ready once the population has rolled the day and placed everyone, not merely mounted.
      stats.current.ready = true
    }
    pop.tick(dt, px, pz, collectThreats(hm, threats.current))
    camera.getWorldDirection(tmp.v)
    playCalls(pop.agents, px, pz, tmp.v.x, tmp.v.z, elapsed.current, dt, hour, season, callRand)
    animalFx(pop.agents, px, pz, elapsed.current, hm, tintOf)

    // ---- LOD: nearest SKINNED_CAP get a skeleton, the rest a frozen pose ----
    const cx = camera.position.x, cz = camera.position.z
    const near = nearList.current
    near.length = 0
    for (const m of instanced.values()) m.count = 0
    for (const a of pop.agents) {
      if (!a.present || a.hidden) continue
      const d = Math.hypot(a.x - cx, a.z - cz)
      if (d > DRAW_DIST) continue
      if (d < SKINNED_DIST && sources.has(a.model)) near.push({ a, d })
      else drawInstance(a)
    }
    near.sort((p, q) => p.d - q.d)
    const keep = new Set<Agent>()
    for (let i = 0; i < near.length; i++) {
      if (i < SKINNED_CAP) keep.add(near[i].a)
      else drawInstance(near[i].a)
    }
    const skinned = pool.assign(keep, tints, (a) => drawInstance(a))
    pool.update(dt, hm)
    stats.current.skinned = skinned
    let inst = 0
    for (const m of instanced.values()) {
      inst += m.count
      // An empty mesh that was already empty last frame has nothing new to upload.
      const wasEmpty = lastCounts.current.get(m) === 0
      lastCounts.current.set(m, m.count)
      // Empty meshes are hidden: no draw call, no shadow pass.
      m.visible = m.count > 0
      if (m.count === 0 && wasEmpty) continue
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
      const flap = m.geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute | undefined
      if (flap) {
        flap.needsUpdate = true
        ;(m.material as THREE.Material).userData.uTime.value = elapsed.current
      }
    }
    stats.current.instanced = inst

    function drawInstance(a: Agent) {
      const m = instanced.get(a.model)
      if (!m || m.count >= m.instanceMatrix.count) return
      const src = sources.get(a.model)
      const k = src ? (a.sp.length / src.length) * a.scale : a.sp.length * a.scale
      const lift = src ? -src.minY * k : 0.15
      tmp.p.set(a.x, sampleHeight(hm, a.x, a.z) + a.lift + lift, a.z)
      const bank = a.verb === 'glide' ? 0.35 : 0
      tmp.e.set(0, a.heading, a.verb === 'dead' && !src?.verbs.dead ? Math.PI / 2 : bank)
      tmp.q.setFromEuler(tmp.e)
      tmp.m.compose(tmp.p, tmp.q, tmp.s.setScalar(k))
      const i = m.count++
      m.setMatrixAt(i, tmp.m)
      const tint = tints.get(a.sp)![a.tint]
      m.setColorAt(i, tint ?? tmp.c.set(1, 1, 1))
      const flap = m.geometry.getAttribute('aFlap') as THREE.InstancedBufferAttribute | undefined
      if (flap) flap.setX(i, a.verb === 'fly' ? 1 : a.verb === 'glide' ? 0.08 : a.lift > 0.5 ? 0.04 : 0.15 * Math.max(0, Math.sin(elapsed.current * 0.7 + a.seed * 20)))
    }
  })

  return (
    <group>
      <primitive object={pool.group} />
      {[...instanced.entries()].map(([id, m]) => (
        <primitive key={id} object={m} />
      ))}
    </group>
  )
}

/** Animated (skinned) clones, handed to the nearest animals and reused as they come and go. */
class SkinnedPool {
  readonly group = new THREE.Group()
  private slots: Slot[] = []
  private readonly sources: Map<string, Source>
  constructor(sources: Map<string, Source>) {
    this.sources = sources
  }

  private makeSlot(model: string): Slot {
    const s = this.sources.get(model)!
    const obj = cloneSkinned(s.scene)
    const materials: THREE.MeshStandardMaterial[] = []
    const baseColors: THREE.Color[] = []
    obj.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.material = (m.material as THREE.MeshStandardMaterial).clone()
      materials.push(m.material as THREE.MeshStandardMaterial)
      baseColors.push((m.material as THREE.MeshStandardMaterial).color.clone())
      m.frustumCulled = false
    })
    let head: THREE.Bone | null = null
    obj.traverse((o) => { if (!head && (o as THREE.Bone).isBone && HEAD_BONE.test(o.name) && !NOT_HEAD.test(o.name)) head = o as THREE.Bone })
    const root = new THREE.Group()
    root.add(obj)
    const mixer = new THREE.AnimationMixer(obj)
    const actions = new Map(s.clips.map((c) => [c.name, mixer.clipAction(c)]))
    this.group.add(root)
    return { model, root, mixer, actions, current: null, materials, baseColors, agent: null, head, headRest: (head as THREE.Bone | null)?.quaternion.clone() ?? new THREE.Quaternion(), look: 0 }
  }

  /** Give the animals in `keep` a slot (reusing theirs); `overflow` draws any that get none. Returns how many hold one. */
  assign(keep: Set<Agent>, tints: Map<Species, THREE.Color[]>, overflow: (a: Agent) => void) {
    const slots = this.slots
    for (const s of slots) if (s.agent && !keep.has(s.agent)) { s.agent = null; s.root.visible = false }
    const held = new Set(slots.map((s) => s.agent))
    for (const a of keep) {
      if (held.has(a)) continue
      let s = slots.find((x) => !x.agent && x.model === a.model)
      if (!s) {
        // Grow, or rebuild a free slot of another model once the pool is full.
        if (slots.length >= SKINNED_CAP + 6) {
          const victim = slots.find((x) => !x.agent)
          if (!victim) { overflow(a); continue }
          disposeSlot(victim)
          slots.splice(slots.indexOf(victim), 1)
        }
        slots.push((s = this.makeSlot(a.model)))
      }
      s.agent = a
      s.look = 0
      s.current?.stop()
      s.current = null
      s.mixer.setTime(a.seed * 5)
      const tint = tints.get(a.sp)?.[a.tint]
      // Tint multiplies the model's own colours (frog, skunk and rat keep theirs in the material).
      s.materials.forEach((m, k) => { m.color.copy(s.baseColors[k]); if (tint) m.color.multiply(tint) })
    }
    return slots.filter((s) => s.agent).length
  }

  update(dt: number, hm: Heightmap) {
    for (const s of this.slots) {
      const a = s.agent
      if (!a) continue
      s.root.visible = true
      const src = this.sources.get(s.model)!
      const k = (a.sp.length / src.length) * a.scale
      s.root.position.set(a.x, sampleHeight(hm, a.x, a.z) + a.lift - src.minY * k, a.z)
      s.root.rotation.set(0, a.heading, a.verb === 'dead' && !src.verbs.dead ? Math.PI / 2 : 0)
      s.root.scale.setScalar(k)
      play(s, src, a.verb, a.speed, a.sp.walk, a.sp.run)
      // Heads the clip doesn't move would keep last frame's turn: start from rest.
      s.head?.quaternion.copy(s.headRest)
      s.mixer.update(dt)
      if (s.head) watch(s, s.head, a, dt)
    }
  }

  watching() {
    return this.slots.filter((s) => s.agent && Math.abs(s.look) > 0.2).map((s) => s.agent!.id)
  }

  dispose() {
    for (const s of this.slots) disposeSlot(s)
    this.slots = []
  }
}

const HEAD_BONE = /head/i
const NOT_HEAD = /tail|end|top/i
/** Calm-ish animals that have noticed you turn their head to keep you in view. */
const WATCHING = new Set(['alert', 'rest', 'forage', 'wander', 'hide'])
const MAX_LOOK = 1.1
const lookTmp = { q: new THREE.Quaternion(), p: new THREE.Quaternion(), pi: new THREE.Quaternion(), up: new THREE.Vector3(0, 1, 0) }

/** Turns the head (on top of the clip) towards the threat the animal has noticed, easing in and out. */
function watch(s: Slot, head: THREE.Bone, a: Agent, dt: number) {
  let want = 0
  if (a.meter > 0.3 && WATCHING.has(a.state)) {
    let d = Math.atan2(a.thx - a.x, a.thz - a.z) - a.heading
    d = Math.atan2(Math.sin(d), Math.cos(d))
    want = Math.max(-MAX_LOOK, Math.min(MAX_LOOK, d))
  }
  s.look += (want - s.look) * Math.min(1, dt * 5)
  if (Math.abs(s.look) < 0.01 || !head.parent) return
  // A yaw about world up, moved into the parent's space: head = parent⁻¹ · yaw · parent · head.
  head.parent.getWorldQuaternion(lookTmp.p)
  lookTmp.q.setFromAxisAngle(lookTmp.up, s.look)
  lookTmp.q.premultiply(lookTmp.pi.copy(lookTmp.p).invert()).multiply(lookTmp.p)
  head.quaternion.premultiply(lookTmp.q)
}

/** Frees what a slot owns; the geometry is shared with the source model. */
function disposeSlot(s: Slot) {
  s.mixer.stopAllAction()
  s.mixer.uncacheRoot(s.mixer.getRoot())
  s.root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton.dispose() })
  for (const m of s.materials) m.dispose()
  s.root.removeFromParent()
}

/** Cross-fade the slot to the clip for a verb; walking and running clips play at the animal's speed. */
function play(s: Slot, src: Source, verb: Verb, speed: number, walk: number, run: number) {
  let name: string | undefined
  for (const v of FALLBACK[verb]) if ((name = src.verbs[v])) break
  const next = name ? s.actions.get(name) : undefined
  if (next) {
    if (verb === 'walk') next.timeScale = Math.max(0.4, Math.min(2, speed / Math.max(0.3, walk)))
    else if (verb === 'run') next.timeScale = Math.max(0.6, Math.min(1.6, speed / Math.max(1, run)))
    else next.timeScale = 1
  }
  if (!next || next === s.current) return
  next.reset().play()
  if (s.current) s.current.crossFadeTo(next, 0.3, false)
  s.current = next
}
