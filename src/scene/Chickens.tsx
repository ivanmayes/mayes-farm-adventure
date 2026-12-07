import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { flock, breedOf, type Chicken, type Threat } from '../world/chickens/flock'
import { useTime } from '../world/time'
import { player } from '../player/motor'
import { garage } from '../vehicles/garage'
import { useWorld } from '../world/store'
import { registerGameState } from '../debug/testHooks'
import { sfx } from '../audio/sfx'

/**
 * The farm's chickens (world/chickens/flock.ts), drawn as small low-poly birds: one instanced
 * mesh per body part, posed every frame from each bird's speed, peck and flap. Anything that
 * drives a bird (the flock sim or a mini game that claimed it) only writes the bird's fields.
 * Models are code-built for now; the Blender thread can swap the part geometries for a model.
 */

// Bird-local frame: x forward, y up, z to the bird's right. Hen sizes; the rooster is scaled up.
const ROOSTER_SCALE = 1.22

function ellipsoid(rx: number, ry: number, rz: number, w = 8, h = 6) {
  return new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz)
}

function partGeometries() {
  const body = ellipsoid(0.17, 0.13, 0.12).translate(0, 0.25, 0)
  // Breast fluff, lower front.
  const breast = ellipsoid(0.1, 0.1, 0.1, 7, 5).translate(0.08, 0.22, 0)
  const tail = new THREE.ConeGeometry(0.075, 0.2, 5).rotateZ(0.55).scale(1, 1, 0.55).translate(-0.17, 0.36, 0)
  const neck = ellipsoid(0.06, 0.09, 0.06, 6, 5)
  const head = ellipsoid(0.055, 0.055, 0.05, 7, 5).translate(0.02, 0.09, 0)
  const beak = new THREE.ConeGeometry(0.018, 0.05, 4).rotateZ(-Math.PI / 2).translate(0.09, 0.085, 0)
  const comb = mergeGeometries([
    new THREE.BoxGeometry(0.07, 0.035, 0.012).translate(0.025, 0.145, 0),
    new THREE.BoxGeometry(0.018, 0.035, 0.012).translate(0.06, 0.06, 0), // wattle
  ])!
  const eye = new THREE.SphereGeometry(0.011, 5, 4)
  const eyes = mergeGeometries([eye.clone().translate(0.05, 0.1, 0.038), eye.clone().translate(0.05, 0.1, -0.038)])!
  const wing = ellipsoid(0.12, 0.07, 0.025, 7, 5).translate(-0.05, -0.02, 0)
  const leg = mergeGeometries([
    new THREE.CylinderGeometry(0.009, 0.009, 0.14, 4).translate(0, -0.07, 0),
    // Toes.
    new THREE.BoxGeometry(0.06, 0.008, 0.01).translate(0.02, -0.14, 0),
    new THREE.BoxGeometry(0.05, 0.008, 0.01).rotateY(0.5).translate(0.015, -0.14, 0.01),
    new THREE.BoxGeometry(0.05, 0.008, 0.01).rotateY(-0.5).translate(0.015, -0.14, -0.01),
  ])!
  const feathers = mergeGeometries([body, breast])!
  return { feathers, tail, neck, head, beak, comb, eyes, wing, leg }
}

const flat = (color: string, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true })

const _m = new THREE.Matrix4()
const _b = new THREE.Matrix4()
const _h = new THREE.Matrix4()
const _t = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _v = new THREE.Vector3()
const _s = new THREE.Vector3()
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)

const local = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1) =>
  _t.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'XYZ')), _s.set(s, s, s))

export function Chickens({ hm }: { hm: Heightmap }) {
  const geo = useMemo(() => partGeometries(), [])
  const mats = useMemo(() => ({
    feathers: flat('#ffffff'),
    tail: flat('#ffffff'),
    neck: flat('#ffffff'),
    wing: flat('#ffffff'),
    red: flat('#c8231c', 0.7),
    yellow: flat('#e8a52a', 0.7),
    eye: new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.3 }),
  }), [])
  const n = flock.birds.length

  const meshes = useMemo(() => {
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, count = n, shadow = true) => {
      const im = new THREE.InstancedMesh(g, m, count)
      im.castShadow = shadow
      im.receiveShadow = true
      im.frustumCulled = false
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      return im
    }
    const out = {
      feathers: mk(geo.feathers, mats.feathers),
      tail: mk(geo.tail, mats.tail),
      neck: mk(geo.neck, mats.neck),
      head: mk(geo.head, mats.neck, n, false),
      beak: mk(geo.beak, mats.yellow, n, false),
      comb: mk(geo.comb, mats.red, n, false),
      eyes: mk(geo.eyes, mats.eye, n, false),
      wing: mk(geo.wing, mats.wing, n * 2),
      leg: mk(geo.leg, mats.yellow, n * 2, false),
    }
    const c = new THREE.Color()
    flock.birds.forEach((b, i) => {
      const br = breedOf(b)
      out.feathers.setColorAt(i, c.set(br.body))
      out.tail.setColorAt(i, c.set(br.tail))
      out.neck.setColorAt(i, c.set(br.neck))
      out.head.setColorAt(i, c.set(br.neck))
      out.wing.setColorAt(i * 2, c.set(br.wing))
      out.wing.setColorAt(i * 2 + 1, c.set(br.wing))
    })
    return out
  }, [geo, mats, n])
  useEffect(() => () => Object.values(meshes).forEach((m) => m.dispose()), [meshes])

  // Snapshot for tests and Claude: where the birds are and what they're doing.
  useEffect(() => registerGameState('chickens', () => ({
    out: flock.visible.length,
    roosting: flock.birds.length - flock.visible.length,
    claimed: flock.birds.filter((b) => b.claimedBy).length,
    birds: flock.birds.map((b) => ({ id: b.id, kind: b.kind, x: Math.round(b.x * 10) / 10, z: Math.round(b.z * 10) / 10, state: b.state, hidden: b.hidden })),
  })), [])

  const live = useRef({ phase: new Float32Array(n), next: 2, crowNext: 4, threats: [] as Threat[] })

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const sound = live.current, phase = sound.phase, threats = sound.threats
    const hour = useTime.getState().hour
    // What scares them: you on foot, and any vehicle that's moving.
    threats.length = 0
    const m = player.motor
    const walking = useWorld.getState().mode === 'walk' && !garage.driving
    if (m && walking) threats.push({ x: m.pos.x, z: m.pos.z, speed: Math.hypot(m.actualVel.x, m.actualVel.z) })
    for (const v of garage.sims) if (Math.abs(v.speed) > 0.5) threats.push({ x: v.pos.x, z: v.pos.z, speed: Math.abs(v.speed) })
    flock.update(dt, hour, threats)

    // Sounds, louder the closer you are.
    const me = m && walking ? m.pos : garage.driving?.pos
    if (me) {
      const near = (b: Chicken) => Math.max(0, 1 - Math.hypot(b.x - me.x, b.z - me.z) / 25)
      if (flock.scared.length) {
        const b = flock.scared[0]
        sfx.squawk(near(b), b.kind === 'rooster' ? 0.8 : 0.95 + (b.id % 4) * 0.05)
      }
      sound.next -= dt
      if (sound.next <= 0) {
        sound.next = 1.5 + Math.random() * 4
        const out = flock.visible
        if (out.length) {
          const b = out[Math.floor(Math.random() * out.length)]
          if (b.kind === 'hen') sfx.cluck(near(b) * 0.9, 0.9 + (b.id % 5) * 0.05)
        }
      }
      // The rooster crows now and then, more at sunrise.
      sound.crowNext -= dt
      if (sound.crowNext <= 0) {
        const dawn = hour > 5.5 && hour < 8.5
        sound.crowNext = dawn ? 20 + Math.random() * 25 : 70 + Math.random() * 80
        const r = flock.birds.find((b) => b.kind === 'rooster' && !b.hidden)
        if (r) sfx.crow(Math.max(0, 1 - Math.hypot(r.x - me.x, r.z - me.z) / 60))
      }
    }

    flock.birds.forEach((b, i) => {
      if (b.hidden) {
        for (const k of ['feathers', 'tail', 'neck', 'head', 'beak', 'comb', 'eyes'] as const) meshes[k].setMatrixAt(i, HIDDEN)
        for (const s of [0, 1]) { meshes.wing.setMatrixAt(i * 2 + s, HIDDEN); meshes.leg.setMatrixAt(i * 2 + s, HIDDEN) }
        return
      }
      phase[i] += dt * (1.5 + b.speed * 11)
      const ph = phase[i]
      const stride = Math.min(1, b.speed / 0.4)
      const bob = Math.abs(Math.sin(ph)) * 0.02 * stride
      const scale = b.kind === 'rooster' ? ROOSTER_SCALE : 1
      const y = sampleHeight(hm, b.x, b.z) + b.lift + bob
      // Bird frame: heading 0 = +x; three's rotation.y turns +x toward -z, so negate.
      // Body tips forward when pecking and when running.
      const pitch = -0.4 * b.peck - 0.15 * Math.min(1, b.speed / 3)
      _b.compose(_v.set(b.x, y, b.z), _q.setFromEuler(_e.set(0, -b.heading, 0)), _s.set(scale, scale, scale))
      _m.multiplyMatrices(_b, local(0, 0.16, 0, 0, 0, pitch)).multiply(local(0, -0.16, 0))
      const bodyM = _m.clone()
      meshes.feathers.setMatrixAt(i, bodyM)
      meshes.tail.setMatrixAt(i, _m.copy(bodyM).multiply(local(0, 0, 0, 0, 0, b.kind === 'rooster' ? 0.25 : 0, b.kind === 'rooster' ? 1.35 : 1)))
      // Neck from the front of the body; it bobs back and forth as she walks and swings down to peck.
      const nod = Math.sin(ph * 2) * 0.025 * stride
      _h.copy(bodyM).multiply(local(0.13 + nod, 0.33, 0, 0, 0, -1.25 * b.peck))
      meshes.neck.setMatrixAt(i, _h)
      const headM = _m.copy(_h).multiply(local(0.02, 0.05, 0, 0, 0, 0.9 * b.peck)).clone()
      meshes.head.setMatrixAt(i, headM)
      meshes.beak.setMatrixAt(i, headM)
      meshes.eyes.setMatrixAt(i, headM)
      meshes.comb.setMatrixAt(i, b.kind === 'rooster' ? _m.copy(headM).multiply(local(0, 0.02, 0, 0, 0, 0, 1.6)) : headM)
      // Wings: folded at the sides, out and beating when she runs.
      for (const s of [-1, 1]) {
        const beat = b.flap * (0.9 + 0.6 * Math.sin(ph * 6))
        meshes.wing.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), _m.copy(bodyM).multiply(local(0.02, 0.28, s * 0.115, -s * beat, 0, 0)))
        const swing = Math.sin(ph + (s > 0 ? Math.PI : 0)) * 0.55 * stride
        meshes.leg.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), _m.copy(_b).multiply(local(0, 0.15, s * 0.055, 0, 0, swing)))
      }
    })
    for (const im of Object.values(meshes)) im.instanceMatrix.needsUpdate = true
  })

  return (
    <group>
      {Object.entries(meshes).map(([k, m]) => <primitive key={k} object={m} />)}
    </group>
  )
}
