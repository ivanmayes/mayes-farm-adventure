/**
 * Low-poly vehicle models built from primitives, in the same flat-shaded style
 * as the Quaternius kits. Chassis frame: x right, y up, z forward; the origin is
 * the physics body's origin. Each wheel is its own group (index order = spec
 * wheel order) so the vehicle view can steer, spin and bounce it.
 */
import * as THREE from 'three'
import { useEffect, useState } from 'react'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { VehicleKind, VehicleSpec, WheelSpec } from './specs'

/** The rides modelled in Blender (scripts/blender/props/vehicles.py). */
export const VEHICLES_URL = '/models/props/vehicles.glb'
let model: THREE.Object3D | null = null
let loading: Promise<THREE.Object3D | null> | null = null

/** Starts loading the Blender vehicles (once). */
export function loadVehicleModels(): Promise<THREE.Object3D | null> {
  if (!loading) {
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    loading = loader.loadAsync(VEHICLES_URL)
      .then((gltf) => (model = gltf.scene))
      .catch((e) => { console.warn('vehicle models not loaded, using the code vehicles', e); return null })
  }
  return loading
}

/** The Blender vehicles once loaded (null before): rebuild with buildVehicleModel(kind, spec, models). */
export function useVehicleModels(): THREE.Object3D | null {
  const [m, setM] = useState(model)
  useEffect(() => { if (!m) loadVehicleModels().then(setM) }, [m])
  return m
}

export interface VehicleModel {
  root: THREE.Group
  /** Outer group: suspension travel + steering. Inner (child 0): spin. */
  wheels: THREE.Group[]
  /** Headlight anchor (forward-facing), for the night lights. */
  lights: THREE.Object3D
  /** Glowing parts that turn on with the lights. */
  lamps: THREE.MeshStandardMaterial
  brakeLamps: THREE.MeshStandardMaterial
  /** The dirt bike: everything drawn sits in here, rolled by VehicleSim.lean about the ground line. */
  lean?: THREE.Group
  /** The dirt bike's fork (steers about its own y; the front wheel rides in it) and its rest turn. */
  fork?: { obj: THREE.Object3D; base: THREE.Quaternion; pos: THREE.Vector3 }
  /** spec.tool's moving part (the mower's deck, the skid steer's arms) and its rest pose. */
  tool?: { obj: THREE.Object3D; base: THREE.Vector3; baseQ: THREE.Quaternion }
}

const mats = new Map<string, THREE.MeshStandardMaterial>()
function mat(color: string, rough = 0.75, metal = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  const key = `${color}/${rough}/${metal}/${JSON.stringify(extra)}`
  let m = mats.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true, ...extra })
    mats.set(key, m)
  }
  return m
}

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, m)
  o.position.set(x, y, z)
  o.rotation.set(rx, ry, rz)
  o.castShadow = true
  o.receiveShadow = true
  return o
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
const cyl = (rt: number, rb: number, h: number, seg = 14) => new THREE.CylinderGeometry(rt, rb, h, seg)

const TYRE = mat('#262626', 0.95)
const DARK = mat('#333333', 0.8)
const STEEL = mat('#8a8f94', 0.45, 0.6)
const GLASS = mat('#2d3c48', 0.15, 0.3, { transparent: true, opacity: 0.55 })

/** A tyre on a rim, axis along x. `lugs` adds the chevron tread of tractor tyres. */
function wheel(w: WheelSpec, rimColor: string, lugs = 0): THREE.Group {
  const outer = new THREE.Group()
  const spin = new THREE.Group()
  outer.add(spin)
  spin.add(mesh(cyl(w.radius, w.radius, w.width, 18), TYRE, 0, 0, 0, 0, 0, Math.PI / 2))
  const side = Math.sign(w.x) || 1
  spin.add(mesh(cyl(w.radius * 0.58, w.radius * 0.58, w.width * 1.04, 10), mat(rimColor, 0.55, 0.2), 0, 0, 0, 0, 0, Math.PI / 2))
  spin.add(mesh(cyl(w.radius * 0.18, w.radius * 0.18, w.width * 1.12, 8), DARK, side * 0.01, 0, 0, 0, 0, Math.PI / 2))
  if (lugs) {
    const lug = box(w.width * 0.42, w.radius * 0.12, w.radius * 0.16)
    for (let i = 0; i < lugs; i++) {
      const a = (i / lugs) * Math.PI * 2
      for (const s of [-1, 1]) {
        const l = mesh(lug, TYRE, s * w.width * 0.24, Math.cos(a) * w.radius, Math.sin(a) * w.radius, a + s * 0.5, 0, 0)
        l.castShadow = false
        spin.add(l)
      }
    }
  }
  return outer
}

function wheels(spec: VehicleSpec, rim: string, lugs = (_w: WheelSpec) => 0) {
  return spec.wheels.map((w) => {
    const g = w.hidden ? emptyWheel() : wheel(w, rim, lugs(w))
    g.position.set(w.drawX ?? w.x, w.y - spec.suspension.rest, w.z)
    return g
  })
}

/** A wheel group with nothing in it (the dirt bike's second ray of a pair). */
function emptyWheel() {
  const outer = new THREE.Group()
  outer.add(new THREE.Group())
  return outer
}

/** Code stand-in for the newer rides until their Blender models load: the collision boxes, painted. */
function blocky(spec: VehicleSpec, paint: string, lightAt: [number, number, number]): VehicleModel {
  const root = new THREE.Group()
  const { lamps, brakeLamps } = lampMats()
  const body = mat(paint, 0.6, 0.1)
  for (const [cx, cy, cz, hx, hy, hz] of spec.boxes) root.add(mesh(box(hx * 2, hy * 2, hz * 2), body, cx, cy, cz))
  root.add(mesh(box(0.2, 0.08, 0.04), lamps, lightAt[0], lightAt[1], lightAt[2]))
  const back = Math.min(...spec.boxes.map(([, , cz, , , hz]) => cz - hz))
  root.add(mesh(box(0.2, 0.06, 0.04), brakeLamps, 0, lightAt[1], back - 0.01))
  const ws = wheels(spec, '#9a9a9a')
  ws.forEach((w) => root.add(w))
  const lights = new THREE.Object3D()
  lights.position.set(...lightAt)
  root.add(lights)
  return { root, wheels: ws, lights, lamps, brakeLamps }
}

/** Headlights, chassis frame. */
const LIGHT_AT: Partial<Record<VehicleKind, [number, number, number]>> = {
  atv: [0, 0.8, 0.9], tractor: [0, 1.7, 2.1], utv: [0, 0.95, 1.5],
  dirtbike: [0, 1.05, 0.75], golfcart: [0, 0.7, 1.3], mower: [0, 0.62, 0.97], skidsteer: [0, 1.78, 0.6],
}
const PAINT: Partial<Record<VehicleKind, string>> = { dirtbike: '#d8661e', golfcart: '#e9e4d6', mower: '#2f7a32', skidsteer: '#e0a019' }

function lampMats() {
  return {
    lamps: new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#fff1c4', emissiveIntensity: 0.15, roughness: 0.3 }),
    brakeLamps: new THREE.MeshStandardMaterial({ color: '#7a1010', emissive: '#ff2020', emissiveIntensity: 0.1, roughness: 0.4 }),
  }
}

function atv(spec: VehicleSpec): VehicleModel {
  const root = new THREE.Group()
  // Camo plastics like the farm's four-wheeler (Ivan's photos, farm-refs/atv).
  const red = mat('#5b5a44', 0.8, 0.05)
  const tan = mat('#8a7d5a', 0.85)
  const { lamps, brakeLamps } = lampMats()
  // Frame and engine.
  root.add(mesh(box(0.7, 0.3, 1.3), DARK, 0, 0.55, 0))
  // Front and rear plastics (fenders).
  root.add(mesh(box(1.18, 0.12, 0.62), red, 0, 0.86, 0.62, -0.08))
  root.add(mesh(box(1.18, 0.12, 0.62), red, 0, 0.86, -0.62, 0.08))
  root.add(mesh(box(0.66, 0.34, 0.5), red, 0, 0.72, 0.58))
  // Tank and seat.
  root.add(mesh(box(0.42, 0.22, 0.42), red, 0, 0.9, 0.2))
  // Camo blotches on the fenders.
  for (const [x, z] of [[-0.35, 0.7], [0.3, 0.5], [-0.25, -0.75], [0.38, -0.5]]) root.add(mesh(box(0.28, 0.02, 0.2), tan, x, 0.93, z, 0, x * z))
  root.add(mesh(box(0.36, 0.14, 0.72), mat('#1d1d1d', 0.9), 0, 0.95, -0.25))
  // Handlebars.
  root.add(mesh(cyl(0.03, 0.03, 0.3, 6), DARK, 0, 1.05, 0.38, -0.4))
  root.add(mesh(cyl(0.022, 0.022, 0.78, 6), STEEL, 0, 1.18, 0.33, 0, 0, Math.PI / 2))
  // Racks.
  for (const z of [0.68, -0.72]) {
    root.add(mesh(box(0.95, 0.03, 0.4), STEEL, 0, 0.96, z))
  }
  // Lights.
  for (const x of [-0.16, 0.16]) root.add(mesh(box(0.13, 0.08, 0.04), lamps, x, 0.78, 0.84))
  root.add(mesh(box(0.2, 0.06, 0.04), brakeLamps, 0, 0.82, -0.95))
  const lights = new THREE.Object3D()
  lights.position.set(0, 0.8, 0.9)
  root.add(lights)
  const ws = wheels(spec, '#c8c2b4')
  for (const w of ws) root.add(w)
  return { root, wheels: ws, lights, lamps, brakeLamps }
}

interface TruckStyle {
  paint: string
  roof: string
  rough: number
  rust: boolean
  bed: 'pickup' | 'flatbed'
  rims: string
  load: 'posts' | 'toolbox' | 'bale'
}

const TRUCK_STYLES: Record<'truck' | 'pickup' | 'flatbed', TruckStyle> = {
  // An old farm truck: sun-faded green paint, white roof, rust coming through.
  truck: { paint: '#6f8a6e', roof: '#ddd6c4', rough: 0.8, rust: true, bed: 'pickup', rims: '#d9d6cf', load: 'posts' },
  // A newer red pickup, shiny, with a toolbox across the bed.
  pickup: { paint: '#a3271f', roof: '#a3271f', rough: 0.35, rust: false, bed: 'pickup', rims: '#bfc3c7', load: 'toolbox' },
  // A flatbed farm truck with stake posts, hauling a round bale.
  flatbed: { paint: '#e3ddcf', roof: '#e3ddcf', rough: 0.7, rust: true, bed: 'flatbed', rims: '#8f2a1f', load: 'bale' },
}

function truck(spec: VehicleSpec, style: TruckStyle): VehicleModel {
  const root = new THREE.Group()
  const paint = mat(style.paint, style.rough, 0.05)
  const white = mat(style.roof, style.rough, 0.05)
  const rust = mat('#7a4a2a', 0.95)
  const { lamps, brakeLamps } = lampMats()
  // Frame.
  root.add(mesh(box(1.2, 0.2, 5.0), DARK, 0, 0.72, 0.1))
  // Hood + fenders.
  root.add(mesh(box(1.86, 0.55, 1.75), paint, 0, 1.18, 1.85))
  root.add(mesh(box(1.7, 0.12, 1.6), paint, 0, 1.5, 1.85, 0.05))
  // Grille and bumpers.
  root.add(mesh(box(1.4, 0.42, 0.06), mat('#c9c9c4', 0.35, 0.7), 0, 1.16, 2.74))
  root.add(mesh(box(1.96, 0.18, 0.18), STEEL, 0, 0.84, 2.82))
  root.add(mesh(box(1.96, 0.16, 0.16), STEEL, 0, 0.84, -2.68))
  for (const x of [-0.7, 0.7]) root.add(mesh(box(0.28, 0.2, 0.05), lamps, x, 1.2, 2.76))
  for (const x of [-0.88, 0.88]) root.add(mesh(box(0.1, 0.3, 0.05), brakeLamps, x, 1.4, -2.66))
  // Cab: lower in paint, roof white, glass all round.
  root.add(mesh(box(1.86, 0.62, 1.55), paint, 0, 1.25, 0.32))
  root.add(mesh(box(1.74, 0.56, 1.3), GLASS, 0, 1.84, 0.3))
  root.add(mesh(box(1.78, 0.1, 1.42), white, 0, 2.15, 0.28))
  for (const x of [-0.88, 0.88]) for (const z of [0.94, -0.36]) root.add(mesh(box(0.06, 0.6, 0.08), white, x, 1.84, z))
  // Mirrors.
  for (const x of [-1.02, 1.02]) root.add(mesh(box(0.06, 0.18, 0.12), DARK, x, 1.72, 0.95))
  if (style.bed === 'pickup') {
    // Bed.
    root.add(mesh(box(1.86, 0.12, 2.15), DARK, 0, 1.0, -1.55))
    for (const x of [-0.9, 0.9]) root.add(mesh(box(0.08, 0.48, 2.15), paint, x, 1.28, -1.55))
    root.add(mesh(box(1.86, 0.48, 0.08), paint, 0, 1.28, -2.6))
    root.add(mesh(box(1.86, 0.48, 0.08), paint, 0, 1.28, -0.5))
    // Rear fender flares.
    for (const x of [-0.95, 0.95]) root.add(mesh(box(0.08, 0.14, 1.0), paint, x, 1.08, -1.62))
  } else {
    // Wooden flat deck with stake posts down each side and a headache rack behind the cab.
    const wood = mat('#8a6a43', 0.9)
    root.add(mesh(box(2.1, 0.12, 2.3), wood, 0, 1.12, -1.55))
    root.add(mesh(box(2.12, 0.1, 2.32), DARK, 0, 1.02, -1.55))
    for (const x of [-1.0, 1.0]) for (const z of [-0.6, -1.55, -2.55]) root.add(mesh(box(0.08, 0.6, 0.08), DARK, x, 1.48, z))
    root.add(mesh(box(2.0, 0.9, 0.06), DARK, 0, 1.62, -0.45))
    for (const x of [-0.95, 0.95]) root.add(mesh(box(0.25, 0.08, 1.0), DARK, x, 0.98, -1.62))
  }
  // Rust on the rocker panels, wheel arches and tailgate.
  if (style.rust) for (const x of [-0.94, 0.94]) {
    root.add(mesh(box(0.03, 0.16, 0.9), rust, x * 1.0, 1.0, 0.3))
    root.add(mesh(box(0.03, 0.12, 0.35), rust, x * 1.01, 1.18, -1.15))
    root.add(mesh(box(0.03, 0.14, 0.3), rust, x * 1.0, 1.12, 1.45))
  }
  if (style.rust && style.bed === 'pickup') root.add(mesh(box(0.5, 0.14, 0.03), rust, 0.45, 1.16, -2.65))
  if (style.load === 'posts') {
    // A couple of fence posts and a feed sack in the bed, because it's a farm truck.
    root.add(mesh(cyl(0.05, 0.05, 1.8, 6), mat('#8a6a43', 0.9), 0.3, 1.15, -1.5, Math.PI / 2))
    root.add(mesh(cyl(0.05, 0.05, 1.8, 6), mat('#8a6a43', 0.9), 0.42, 1.15, -1.45, Math.PI / 2))
    root.add(mesh(box(0.5, 0.25, 0.7), mat('#d8cfb3', 0.95), -0.45, 1.19, -1.9, 0, 0.3))
  } else if (style.load === 'toolbox') {
    root.add(mesh(box(1.8, 0.4, 0.5), mat('#c9ccd0', 0.3, 0.7), 0, 1.44, -0.8))
  } else {
    // A round bale lying on the deck.
    root.add(mesh(cyl(0.75, 0.75, 1.25, 16), mat('#c9a95a', 0.95), 0, 1.93, -1.6, 0, 0, Math.PI / 2))
  }
  const lights = new THREE.Object3D()
  lights.position.set(0, 1.2, 2.8)
  root.add(lights)
  const ws = wheels(spec, style.rims)
  for (const w of ws) root.add(w)
  return { root, wheels: ws, lights, lamps, brakeLamps }
}

/**
 * The farm's orange Kubota (Ivan's photos, farm-refs/tractor): a compact utility tractor with a
 * closed cab, orange rims and a front-end loader. It keeps the hay spear on the back for haying.
 */
function tractor(spec: VehicleSpec): VehicleModel {
  const root = new THREE.Group()
  const paint = mat('#ea5a17', 0.42, 0.12)
  const grey = mat('#3b3f44', 0.6, 0.25)
  const { lamps, brakeLamps } = lampMats()
  // Engine block, hood (orange with a dark grey lower panel) and grille.
  root.add(mesh(box(0.7, 0.55, 2.1), DARK, 0, 1.05, 1.05))
  root.add(mesh(box(0.86, 0.5, 2.05), paint, 0, 1.5, 1.0))
  root.add(mesh(box(0.9, 0.22, 1.9), grey, 0, 1.17, 1.05))
  root.add(mesh(box(0.8, 0.55, 0.06), mat('#202224', 0.6, 0.3), 0, 1.4, 2.05))
  for (const x of [-0.3, 0.3]) root.add(mesh(box(0.18, 0.1, 0.04), lamps, x, 1.68, 2.06))
  // Front axle.
  root.add(mesh(box(1.5, 0.16, 0.2), DARK, 0, 0.57, 1.55))
  // Exhaust stack up the right front corner of the cab.
  root.add(mesh(cyl(0.055, 0.055, 1.5, 8), DARK, 0.55, 2.35, -0.05))
  // Transmission, rear axle and drawbar.
  root.add(mesh(box(1.0, 0.75, 1.1), DARK, 0, 1.15, -0.55))
  root.add(mesh(box(2.1, 0.22, 0.22), DARK, 0, 1.15, -0.75))
  root.add(mesh(box(0.2, 0.1, 0.7), STEEL, 0, 0.7, -1.3))
  // Rear fenders.
  for (const x of [-0.95, 0.95]) {
    root.add(mesh(box(0.52, 0.08, 1.4), paint, x, 2.0, -0.75))
    root.add(mesh(box(0.52, 0.55, 0.08), paint, x, 1.72, -0.05))
  }
  // Cab: platform, seat, dark grey frame, glass all round, orange roof cap.
  root.add(mesh(box(1.3, 0.1, 1.3), DARK, 0, 1.55, -0.65))
  root.add(mesh(box(0.5, 0.12, 0.5), mat('#1f1f1f', 0.9), 0, 1.68, -0.7))
  root.add(mesh(box(0.5, 0.55, 0.1), mat('#1f1f1f', 0.9), 0, 1.95, -0.95))
  for (const x of [-0.62, 0.62]) for (const z of [-1.25, -0.05]) root.add(mesh(box(0.08, 1.45, 0.08), grey, x, 2.3, z))
  root.add(mesh(box(1.22, 1.3, 1.18), GLASS, 0, 2.32, -0.65))
  root.add(mesh(box(1.46, 0.12, 1.46), grey, 0, 3.02, -0.65))
  root.add(mesh(box(1.38, 0.16, 1.36), paint, 0, 3.14, -0.65))
  // Door handle rails and grab bars.
  for (const x of [-0.64, 0.64]) root.add(mesh(box(0.03, 0.9, 0.03), STEEL, x, 2.2, -0.45))
  // Steering wheel and dash.
  root.add(mesh(new THREE.TorusGeometry(0.18, 0.025, 6, 14), DARK, 0, 2.1, -0.22, -1.0))
  root.add(mesh(box(0.5, 0.35, 0.2), grey, 0, 1.85, -0.12))
  for (const x of [-0.5, 0.5]) root.add(mesh(box(0.1, 0.16, 0.05), brakeLamps, x, 2.0, -1.33))
  // Front-end loader: towers beside the cab, arms down past the front wheels, bucket carried
  // a little off the ground (as when driving), so it doesn't catch on banks.
  for (const x of [-0.62, 0.62]) {
    root.add(mesh(box(0.14, 0.75, 0.3), paint, x, 1.55, 0.25))
    // Arm from the tower top (y 1.9, z 0.3) down to the bucket pivot (y 1.4, z 2.55).
    const ax = 0.3, ay = 1.9, bz = 2.55, by = 1.4
    const len = Math.hypot(bz - ax, ay - by)
    const arm = mesh(box(0.12, 0.16, len), paint, x, (ay + by) / 2, (ax + bz) / 2, Math.atan2(ay - by, bz - ax))
    root.add(arm)
    // Lift cylinder.
    root.add(mesh(cyl(0.04, 0.04, 1.2, 6), STEEL, x * 0.92, 1.45, 1.0, 1.3))
  }
  root.add(mesh(box(1.3, 0.1, 0.1), paint, 0, 1.5, 2.4))
  // Bucket: floor, back, sides, cutting edge.
  root.add(mesh(box(1.9, 0.06, 0.6), paint, 0, 1.05, 2.85))
  root.add(mesh(box(1.9, 0.6, 0.08), paint, 0, 1.33, 2.58, -0.15))
  for (const x of [-0.94, 0.94]) root.add(mesh(box(0.05, 0.45, 0.6), paint, x, 1.25, 2.83))
  root.add(mesh(box(1.92, 0.04, 0.08), STEEL, 0, 1.03, 3.15))
  // Hay spear on the three-point hitch: a frame, one long spear and two short stabilisers.
  root.add(mesh(box(0.12, 0.12, 0.5), STEEL, -0.3, 0.95, -1.45, 0.25))
  root.add(mesh(box(0.12, 0.12, 0.5), STEEL, 0.3, 0.95, -1.45, 0.25))
  root.add(mesh(box(1.1, 0.7, 0.1), paint, 0, 0.95, -1.75))
  root.add(mesh(box(1.1, 0.08, 0.14), DARK, 0, 1.3, -1.75))
  root.add(mesh(new THREE.ConeGeometry(0.06, 1.25, 8), STEEL, 0, 0.88, -2.42, -Math.PI / 2))
  for (const x of [-0.42, 0.42]) root.add(mesh(new THREE.ConeGeometry(0.035, 0.5, 6), STEEL, x, 0.88, -2.05, -Math.PI / 2))
  const lights = new THREE.Object3D()
  lights.position.set(0, 1.7, 2.1)
  root.add(lights)
  const ws = wheels(spec, '#e8601c', (w) => (w.radius > 0.6 ? 22 : 14))
  for (const w of ws) root.add(w)
  return { root, wheels: ws, lights, lamps, brakeLamps }
}

/**
 * The green side-by-side (Ivan's photos, farm-refs/utv): bench seat for two, roll cage with a
 * roof, a tilt bed behind, chunky tyres. Driver sits on the left.
 */
function utv(spec: VehicleSpec): VehicleModel {
  const root = new THREE.Group()
  const green = mat('#4f6b3a', 0.55, 0.1)
  const camo = mat('#6b6448', 0.8)
  const { lamps, brakeLamps } = lampMats()
  // Frame and floor.
  root.add(mesh(box(1.2, 0.18, 2.7), DARK, 0, 0.55, 0))
  // Hood and front fenders.
  root.add(mesh(box(1.36, 0.38, 0.85), green, 0, 0.88, 1.05, -0.12))
  root.add(mesh(box(1.38, 0.12, 0.75), green, 0, 1.04, 0.95, -0.2))
  root.add(mesh(box(1.1, 0.3, 0.06), DARK, 0, 0.82, 1.48))
  for (const x of [-0.42, 0.42]) root.add(mesh(box(0.2, 0.1, 0.04), lamps, x, 0.95, 1.49))
  // Front brush guard.
  root.add(mesh(box(1.0, 0.06, 0.06), STEEL, 0, 1.0, 1.55))
  for (const x of [-0.4, 0.4]) root.add(mesh(box(0.06, 0.45, 0.06), STEEL, x, 0.82, 1.55))
  // Dash, steering wheel and bench seat.
  root.add(mesh(box(1.24, 0.35, 0.3), DARK, 0, 1.05, 0.55))
  root.add(mesh(new THREE.TorusGeometry(0.16, 0.022, 6, 14), DARK, -0.32, 1.32, 0.42, -1.0))
  root.add(mesh(box(1.2, 0.14, 0.55), camo, 0, 0.92, -0.15))
  root.add(mesh(box(1.2, 0.55, 0.12), camo, 0, 1.2, -0.42))
  // Side panels.
  for (const x of [-0.68, 0.68]) root.add(mesh(box(0.06, 0.3, 1.1), green, x, 0.8, 0.0))
  // Roll cage and roof.
  for (const x of [-0.64, 0.64]) {
    root.add(mesh(cyl(0.035, 0.035, 1.3, 6), DARK, x, 1.55, 0.62, -0.32))
    root.add(mesh(cyl(0.035, 0.035, 1.15, 6), DARK, x, 1.5, -0.5))
  }
  root.add(mesh(box(1.34, 0.06, 1.25), green, 0, 2.1, 0.05))
  // Bed.
  root.add(mesh(box(1.3, 0.08, 1.0), DARK, 0, 0.98, -1.0))
  for (const x of [-0.64, 0.64]) root.add(mesh(box(0.05, 0.3, 1.0), green, x, 1.15, -1.0))
  root.add(mesh(box(1.3, 0.3, 0.05), green, 0, 1.15, -1.5))
  root.add(mesh(box(1.3, 0.3, 0.05), green, 0, 1.15, -0.5))
  // Rear fenders.
  for (const x of [-0.68, 0.68]) root.add(mesh(box(0.08, 0.1, 0.75), green, x, 0.86, -0.95))
  for (const x of [-0.5, 0.5]) root.add(mesh(box(0.14, 0.08, 0.04), brakeLamps, x, 1.0, -1.53))
  const lights = new THREE.Object3D()
  lights.position.set(0, 0.95, 1.5)
  root.add(lights)
  const ws = wheels(spec, '#2a2a2a')
  for (const w of ws) root.add(w)
  return { root, wheels: ws, lights, lamps, brakeLamps }
}

/**
 * The Blender body (meshes <kind>_<finish>; <kind>_lamp and <kind>_brake get the glowing lamp
 * materials) and its wheels (<kind>_wheel_front / _rear, hub face +x, mirrored on the left).
 */
function fromModel(kind: VehicleKind, spec: VehicleSpec, scene: THREE.Object3D): VehicleModel | null {
  const body = scene.getObjectByName(kind)
  const front = scene.getObjectByName(`${kind}_wheel_front`)
  const rear = scene.getObjectByName(`${kind}_wheel_rear`)
  if (!body || !front || !rear) return null
  const root = new THREE.Group()
  const { lamps, brakeLamps } = lampMats()
  const b = body.clone(true)
  b.position.set(0, 0, 0)
  b.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.castShadow = m.receiveShadow = true
    if (m.name.endsWith('_lamp')) m.material = lamps
    else if (m.name.endsWith('_brake')) m.material = brakeLamps
    else if (m.name.endsWith('_glass')) m.castShadow = false
  })
  // The dirt bike leans: everything drawn goes in a group that rolls about the ground line.
  const holder = spec.bike ? new THREE.Group() : root
  if (spec.bike) root.add(holder)
  holder.add(b)
  const forkObj = spec.bike ? b.getObjectByName(`${kind}_fork`) : undefined
  const fork = forkObj ? { obj: forkObj, base: forkObj.quaternion.clone(), pos: forkObj.position.clone() } : undefined
  const toolObj = spec.tool ? b.getObjectByName(`${kind}_${spec.tool.name}`) : undefined
  const tool = toolObj ? { obj: toolObj, base: toolObj.position.clone(), baseQ: toolObj.quaternion.clone() } : undefined
  // The two pairs are told apart by their fore/aft place: front axle = the larger z.
  const frontZ = Math.max(...spec.wheels.map((w) => w.z))
  const ws = spec.wheels.map((w) => {
    if (w.hidden) {
      const e = emptyWheel()
      holder.add(e)
      return e
    }
    const outer = new THREE.Group()
    const spin = new THREE.Group()
    outer.add(spin)
    const src = (w.z === frontZ ? front : rear).clone(true)
    src.position.set(0, 0, 0)
    // Mirrored on the left; a wheel drawn in the middle (the bike's) is left as modelled.
    if ((w.drawX ?? w.x) < 0) src.scale.x = -1
    src.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true })
    spin.add(src)
    outer.position.set(w.drawX ?? w.x, w.y - spec.suspension.rest, w.z)
    // The bike's front wheel rides in the fork, so it steers with it (placeModel keeps it there).
    if (fork && w.steer) fork.obj.add(outer)
    else holder.add(outer)
    return outer
  })
  const lights = new THREE.Object3D()
  const code = LIGHT_AT[kind] ?? [0, 1.2, 2.8]
  lights.position.set(code[0], code[1], code[2])
  holder.add(lights)
  return { root, wheels: ws, lights, lamps, brakeLamps, lean: spec.bike ? (holder as THREE.Group) : undefined, fork, tool }
}

export function buildVehicleModel(kind: VehicleKind, spec: VehicleSpec, scene: THREE.Object3D | null = model): VehicleModel {
  const m = scene && fromModel(kind, spec, scene)
  if (m) return m
  if (kind === 'truck' || kind === 'pickup' || kind === 'flatbed') return truck(spec, TRUCK_STYLES[kind])
  return kind === 'atv' ? atv(spec) : kind === 'tractor' ? tractor(spec) : kind === 'utv' ? utv(spec)
    : blocky(spec, PAINT[kind] ?? '#888888', LIGHT_AT[kind] ?? [0, 1, 1])
}
