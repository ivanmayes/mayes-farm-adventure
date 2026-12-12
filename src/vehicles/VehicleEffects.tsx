import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { sky } from '../world/sky'
import { registerGameState } from '../debug/testHooks'
import { gameNow } from '../debug/clock'
import { garage } from './garage'
import { bursts } from './bursts'
import { surfaceAt, type Surface, type VehicleSim } from './sim'
import type { VehicleKind, VehicleSpec } from './specs'

/**
 * What vehicles leave behind: dust off dry dirt and gravel, mud flung off
 * spinning tyres, spray in water, exhaust puffs (black diesel smoke when the
 * tractor works hard), and tyre tracks pressed into the ground that fade
 * after a minute and a half. Cheap: one Points draw for every particle and one
 * mesh for every track.
 */

const MAX_PARTICLES = 1400
const MAX_SEGMENTS = 3600
const TRACK_LIFE = 90 // seconds
const TRACK_STEP = 0.45 // metres between track segments

type Kind = 'dust' | 'mud' | 'spray' | 'mist' | 'smoke' | 'clump'
interface Look { color: THREE.Color; size0: number; size1: number; life: number; alpha: number; gravity: number; drag: number; hard: number }
const LOOKS: Record<Kind, Look> = {
  dust: { color: new THREE.Color('#b59d7c'), size0: 0.6, size1: 3.2, life: 2.2, alpha: 0.5, gravity: -0.15, drag: 1.6, hard: 0 },
  mud: { color: new THREE.Color('#4a3524'), size0: 0.12, size1: 0.1, life: 1.3, alpha: 0.95, gravity: 1, drag: 0.3, hard: 1 },
  clump: { color: new THREE.Color('#71803c'), size0: 0.08, size1: 0.07, life: 1.0, alpha: 0.9, gravity: 1, drag: 0.4, hard: 1 },
  spray: { color: new THREE.Color('#eef5f6'), size0: 0.07, size1: 0.11, life: 0.9, alpha: 0.85, gravity: 1, drag: 0.5, hard: 0.85 },
  mist: { color: new THREE.Color('#dfe8ea'), size0: 0.5, size1: 1.7, life: 1.1, alpha: 0.28, gravity: 0.2, drag: 1.5, hard: 0 },
  smoke: { color: new THREE.Color('#77736d'), size0: 0.22, size1: 1.6, life: 2.2, alpha: 0.3, gravity: -0.12, drag: 1.2, hard: 0 },
}
const DUST_COLOR: Partial<Record<Surface, THREE.Color>> = {
  gravel: new THREE.Color('#bdb5a6'),
  dirt: new THREE.Color('#ad8e69'),
  grass: new THREE.Color('#9c8a68'),
}
const TRACK: Record<Surface, number> = { mud: 0.6, dirt: 0.38, grass: 0.22, gravel: 0.16, water: 0 }

/** Where the exhaust comes out, chassis frame (z forward). */
function exhaustPoint(kind: VehicleKind, spec: VehicleSpec): [number, number, number] {
  if (kind === 'tractor') return [0.55, 3.12, -0.05]
  if (kind === 'atv') return [0.22, 0.62, -0.95]
  if (kind === 'dirtbike') return [0.16, 0.95, -0.95]
  if (kind === 'skidsteer') return [0.35, 1.95, -0.85]
  const rear = Math.min(...spec.boxes.map((b) => b[2] - b[5]))
  const low = Math.min(...spec.boxes.map((b) => b[1] - b[4]))
  return [-0.55, low + 0.08, rear + 0.1]
}

const vert = /* glsl */ `
  attribute vec4 rgba;
  attribute vec2 sizeHard;
  uniform float scale;
  varying vec4 vColor;
  varying float vHard;
  void main() {
    vColor = rgba;
    // Fade out right in front of the lens, so nothing smears across the screen.
    vHard = sizeHard.y;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vColor.a *= smoothstep(1.2, 4.0, -mv.z);
    gl_PointSize = sizeHard.x * scale / max(0.5, -mv.z);
    gl_Position = projectionMatrix * mv;
  }`
const frag = /* glsl */ `
  uniform float light;
  varying vec4 vColor;
  varying float vHard;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = dot(p, p);
    if (r > 1.0) discard;
    float soft = mix(1.0 - r, 1.0 - smoothstep(0.7, 1.0, r), vHard);
    // Soft puffs thin out at the bottom, so the ground cutting through a sprite leaves no hard edge.
    soft *= mix(1.0 - smoothstep(-0.3, 0.95, p.y), 1.0, vHard);
    // A little shading so puffs read as round: lighter on top.
    float shade = mix(0.82, 1.08, 0.5 - p.y * 0.5);
    gl_FragColor = vec4(vColor.rgb * light * shade, vColor.a * soft);
  }`

const trackVert = /* glsl */ `
  attribute vec3 track; // along (m), across (-1..1), strength
  attribute float birth;
  uniform float now;
  varying vec3 vTrack;
  varying float vAge;
  #include <fog_pars_vertex>
  void main() {
    vTrack = track;
    vAge = (now - birth) / ${TRACK_LIFE.toFixed(1)};
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`
const trackFrag = /* glsl */ `
  uniform float light;
  varying vec3 vTrack;
  varying float vAge;
  #include <fog_pars_fragment>
  void main() {
    if (vAge > 1.0 || vAge < 0.0) discard;
    float edge = 1.0 - smoothstep(0.55, 1.0, abs(vTrack.y));
    float lug = 0.62 + 0.38 * step(0.45, fract(vTrack.x * 3.2 + abs(vTrack.y) * 0.6));
    float a = vTrack.z * edge * lug * (1.0 - vAge) * (1.0 - vAge * 0.4);
    gl_FragColor = vec4(vec3(0.16, 0.12, 0.08) * light, a);
    #include <fog_fragment>
  }`

interface WheelTrail { x: number; z: number; y: number; along: number; ok: boolean }

export function VehicleEffects({ hm }: { hm: Heightmap }) {
  const { size, camera } = useThree()

  const fx = useMemo(() => {
    // ---- Particles ----
    const pos = new Float32Array(MAX_PARTICLES * 3)
    const rgba = new Float32Array(MAX_PARTICLES * 4)
    const sizeHard = new Float32Array(MAX_PARTICLES * 2)
    const vel = new Float32Array(MAX_PARTICLES * 3)
    const age = new Float32Array(MAX_PARTICLES).fill(1e9)
    const kind: Kind[] = new Array(MAX_PARTICLES).fill('dust')
    const col = new Float32Array(MAX_PARTICLES * 3)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('rgba', new THREE.BufferAttribute(rgba, 4).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('sizeHard', new THREE.BufferAttribute(sizeHard, 2).setUsage(THREE.DynamicDrawUsage))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
      uniforms: { scale: { value: 500 }, light: { value: 1 } }, name: 'vehicle-fx-particles',
    })
    const points = new THREE.Points(g, mat)
    points.frustumCulled = false
    points.renderOrder = 3

    // ---- Tracks ----
    const tPos = new Float32Array(MAX_SEGMENTS * 4 * 3)
    const tInfo = new Float32Array(MAX_SEGMENTS * 4 * 3)
    const tBirth = new Float32Array(MAX_SEGMENTS * 4).fill(-1e6)
    const idx = new Uint32Array(MAX_SEGMENTS * 6)
    for (let i = 0; i < MAX_SEGMENTS; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6)
    const tg = new THREE.BufferGeometry()
    tg.setAttribute('position', new THREE.BufferAttribute(tPos, 3).setUsage(THREE.DynamicDrawUsage))
    tg.setAttribute('track', new THREE.BufferAttribute(tInfo, 3).setUsage(THREE.DynamicDrawUsage))
    tg.setAttribute('birth', new THREE.BufferAttribute(tBirth, 1).setUsage(THREE.DynamicDrawUsage))
    tg.setIndex(new THREE.BufferAttribute(idx, 1))
    tg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
    const tMat = new THREE.ShaderMaterial({
      vertexShader: trackVert, fragmentShader: trackFrag, transparent: true, depthWrite: false, fog: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, name: 'vehicle-fx-tracks',
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { now: { value: 0 }, light: { value: 1 } }]),
    })
    const tracks = new THREE.Mesh(tg, tMat)
    tracks.frustumCulled = false
    tracks.renderOrder = 1

    return {
      pos, rgba, sizeHard, vel, age, kind, col, g, mat, points,
      next: 0, alive: 0,
      tPos, tInfo, tBirth, tg, tMat, tracks, seg: 0, segs: 0, tDirty: false,
      trails: new Map<VehicleSim, WheelTrail[]>(),
      carry: new Map<string, number>(),
      lastLoad: new Map<VehicleSim, number>(),
    }
  }, [])

  useEffect(() => () => {
    fx.g.dispose(); fx.mat.dispose(); fx.tg.dispose(); fx.tMat.dispose()
  }, [fx])

  useEffect(() => registerGameState('vehicleFx', () => ({ particles: fx.alive, trackSegments: fx.segs })), [fx])

  const sizeMulArr = useMemo(() => new Float32Array(MAX_PARTICLES).fill(1), [])
  const tmp = useMemo(() => ({ v: new THREE.Vector3(), fwd: new THREE.Vector3(), right: new THREE.Vector3(), c: new THREE.Color() }), [])

  function spawn(k: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, color?: THREE.Color, sizeMul = 1) {
    const i = fx.next
    fx.next = (fx.next + 1) % MAX_PARTICLES
    fx.pos.set([x, y, z], i * 3)
    fx.vel.set([vx, vy, vz], i * 3)
    fx.age[i] = 0
    fx.kind[i] = k
    const c = color ?? LOOKS[k].color
    // Each puff a shade lighter or darker, so a cloud doesn't look like one blob.
    const j = 0.9 + Math.random() * 0.2
    fx.col.set([c.r * j, c.g * j, c.b * j], i * 3)
    fx.sizeHard[i * 2 + 1] = LOOKS[k].hard
    sizeMulArr[i] = sizeMul
  }

  /** Emit `rate` per second from a named source, carrying fractions between frames. */
  function emit(key: string, rate: number, dt: number, fn: () => void) {
    let n = (fx.carry.get(key) ?? 0) + rate * dt
    let guard = 0
    while (n >= 1 && guard++ < 30) { fn(); n -= 1 }
    fx.carry.set(key, Math.min(n, 1))
  }

  function addSegment(a: WheelTrail, b: { x: number; z: number; y: number }, halfW: number, strength: number, now: number) {
    const dx = b.x - a.x, dz = b.z - a.z
    const len = Math.hypot(dx, dz) || 1
    const rx = -dz / len * halfW, rz = dx / len * halfW
    const i = fx.seg
    fx.seg = (fx.seg + 1) % MAX_SEGMENTS
    fx.segs = Math.min(MAX_SEGMENTS, fx.segs + 1)
    const along0 = a.along, along1 = a.along + len
    fx.tPos.set([a.x - rx, a.y, a.z - rz, a.x + rx, a.y, a.z + rz, b.x - rx, b.y, b.z - rz, b.x + rx, b.y, b.z + rz], i * 12)
    fx.tInfo.set([along0, -1, strength, along0, 1, strength, along1, -1, strength, along1, 1, strength], i * 12)
    fx.tBirth.set([now, now, now, now], i * 4)
    fx.tDirty = true
  }

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 20)
    const now = gameNow() / 1000
    const persp = camera as THREE.PerspectiveCamera
    fx.mat.uniforms.scale.value = size.height / (2 * Math.tan(THREE.MathUtils.degToRad(persp.fov ?? 60) / 2))
    const L = sky()
    const light = THREE.MathUtils.clamp(0.22 + 0.8 * THREE.MathUtils.smoothstep(L.elevation, -8, 18), 0.2, 1)
    fx.mat.uniforms.light.value = light
    fx.tMat.uniforms.light.value = light
    fx.tMat.uniforms.now.value = now

    // ---- Emit from every vehicle that's moving ----
    for (const v of garage.sims) {
      const driven = garage.driving === v
      if (!driven && v.body.isSleeping()) { fx.trails.delete(v); continue }
      const s = v.spec
      const sp = Math.abs(v.speed)
      const fwd = tmp.fwd.copy(v.forward).setY(0).normalize()
      const right = tmp.right.set(-fwd.z, 0, fwd.x)
      const slip = Math.max(0, v.wheelSlip)
      const c = v.controller
      let trails = fx.trails.get(v)
      if (!trails) { trails = s.wheels.map(() => ({ x: 0, z: 0, y: 0, along: 0, ok: false })); fx.trails.set(v, trails) }
      for (let i = 0; i < s.wheels.length; i++) {
        const w = s.wheels[i]
        // The dirt bike's second ray of each pair: one wheel, one track.
        if (w.hidden) continue
        const tr = trails[i]
        const p = c.wheelIsInContact(i) ? c.wheelContactPoint(i) : null
        const gy = p ? sampleHeight(hm, p.x, p.z) : 0
        if (!p || p.y - gy > 0.3) { tr.ok = false; continue }
        const surf: Surface = v.waterDepth > 0.08 ? 'water' : surfaceAt(p.x, p.z, gy)
        const key = `${v.spec.kind}${i}`
        const back = Math.sign(v.speed || 1)
        // Dust: dry ground at speed, or wheels spinning on it.
        const dustCol = DUST_COLOR[surf]
        if (dustCol && (surf !== 'grass' || sp > 9)) {
          const rate = Math.max(0, sp - 2.5) * (surf === 'grass' ? 0.5 : 1.6) + slip * 3
          emit(key + 'd', Math.min(rate, 22), dt, () => {
            const r = 0.6 + Math.random() * 0.8
            spawn('dust', p.x + (Math.random() - 0.5) * w.width, gy + 0.35, p.z + (Math.random() - 0.5) * w.width,
              -fwd.x * sp * 0.2 * back + (Math.random() - 0.5) * 1.2, 0.5 + Math.random() * 0.9, -fwd.z * sp * 0.2 * back + (Math.random() - 0.5) * 1.2,
              dustCol, r * (0.8 + Math.min(1, sp / 15)))
          })
        }
        // Mud and grass clumps: flung up and back off a spinning tyre.
        if ((surf === 'mud' || surf === 'grass') && (slip > 1.2 || (surf === 'mud' && sp > 3))) {
          const rate = surf === 'mud' ? slip * 7 + sp * 1.2 : (slip - 1.2) * 4
          emit(key + 'm', Math.min(rate, 40), dt, () => {
            const fling = 1.5 + slip * 0.6 + sp * 0.25
            spawn(surf === 'mud' ? 'mud' : 'clump', p.x + right.x * (Math.random() - 0.5) * w.width, gy + w.radius * 0.6, p.z + right.z * (Math.random() - 0.5) * w.width,
              -fwd.x * fling * back + (Math.random() - 0.5) * 1.5, 1.8 + Math.random() * 2.5, -fwd.z * fling * back + (Math.random() - 0.5) * 1.5,
              undefined, 0.7 + Math.random() * 0.8)
          })
        }
        // Water: a bow wave thrown out to the sides.
        if (surf === 'water' && sp > 1) {
          const side = w.x >= 0 ? 1 : -1
          const wl = Math.max(gy, gy + v.waterDepth * 0.5) + 0.1
          emit(key + 'w', Math.min(sp * 12, 90), dt, () => {
            const out = (1 + sp * 0.35) * (0.6 + Math.random() * 0.8)
            spawn('spray', p.x, wl, p.z,
              right.x * side * out + fwd.x * sp * 0.3 + (Math.random() - 0.5), 1.5 + Math.random() * 2 + sp * 0.15, right.z * side * out + fwd.z * sp * 0.3 + (Math.random() - 0.5),
              undefined, 0.7 + Math.random() * 0.8)
          })
          emit(key + 'v', Math.min(sp * 1.5, 14), dt, () => {
            spawn('mist', p.x + right.x * side * 0.6, wl + 0.6, p.z + right.z * side * 0.5,
              right.x * side * 1.5 + fwd.x * sp * 0.2, 0.8 + Math.random(), right.z * side * 1.5 + fwd.z * sp * 0.2,
              undefined, 0.6 + Math.min(1, sp / 10))
          })
        }
        // Tracks: dented into soft ground, faint on gravel.
        const strength = Math.min(0.85, TRACK[surf] * (1 + Math.min(1, slip / 4)) * Math.min(1, s.mass / 1500 + 0.4))
        const y = gy + 0.05
        if (strength <= 0.02) { tr.ok = false; continue }
        if (!tr.ok) { Object.assign(tr, { x: p.x, z: p.z, y, along: 0, ok: true }); continue }
        const d = Math.hypot(p.x - tr.x, p.z - tr.z)
        if (d > 3) { Object.assign(tr, { x: p.x, z: p.z, y, along: 0, ok: true }); continue }
        if (d >= TRACK_STEP) {
          addSegment(tr, { x: p.x, z: p.z, y }, w.width * 0.5, strength, now)
          tr.along += d; tr.x = p.x; tr.z = p.z; tr.y = y
        }
      }
      // Exhaust from the vehicle you're in: a steady wisp, a puff when you floor it.
      const dtn = driven ? garage.drivetrain : null
      // (The golf cart is electric: no exhaust.)
      if (dtn && dtn.rpm > 100 && !v.flooded && s.kind !== 'golfcart') {
        const ex = v.toWorld(exhaustPoint(s.kind, s), tmp.v)
        const last = fx.lastLoad.get(v) ?? 0
        const kick = Math.max(0, dtn.load - last) / Math.max(dt, 1e-3)
        fx.lastLoad.set(v, dtn.load)
        const diesel = dtn.voice.diesel
        const rate = 2.5 + dtn.load * 7 + Math.min(40, kick * 6) * diesel
        const dark = diesel * Math.min(1, dtn.load * 0.6 + kick * 0.15)
        const col = tmp.c.set('#8a8780').lerp(new THREE.Color('#2a2826'), dark)
        const up = s.kind === 'tractor' || s.kind === 'skidsteer'
        emit(s.kind + 'x', rate, dt, () => {
          spawn('smoke', ex.x, ex.y, ex.z,
            (up ? 0 : -fwd.x * 1.2) + (Math.random() - 0.5) * 0.4, (up ? 2.2 : 0.4) + Math.random() * 0.5, (up ? 0 : -fwd.z * 1.2) + (Math.random() - 0.5) * 0.4,
            col, 0.7 + dark * 0.8)
        })
      }
    }

    // ---- One-off bursts ----
    for (const b of bursts) {
      const size = b.size ?? 1
      const dust = DUST_COLOR[b.surface] ?? (b.surface === 'mud' ? LOOKS.mud.color : DUST_COLOR.dirt!)
      for (let i = 0; i < b.n; i++) {
        if (b.kind === 'ring') {
          const a = (i / b.n) * Math.PI * 2 + Math.random() * 0.3
          const sp = 3 + Math.random() * 2.5
          spawn(b.surface === 'water' ? 'mist' : 'dust', b.x + Math.cos(a) * 0.8, b.y + 0.2, b.z + Math.sin(a) * 0.8,
            Math.cos(a) * sp * size, 0.4 + Math.random() * 0.6, Math.sin(a) * sp * size, b.surface === 'water' ? undefined : dust, (0.9 + Math.random() * 0.5) * size)
        } else if (b.kind === 'arc') {
          const j = 0.7 + Math.random() * 0.6
          const heavy = b.surface === 'mud' || Math.random() < 0.35
          spawn(heavy ? (b.surface === 'grass' ? 'clump' : 'mud') : 'dust', b.x, b.y + 0.2, b.z,
            b.vx * j + (Math.random() - 0.5), 1.5 + Math.random() * 2.5, b.vz * j + (Math.random() - 0.5),
            heavy ? undefined : dust, heavy ? 0.8 + Math.random() * 0.8 : 0.8 + Math.random() * 0.6)
        } else {
          // Column: most drops go up, fanned out a little; a few mist puffs on top.
          const a = Math.random() * Math.PI * 2, r = Math.random() * 2.2
          spawn(i % 6 === 0 ? 'mist' : 'spray', b.x + Math.cos(a) * r * 0.6, b.y + 0.2, b.z + Math.sin(a) * r * 0.6,
            b.vx + Math.cos(a) * r, (4 + Math.random() * 5) * Math.sqrt(size), b.vz + Math.sin(a) * r, undefined, i % 6 === 0 ? 1.4 * size : 1 + Math.random())
        }
      }
    }
    bursts.length = 0

    // ---- Move and fade particles ----
    let alive = 0
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const L2 = LOOKS[fx.kind[i]]
      if (fx.age[i] >= L2.life) {
        if (fx.rgba[i * 4 + 3] !== 0) { fx.rgba[i * 4 + 3] = 0; fx.sizeHard[i * 2] = 0 }
        continue
      }
      alive++
      fx.age[i] += dt
      const t = fx.age[i] / L2.life
      const o = i * 3
      const drag = Math.exp(-L2.drag * dt)
      fx.vel[o] *= drag; fx.vel[o + 2] *= drag
      fx.vel[o + 1] = fx.vel[o + 1] * (L2.gravity < 0 ? drag : 1) - 9.81 * L2.gravity * dt
      fx.pos[o] += fx.vel[o] * dt
      fx.pos[o + 1] += fx.vel[o + 1] * dt
      fx.pos[o + 2] += fx.vel[o + 2] * dt
      // Heavy bits stop on the ground.
      if (L2.gravity > 0.5) {
        const gy = sampleHeight(hm, fx.pos[o], fx.pos[o + 2]) + 0.04
        if (fx.pos[o + 1] < gy) { fx.pos[o + 1] = gy; fx.vel[o] = fx.vel[o + 1] = fx.vel[o + 2] = 0 }
      }
      const fadeIn = Math.min(1, t * 8)
      fx.rgba.set([fx.col[o], fx.col[o + 1], fx.col[o + 2], L2.alpha * fadeIn * (1 - t) * (L2.hard ? 1 - t * t : 1)], i * 4)
      fx.sizeHard[i * 2] = (L2.size0 + (L2.size1 - L2.size0) * Math.sqrt(t)) * sizeMulArr[i]
    }
    fx.alive = alive
    const ga = fx.g.attributes
    ga.position.needsUpdate = ga.rgba.needsUpdate = ga.sizeHard.needsUpdate = true
    if (fx.tDirty) {
      const ta = fx.tg.attributes
      ta.position.needsUpdate = ta.track.needsUpdate = ta.birth.needsUpdate = true
      fx.tDirty = false
    }
  })

  return (
    <>
      <primitive object={fx.tracks} />
      <primitive object={fx.points} />
    </>
  )
}
