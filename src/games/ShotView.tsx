/**
 * Draws every live projectile so you can follow it: a body you can see at range
 * (drawn bigger the further it is from the camera, never smaller than real),
 * foam darts as darts pointing where they fly, and a fading streak behind each
 * shot. Where a shot first lands it leaves a ring (fx.mark, drawn by <Effects/>).
 */
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { liveProjectiles, SHOT_COLOUR, type Projectile, type ProjectileKind } from './projectiles'
import { modelPart } from '../scene/modelPart'
import { useShootingModels } from './HeldTool'

const MAX_SHOTS = 64
/** Smallest drawn half-size, as a fraction of the distance to the camera (about 0.4 degrees, ~6 px at 720p). */
const MIN_ANGULAR = 0.007
/** Never draw a shot more than this many times its real size. */
const MAX_BOOST = 12
/** Seconds of flight a streak shows, and how long it lingers after the shot lands. */
const TRAIL_TIME = 0.5
const TRAIL_LINGER = 0.35
const TRAIL_POINTS = 32
/** Kinds drawn bright (unlit), so they stand out against woods and grass. */
const BRIGHT: Partial<Record<ProjectileKind, true>> = { pellet: true, bolt: true }
/** Kinds without a streak (the fishing line already shows where a lure is). */
const NO_TRAIL: Partial<Record<ProjectileKind, true>> = { lure: true }

interface Trail {
  kind: ProjectileKind
  /** x, y, z, time per point; `n` used, newest last. */
  pts: Float32Array
  n: number
  /** Clock time the shot stopped moving (landed, rested or vanished), or -1. */
  ended: number
  seen: number
}

/** How much to scale a shot so it is never smaller than MIN_ANGULAR on screen. */
export function shotBoost(radius: number, camDist: number) {
  return Math.min(MAX_BOOST, Math.max(1, (camDist * MIN_ANGULAR) / radius))
}

export function Shots() {
  const camera = useThree((s) => s.camera)
  const parts = useMemo(() => {
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.InstancedMesh(geo, mat, MAX_SHOTS)
      m.frustumCulled = false
      m.count = 0
      return m
    }
    const sphere = new THREE.SphereGeometry(1, 12, 9)
    // A foam dart along +Z: radius 1 body 3.4 long, a rounded tip in front.
    const body = new THREE.CylinderGeometry(1, 1, 3.4, 10).rotateX(Math.PI / 2).translate(0, 0, -0.4)
    const tip = new THREE.SphereGeometry(1.15, 10, 8).scale(1, 1, 0.8).translate(0, 0, 1.5)
    const throws = mk(sphere, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }))
    const bright = mk(sphere, new THREE.MeshBasicMaterial({ color: '#ffffff' }))
    const dartBody = mk(body, new THREE.MeshStandardMaterial({ color: SHOT_COLOUR.dart, roughness: 0.7, emissive: SHOT_COLOUR.dart, emissiveIntensity: 0.45 }))
    const dartTip = mk(tip, new THREE.MeshStandardMaterial({ color: '#2f6fd6', roughness: 0.6, emissive: '#2f6fd6', emissiveIntensity: 0.3 }))

    const MAXV = MAX_SHOTS * TRAIL_POINTS * 2
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXV * 3), 3).setUsage(THREE.DynamicDrawUsage))
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXV * 4), 4).setUsage(THREE.DynamicDrawUsage))
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(MAX_SHOTS * (TRAIL_POINTS - 1) * 6), 1).setUsage(THREE.DynamicDrawUsage))
    const streak = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
    streak.frustumCulled = false
    streak.renderOrder = 5

    const colour = {} as Record<ProjectileKind, THREE.Color>
    const streakColour = {} as Record<ProjectileKind, THREE.Color>
    for (const k of Object.keys(SHOT_COLOUR) as ProjectileKind[]) {
      colour[k] = new THREE.Color(SHOT_COLOUR[k])
      streakColour[k] = new THREE.Color(SHOT_COLOUR[k]).lerp(new THREE.Color('#ffffff'), 0.45)
    }
    return { throws, bright, dartBody, dartTip, streak, colour, streakColour }
  }, [])
  // The Blender dart (shooting.py: same units, finned body and a suction tip) once it loads.
  const shooting = useShootingModels()
  useEffect(() => {
    if (!shooting) return
    const body = modelPart(shooting, 'dart_body')
    const tip = modelPart(shooting, 'dart_tip')
    if (!body || !tip) return
    const old = [parts.dartBody.geometry, parts.dartTip.geometry]
    parts.dartBody.geometry = body.geometry
    parts.dartTip.geometry = tip.geometry
    return () => { parts.dartBody.geometry = old[0]; parts.dartTip.geometry = old[1] }
  }, [shooting, parts])

  const state = useMemo(() => ({
    trails: new Map<number, Trail>(),
    /** Last heading of each dart, so one lying on the ground keeps pointing the way it flew. */
    heads: new WeakMap<Projectile, THREE.Vector3>(),
    m4: new THREE.Matrix4(), q: new THREE.Quaternion(), s: new THREE.Vector3(),
    fwd: new THREE.Vector3(0, 0, 1), a: new THREE.Vector3(), b: new THREE.Vector3(), side: new THREE.Vector3(), view: new THREE.Vector3(),
    time: 0,
  }), [])

  useFrame((_, dt) => {
    const { throws, bright, dartBody, dartTip, colour } = parts
    const { m4, q, s, fwd } = state
    state.time += Math.min(dt, 0.1)
    const now = state.time
    const cam = camera.position
    throws.count = bright.count = dartBody.count = dartTip.count = 0

    for (const p of liveProjectiles()) {
      const boost = shotBoost(p.radius, p.pos.distanceTo(cam))
      const r = p.radius * boost
      if (p.kind === 'dart') {
        // Point along the flight; a resting dart keeps the last heading.
        let head = state.heads.get(p)
        if (!head) { head = p.vel.clone().normalize(); state.heads.set(p, head) }
        if (p.vel.lengthSq() > 0.25) head.copy(p.vel).normalize()
        q.setFromUnitVectors(fwd, head)
        m4.compose(p.pos, q, s.setScalar(r * 0.65))
        if (dartBody.count < MAX_SHOTS) { dartBody.setMatrixAt(dartBody.count++, m4); dartTip.setMatrixAt(dartTip.count++, m4) }
      } else {
        const flat = p.kind === 'stone'
        m4.makeScale(r * (flat ? 1.55 : 1), r * (flat ? 0.7 : 1), r * (flat ? 1.2 : 1)).setPosition(p.pos)
        const mesh = BRIGHT[p.kind] ? bright : throws
        if (mesh.count < MAX_SHOTS) { mesh.setMatrixAt(mesh.count, m4); mesh.setColorAt(mesh.count, colour[p.kind]); mesh.count++ }
      }
      record(p, now)
    }
    for (const m of [throws, bright, dartBody, dartTip]) {
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
    drawStreaks(now)
  })

  function record(p: Projectile, now: number) {
    if (NO_TRAIL[p.kind]) return
    let t = state.trails.get(p.id)
    if (!t) { t = { kind: p.kind, pts: new Float32Array(TRAIL_POINTS * 4), n: 0, ended: -1, seen: now }; state.trails.set(p.id, t) }
    t.seen = now
    const moving = !p.resting && !p.floating && p.vel.lengthSq() > 1
    if (!moving) { if (t.ended < 0) t.ended = now; return }
    t.ended = -1
    if (t.n === TRAIL_POINTS) { t.pts.copyWithin(0, 4); t.n-- }
    t.pts.set([p.pos.x, p.pos.y, p.pos.z, now], t.n * 4)
    t.n++
  }

  function drawStreaks(now: number) {
    const { streak, streakColour } = parts
    const geo = streak.geometry
    const pos = geo.attributes.position as THREE.BufferAttribute
    const col = geo.attributes.color as THREE.BufferAttribute
    const idx = geo.index!
    const { a, b, side, view } = state
    const cam = camera.position
    let v = 0, i = 0
    for (const [id, t] of state.trails) {
      // A shot that has gone from the list, or stopped, fades out and is dropped.
      const end = t.ended >= 0 ? t.ended : t.seen < now ? t.seen : -1
      if (end >= 0 && now - end > TRAIL_LINGER) { state.trails.delete(id); continue }
      if (v + t.n * 2 > MAX_SHOTS * TRAIL_POINTS * 2) break
      const fade = end >= 0 ? 1 - (now - end) / TRAIL_LINGER : 1
      const c = streakColour[t.kind]
      const first = v
      for (let k = 0; k < t.n; k++) {
        const o = k * 4
        a.set(t.pts[o], t.pts[o + 1], t.pts[o + 2])
        const age = now - t.pts[o + 3]
        // Direction along the streak at this point, to give the ribbon its sideways width.
        const j = k < t.n - 1 ? k + 1 : k - 1
        if (j < 0) continue
        b.set(t.pts[j * 4], t.pts[j * 4 + 1], t.pts[j * 4 + 2])
        if (j < k) side.subVectors(a, b); else side.subVectors(b, a)
        view.subVectors(cam, a)
        side.cross(view)
        const len = side.length()
        if (len < 1e-6) continue
        const w = Math.max(0.012, view.length() * MIN_ANGULAR * 0.75) * (0.35 + 0.65 * (k / Math.max(1, t.n - 1)))
        side.multiplyScalar(w / len)
        const alpha = Math.max(0, 1 - age / TRAIL_TIME) * 0.85 * fade
        pos.setXYZ(v, a.x + side.x, a.y + side.y, a.z + side.z)
        pos.setXYZ(v + 1, a.x - side.x, a.y - side.y, a.z - side.z)
        col.setXYZW(v, c.r, c.g, c.b, alpha)
        col.setXYZW(v + 1, c.r, c.g, c.b, alpha)
        if (v > first) {
          idx.setX(i++, v - 2); idx.setX(i++, v - 1); idx.setX(i++, v)
          idx.setX(i++, v - 1); idx.setX(i++, v + 1); idx.setX(i++, v)
        }
        v += 2
      }
    }
    geo.setDrawRange(0, i)
    pos.needsUpdate = col.needsUpdate = idx.needsUpdate = true
  }

  return (
    <group>
      <primitive object={parts.throws} />
      <primitive object={parts.bright} />
      <primitive object={parts.dartBody} />
      <primitive object={parts.dartTip} />
      <primitive object={parts.streak} />
    </group>
  )
}
