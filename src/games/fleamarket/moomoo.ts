/**
 * Moomoo, the kids' grandmother, built from simple shapes so she reads from straight above:
 * a big cloud of curls (lit on top), round glasses, a raspberry cardigan and arms that reach
 * forward when she grabs. She faces +z. A Blender model can replace this later.
 * Her hair is mostly gray with a little dark brown (Ivan, 2026-12-13); the cardigan is still a guess.
 */
import * as THREE from 'three'

const MOOMOO_LOOK = { hair: '#aaa6a1', hairShade: '#76726d', brown: '#4a3324', cardigan: '#c2185b', skirt: '#4a4f73', skin: '#f1c7a5', glasses: '#3a2a2a' }

export interface MoomooRig {
  root: THREE.Group
  /** Arms: 0 at her sides, 1 reaching out in front. */
  setReach(k: number): void
  /** A small bob while she walks (0..1 through a step). */
  setStep(k: number): void
  dispose(): void
}

export function buildMoomoo(): MoomooRig {
  const root = new THREE.Group()
  root.name = 'moomoo'
  const geos: THREE.BufferGeometry[] = []
  const mats: THREE.Material[] = []
  const mat = (c: string, rough = 0.8) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough }); mats.push(m); return m }
  const geo = <T extends THREE.BufferGeometry>(g: T) => { geos.push(g); return g }
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(g, m)
    o.position.set(x, y, z)
    o.castShadow = true
    return o
  }
  const body = new THREE.Group()
  root.add(body)

  // Skirt and cardigan: a wide bell and a rounded top, so from above she is a raspberry oval.
  const skirt = mesh(geo(new THREE.CylinderGeometry(0.2, 0.3, 0.45, 18)), mat(MOOMOO_LOOK.skirt), 0, 0.23, 0)
  const cardi = mesh(geo(new THREE.CapsuleGeometry(0.22, 0.3, 6, 16)), mat(MOOMOO_LOOK.cardigan, 0.9), 0, 0.72, 0)
  cardi.scale.set(1.1, 1, 0.85)
  body.add(skirt, cardi)
  // Cardigan buttons down the front.
  const btn = geo(new THREE.SphereGeometry(0.025, 8, 6)), btnMat = mat('#f6e7c8', 0.4)
  for (let i = 0; i < 3; i++) body.add(mesh(btn, btnMat, 0, 0.62 + i * 0.1, 0.19))

  // Arms: pivot at the shoulder, hang down; reaching tips them forward.
  const skinMat = mat(MOOMOO_LOOK.skin, 0.6)
  const armGeo = geo(new THREE.CapsuleGeometry(0.065, 0.32, 4, 10)), handGeo = geo(new THREE.SphereGeometry(0.07, 10, 8))
  const arms = [-1, 1].map((side) => {
    const pivot = new THREE.Group()
    pivot.position.set(side * 0.26, 0.92, 0)
    const arm = mesh(armGeo, cardi.material as THREE.Material, 0, -0.2, 0)
    const hand = mesh(handGeo, skinMat, 0, -0.42, 0)
    pivot.add(arm, hand)
    body.add(pivot)
    return pivot
  })

  // Head, glasses.
  const head = new THREE.Group()
  head.position.set(0, 1.12, 0.02)
  body.add(head)
  head.add(mesh(geo(new THREE.SphereGeometry(0.17, 18, 14)), skinMat))
  const lensGeo = geo(new THREE.TorusGeometry(0.055, 0.012, 6, 16)), glassMat = mat(MOOMOO_LOOK.glasses, 0.3)
  for (const side of [-1, 1]) head.add(mesh(lensGeo, glassMat, side * 0.065, 0.01, 0.16))
  const bridge = mesh(geo(new THREE.BoxGeometry(0.04, 0.012, 0.012)), glassMat, 0, 0.02, 0.165)
  head.add(bridge)
  head.add(mesh(geo(new THREE.SphereGeometry(0.03, 8, 6)), mat('#e3a587', 0.6), 0, -0.03, 0.17))

  // The curls: a seeded cloud of balls over the top and back of the head, wider than her shoulders
  // seen from above. One instanced mesh; the top balls get the lighter colour.
  const curls: [number, number, number, number][] = []
  let seed = 11
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2
    const up = 0.15 + rnd() * 0.85 // mostly the upper half
    const r = 0.2 + rnd() * 0.09
    const x = Math.cos(a) * r * Math.sqrt(1 - up * up * 0.5) * 1.25
    const z = Math.sin(a) * r * Math.sqrt(1 - up * up * 0.5) * 1.1 - 0.04
    if (z > 0.1 && up < 0.55) continue // keep the face clear
    curls.push([x, 0.04 + up * 0.2, z, 0.075 + rnd() * 0.045])
  }
  curls.push([0, 0.26, -0.02, 0.11], [0.08, 0.24, 0.07, 0.09], [-0.09, 0.24, 0.06, 0.09])
  const curlMesh = new THREE.InstancedMesh(geo(new THREE.IcosahedronGeometry(1, 2)), mat('#ffffff', 0.95), curls.length)
  const m4 = new THREE.Matrix4(), c = new THREE.Color(), top = new THREE.Color(MOOMOO_LOOK.hair), shade = new THREE.Color(MOOMOO_LOOK.hairShade), brown = new THREE.Color(MOOMOO_LOOK.brown)
  curls.forEach(([x, y, z, s], i) => {
    m4.makeScale(s, s, s).setPosition(x, y, z)
    curlMesh.setMatrixAt(i, m4)
    // About one curl in six is dark brown; the rest gray, lighter on top.
    curlMesh.setColorAt(i, i % 6 === 2 ? c.copy(brown) : c.copy(shade).lerp(top, Math.min(1, y / 0.24)))
  })
  curlMesh.castShadow = true
  head.add(curlMesh)

  return {
    root,
    setReach(k) {
      for (const p of arms) p.rotation.x = -k * 1.35
    },
    setStep(k) {
      body.position.y = Math.abs(Math.sin(k * Math.PI)) * 0.05
      body.rotation.z = Math.sin(k * Math.PI * 2) * 0.04
    },
    dispose() {
      geos.forEach((g) => g.dispose())
      mats.forEach((m) => m.dispose())
    },
  }
}
