/**
 * The storybook mole, built from simple shapes (no model file): a round
 * velvety body about 35 cm long, a pink star snout, big pink digging paws,
 * tiny friendly eyes and a stub of a tail. Faces +z. Shared with the
 * whack-a-mole game ("Garden Guard"), which pops it out of mounds.
 *
 *   const m = buildMole()          // THREE.Group, parts named body / snout / pawL / pawR / tail
 *   animateMole(m, t, { dig: 1 })  // paws paddle, body wiggles
 */
import * as THREE from 'three'

export const MOLE_LENGTH = 0.35

const mats = {
  fur: new THREE.MeshStandardMaterial({ color: '#4a4048', roughness: 1 }),
  belly: new THREE.MeshStandardMaterial({ color: '#5d5259', roughness: 1 }),
  pink: new THREE.MeshStandardMaterial({ color: '#f2a7b4', roughness: 0.7 }),
  nose: new THREE.MeshStandardMaterial({ color: '#e9879a', roughness: 0.5 }),
  eye: new THREE.MeshStandardMaterial({ color: '#1b1418', roughness: 0.2 }),
  glint: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
  claw: new THREE.MeshStandardMaterial({ color: '#f6eadc', roughness: 0.5 }),
}

const sphere = new THREE.SphereGeometry(1, 20, 14)
const lowSphere = new THREE.SphereGeometry(1, 10, 8)

function blob(mat: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0, geo = sphere) {
  const m = new THREE.Mesh(geo, mat)
  m.scale.set(sx, sy, sz)
  m.position.set(x, y, z)
  m.castShadow = true
  return m
}

/** A digging paw: a broad pink palm with five little claws, turned outwards. */
function paw(side: 1 | -1) {
  const g = new THREE.Group()
  g.add(blob(mats.pink, 0.045, 0.018, 0.05))
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.32
    g.add(blob(mats.claw, 0.008, 0.008, 0.018, Math.sin(a) * 0.045, 0, 0.045 + Math.cos(a) * 0.01, lowSphere))
  }
  g.rotation.z = side * 0.9
  g.rotation.y = side * 0.35
  return g
}

export function buildMole(): THREE.Group {
  const root = new THREE.Group()
  root.name = 'mole'

  const body = new THREE.Group()
  body.name = 'body'
  body.position.y = 0.1
  root.add(body)
  body.add(blob(mats.fur, 0.11, 0.095, 0.16))
  body.add(blob(mats.belly, 0.09, 0.06, 0.13, 0, -0.04, 0.01))
  // Head: a smaller round lump at the front.
  body.add(blob(mats.fur, 0.075, 0.07, 0.08, 0, 0.01, 0.14))

  const snout = new THREE.Group()
  snout.name = 'snout'
  snout.position.set(0, 0.0, 0.215)
  snout.add(blob(mats.pink, 0.032, 0.028, 0.045, 0, 0, 0))
  // The star nose: a ring of little pink tendrils round a button.
  snout.add(blob(mats.nose, 0.022, 0.022, 0.014, 0, 0, 0.04))
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    snout.add(blob(mats.nose, 0.008, 0.008, 0.012, Math.cos(a) * 0.026, Math.sin(a) * 0.024, 0.038, lowSphere))
  }
  body.add(snout)

  // Tiny eyes with a glint, so it looks friendly, not blind and spooky.
  for (const s of [1, -1]) {
    body.add(blob(mats.eye, 0.011, 0.012, 0.008, s * 0.042, 0.04, 0.198, lowSphere))
    body.add(blob(mats.glint, 0.004, 0.004, 0.003, s * 0.039, 0.045, 0.205, lowSphere))
  }

  const pawL = paw(1)
  pawL.name = 'pawL'
  pawL.position.set(0.1, -0.04, 0.1)
  const pawR = paw(-1)
  pawR.name = 'pawR'
  pawR.position.set(-0.1, -0.04, 0.1)
  body.add(pawL, pawR)
  // Back feet.
  for (const s of [1, -1]) body.add(blob(mats.pink, 0.025, 0.012, 0.035, s * 0.07, -0.085, -0.1))

  const tail = blob(mats.pink, 0.012, 0.012, 0.04, 0, 0.0, -0.17)
  tail.name = 'tail'
  tail.rotation.x = -0.4
  body.add(tail)

  root.userData.base = { pawL: pawL.rotation.clone(), pawR: pawR.rotation.clone() }
  return root
}

/**
 * Animate a mole from buildMole(). t: seconds. dig 0..1: paws paddle and the
 * body wiggles (burrowing, or scurrying). sniff 0..1: the snout twitches.
 */
export function animateMole(m: THREE.Object3D, t: number, { dig = 0, sniff = 0.5 }: { dig?: number; sniff?: number }) {
  const body = m.getObjectByName('body')
  const pawL = m.getObjectByName('pawL')
  const pawR = m.getObjectByName('pawR')
  const snout = m.getObjectByName('snout')
  const tail = m.getObjectByName('tail')
  const base = m.userData.base as { pawL: THREE.Euler; pawR: THREE.Euler } | undefined
  const k = t * 14
  if (pawL && base) pawL.rotation.set(base.pawL.x + Math.sin(k) * 0.7 * dig, base.pawL.y, base.pawL.z)
  if (pawR && base) pawR.rotation.set(base.pawR.x + Math.sin(k + Math.PI) * 0.7 * dig, base.pawR.y, base.pawR.z)
  if (body) {
    body.rotation.z = Math.sin(k * 0.5) * 0.12 * dig
    body.position.y = 0.1 + Math.abs(Math.sin(k * 0.5)) * 0.012 * dig
  }
  if (snout) {
    const tw = Math.sin(t * 23) * Math.sin(t * 3.1)
    snout.rotation.y = tw * 0.25 * sniff
    snout.scale.setScalar(1 + Math.max(0, tw) * 0.08 * sniff)
  }
  if (tail) tail.rotation.y = Math.sin(t * 9) * 0.3
}
