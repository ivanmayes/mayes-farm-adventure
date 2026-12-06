/**
 * The eagle, built in code (no free rigged eagle is CC0): a bald eagle out of
 * flat-shaded shapes, with wings in two parts so they can flap, spread to glide,
 * tuck to dive and fold on the ground.
 */
import * as THREE from 'three'

export interface EagleModel {
  root: THREE.Group
  /** flap 0..1 (stroke phase driver), mode: what the wings are doing. */
  update(dt: number, s: { mode: 'ground' | 'glide' | 'flap' | 'dive'; bank: number; pitch: number; speed: number }): void
}

const mat = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true })

export function createEagle(): EagleModel {
  const brown = mat('#4a2f1c'), white = mat('#f3efe6'), yellow = mat('#e8b52a'), dark = mat('#2b1a10')
  const root = new THREE.Group()
  // Body points along +z (forward), like the other animal models.
  const body = new THREE.Group()
  body.position.y = 0.32
  root.add(body)

  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), brown)
  torso.scale.set(1, 0.9, 2)
  body.add(torso)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), white)
  head.position.set(0, 0.08, 0.34)
  body.add(head)
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 6), yellow)
  beak.rotation.x = Math.PI / 2
  beak.position.set(0, 0.06, 0.46)
  body.add(beak)
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 4), dark)
    eye.position.set(sx * 0.06, 0.11, 0.4)
    body.add(eye)
  }
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 4, 1), white)
  tail.scale.set(1, 0.18, 1)
  tail.rotation.x = -Math.PI / 2
  tail.position.set(0, 0, -0.4)
  body.add(tail)
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 5), yellow)
    leg.position.set(sx * 0.06, -0.2, 0.02)
    body.add(leg)
  }
  const legs = body.children.slice(-2)

  // Wings: a shoulder pivot with the inner wing, an elbow pivot with the outer wing.
  const wings: { shoulder: THREE.Group; elbow: THREE.Group; side: number }[] = []
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group()
    shoulder.position.set(side * 0.12, 0.06, 0.05)
    body.add(shoulder)
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.3), brown)
    inner.position.x = side * 0.25
    shoulder.add(inner)
    const elbow = new THREE.Group()
    elbow.position.x = side * 0.5
    shoulder.add(elbow)
    const outer = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.24), dark)
    outer.position.set(side * 0.25, 0, -0.03)
    elbow.add(outer)
    wings.push({ shoulder, elbow, side })
  }
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true })

  let phase = 0
  return {
    root,
    update(dt, s) {
      phase += dt * (s.mode === 'flap' ? 11 : 2)
      body.rotation.z = THREE.MathUtils.lerp(body.rotation.z, s.bank, 1 - Math.exp(-6 * dt))
      body.rotation.x = THREE.MathUtils.lerp(body.rotation.x, s.pitch, 1 - Math.exp(-6 * dt))
      body.position.y = s.mode === 'ground' ? 0.32 : 0.2
      for (const l of legs) l.visible = s.mode === 'ground'
      for (const w of wings) {
        let lift = 0, fold = 0, sweep = 0
        if (s.mode === 'ground') { lift = -0.2; fold = 2.6; sweep = -1.2 }
        else if (s.mode === 'dive') { lift = 0.15; fold = 0.9; sweep = -0.9 }
        else if (s.mode === 'flap') { lift = Math.sin(phase) * 0.85; fold = Math.max(0, -Math.sin(phase)) * 0.5 }
        else { lift = 0.12 + Math.sin(phase) * 0.03 }
        const k = 1 - Math.exp(-14 * dt)
        w.shoulder.rotation.z = THREE.MathUtils.lerp(w.shoulder.rotation.z, w.side * lift, k)
        w.shoulder.rotation.y = THREE.MathUtils.lerp(w.shoulder.rotation.y, -w.side * sweep, k)
        w.elbow.rotation.y = THREE.MathUtils.lerp(w.elbow.rotation.y, -w.side * fold, k)
      }
    },
  }
}
