/**
 * Everyone else in the shared farm (plan U4, U6): their character, with their animation,
 * facing and a name tag, drawn ~100 ms behind from their recent states (snapshots.ts), and
 * their drone while they fly one. Each character has a kinematic capsule so you bump into
 * them. No brains and no physics of their own: their device moves them.
 *
 * Turned into an animal, they're drawn as that animal (the same rig as your own animal,
 * src/animals/AnimalAvatar.tsx), with their character astride when it's a ride (horse, bull,
 * cow, donkey). Their capsule takes the animal's size.
 */
import { Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { useNet } from './roster'
import { remotes } from './remotes'
import { serverNow } from './clock'
import { delayFor, lerpAngle, samplePos, type Vec3 } from './snapshots'
import { syncRemoteVehicles } from './remoteVehicles'
import { garage } from '../vehicles/garage'
import type { PlayerId } from './protocol'
import { MANNEQUIN_URL, characterById } from '../player/characters'
import { stylize, toonify } from '../player/characters/stylize'
import { clipsFor } from '../player/characters/retarget'
import { CAPSULE } from '../player/motor'
import { GROUP_WORLD, groups } from '../physics/colliders'
import { DRONE_SCALE, DRONE_URL, buildDrone } from '../games/drone/DroneVisuals'
import { frameFromNet, useAnimalRig } from '../animals/AnimalAvatar'
import { ANIMALS, isAnimalId } from '../animals/animals'
import { aimBones, STRADDLE_CALVES, STRADDLE_THIGHS } from '../player/straddle'

/** A remote player's state, read by tests (window.__mp__.remotes). */
export const remoteView = new Map<PlayerId, {
  x: number; y: number; z: number; clip: string; visible: boolean; mode: string
  /** The animal they are (null as themselves), the clip it plays, and whether their character rides it. */
  animal: string | null; animalClip: string; rider: boolean
}>()
const tmpPos = new THREE.Vector3(), tmpPelvis = new THREE.Vector3()
const tmpQ = new THREE.Quaternion()
const tmpV = new THREE.Vector3()

export function RemotePlayers() {
  const list = useNet((s) => Object.values(s.players).filter((p) => p.id !== s.me && p.character).map((p) => `${p.id}:${p.character}`).join(','))
  const players = list ? list.split(',').map((e) => e.split(':') as [string, string]) : []
  return (
    <>
      {players.map(([id, character]) => (
        <Suspense key={`${id}:${character}`} fallback={null}>
          <RemoteAvatar id={id} character={character} />
          <RemoteDrone id={id} />
        </Suspense>
      ))}
    </>
  )
}

function nameTag(text: string) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d')!
  g.font = '800 34px system-ui, sans-serif'
  const w = Math.min(248, g.measureText(text).width + 32)
  g.fillStyle = 'rgba(40, 30, 20, 0.62)'
  g.beginPath()
  g.roundRect((256 - w) / 2, 10, w, 46, 23)
  g.fill()
  g.fillStyle = '#f6f1e4'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 128, 34)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }))
  s.scale.set(1.6, 0.4, 1)
  s.renderOrder = 10
  return s
}

function RemoteAvatar({ id, character }: { id: PlayerId; character: string }) {
  const def = characterById(character)
  const mannequin = useGLTF(MANNEQUIN_URL)
  const gltf = useGLTF(def.url)
  const { world: physics, rapier } = useRapier()

  const model = useMemo(() => {
    const m = cloneSkinned(gltf.scene)
    m.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      if (def.tintMannequin) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        const tinted = mats.map((mat) => {
          const c = (mat as THREE.MeshStandardMaterial).clone()
          c.color.set(c.name === 'M_Joints' ? '#c9a46a' : '#4f6f8f')
          c.roughness = 0.7
          return c
        })
        mesh.material = tinted.length === 1 ? tinted[0] : tinted
      }
    })
    if (def.painted) stylize(m)
    if (def.toon) toonify(m)
    return m
  }, [gltf.scene, def])
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model])
  const actions = useMemo(() => {
    const map = new Map<string, THREE.AnimationAction>()
    for (const clip of clipsFor(def.ownSkeleton, mannequin, model)) map.set(clip.name, mixer.clipAction(clip))
    // One-shots hold their last frame, as on the owner's screen.
    for (const name of ['Jump_Start', 'Jump_Land', 'Roll', 'Interact', 'PickUp_Table', 'Death01', 'OverhandThrow', 'Sitting_Enter', 'Sitting_Exit', 'Yes']) {
      const a = map.get(name)
      if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true }
    }
    return map
  }, [def.ownSkeleton, mannequin, model, mixer])
  const tag = useMemo(() => nameTag(def.name), [def.name])
  useEffect(() => () => {
    tag.material.map?.dispose()
    tag.material.dispose()
  }, [tag])

  // You bump into them: a kinematic capsule the size of their body (yours, or the animal's), in the world group.
  const body = useMemo(() => {
    const b = physics.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -1000, 0))
    const make = (halfHeight: number, radius: number) => physics.createCollider(
      rapier.ColliderDesc.capsule(halfHeight, radius).setCollisionGroups(groups(GROUP_WORLD, 0xffff & ~GROUP_WORLD)),
      b,
    )
    const out = {
      b, col: make(CAPSULE.halfHeight, CAPSULE.radius), halfHeight: CAPSULE.halfHeight, radius: CAPSULE.radius, shape: 'human',
      /** Swap the capsule when they change body. */
      setShape(shape: string, halfHeight: number, radius: number) {
        if (out.shape === shape) return
        physics.removeCollider(out.col, false)
        out.col = make(halfHeight, radius)
        Object.assign(out, { shape, halfHeight, radius })
      },
    }
    return out
  }, [physics, rapier])
  const rig = useAnimalRig()
  const bones = useMemo(() => ({
    pelvis: model.getObjectByName('pelvis') ?? model.getObjectByName('Hips') ?? null,
    thighs: [model.getObjectByName('thigh_l') ?? null, model.getObjectByName('thigh_r') ?? null] as const,
    calves: [model.getObjectByName('calf_l') ?? null, model.getObjectByName('calf_r') ?? null] as const,
  }), [model])
  useEffect(() => () => {
    physics.removeRigidBody(body.b)
    remoteView.delete(id)
  }, [physics, body, id])

  const group = useRef<THREE.Group>(null)
  const st = useRef({ clip: '' })

  useFrame((frame, rawDt) => {
    const g = group.current
    if (!g) return
    const dt = Math.min(rawDt, 0.1)
    const buf = remotes.get(id)
    const br = buf?.bracket(serverNow(), delayFor(buf.newest))
    if (!br) {
      g.visible = false
      tag.visible = false
      rig.update(dt, null, 0)
      body.col.setEnabled(false)
      return
    }
    const a = br.a, b = br.b
    let p = samplePos(br, a.p as Vec3, b.p as Vec3, b.v as Vec3)
    // Driving: sit in the car as it is drawn here (same pose, so the driver never slides out).
    const car = b.veh ? garage.sims[b.veh.i] : undefined
    if (b.m === 'drive' && b.veh && car?.remote) {
      syncRemoteVehicles(frame.clock.elapsedTime)
      car.updateDraw()
      const vq = tmpQ.set(b.veh.q[0], b.veh.q[1], b.veh.q[2], b.veh.q[3]).invert()
      const local = tmpV.set(b.p[0] - b.veh.p[0], b.p[1] - b.veh.p[1], b.p[2] - b.veh.p[2]).applyQuaternion(vq)
      car.toDraw(local, tmpV)
      p = [tmpV.x, tmpV.y, tmpV.z]
    }
    const facing = lerpAngle(a.y, b.y, br.k)
    const an = b.an && isAnimalId(b.an.id) ? b.an : null
    const beast = an ? ANIMALS[an.id as keyof typeof ANIMALS] : null

    // ---- The animal they are (drawn where its feet are), or nothing ----
    if (an && beast) {
      const ln = a.an ? a.an.ln + (an.ln - a.an.ln) * br.k : an.ln
      const speed = Math.hypot(a.v[0] + (b.v[0] - a.v[0]) * br.k, a.v[2] + (b.v[2] - a.v[2]) * br.k)
      const f = frameFromNet(an, tmpPos.set(p[0], p[1], p[2]), facing, speed, b.v[1])
      if (a.an && a.an.id === an.id) {
        f.pitch = a.an.pt + (an.pt - a.an.pt) * br.k
        f.bank = a.an.b + (an.b - a.an.b) * br.k
      }
      rig.update(dt, f, ln)
      body.setShape(an.id, beast.body.halfHeight, beast.body.radius)
    } else {
      rig.update(dt, null, 0)
      body.setShape('human', CAPSULE.halfHeight, CAPSULE.radius)
    }
    const riding = !!beast?.ride

    // ---- Their character: on foot, in a vehicle, or astride the ride; hidden inside any other animal ----
    g.visible = !an || riding
    g.rotation.set(0, facing, 0)
    g.position.set(p[0], p[1], p[2])
    // In a vehicle the vehicle is the thing to bump into.
    const solid = b.m !== 'drive'
    body.col.setEnabled(solid)
    if (solid) body.b.setNextKinematicTranslation({ x: p[0], y: p[1] + body.halfHeight + body.radius, z: p[2] })

    const s = st.current
    const want = b.c && actions.has(b.c) ? b.c : 'Idle_Loop'
    const next = actions.get(want)
    if (next) {
      next.timeScale = b.cs || 1
      if (s.clip !== want) {
        const prev = actions.get(s.clip)
        next.reset().setEffectiveWeight(1).fadeIn(0.2).play()
        prev?.fadeOut(0.2)
        s.clip = want
      }
    }
    mixer.update(dt)
    if (riding) {
      // Hips on the animal's back, as the owner sees it (src/player/Player.tsx animalFrame).
      const seat = rig.saddle ? tmpPos.copy(rig.saddle) : tmpPos.set(p[0], p[1] + (beast?.ride === 'bull' ? 1.32 : 1.25), p[2])
      if (rig.saddle) seat.y += 0.04
      g.position.copy(seat)
      if (bones.pelvis) {
        g.updateMatrixWorld(true)
        g.position.add(seat.sub(bones.pelvis.getWorldPosition(tmpPelvis)))
      }
      g.updateMatrixWorld(true)
      aimBones(g, bones.thighs, STRADDLE_THIGHS)
      aimBones(g, bones.calves, STRADDLE_CALVES)
    }

    // Name tag over the head: the rider's, or the animal's.
    tag.visible = true
    if (an && !riding && beast) tag.position.set(p[0], p[1] + beast.eye + 0.55, p[2])
    else tag.position.set(g.position.x, g.position.y + 2.15, g.position.z)

    remoteView.set(id, { x: p[0], y: p[1], z: p[2], clip: s.clip, visible: true, mode: b.m, animal: an?.id ?? null, animalClip: an ? rig.clip : '', rider: riding })
  })

  return (
    <>
      <group ref={group} visible={false}>
        <primitive object={model} scale={def.scale} />
      </group>
      <primitive object={tag} visible={false} />
      <primitive object={rig.group} />
    </>
  )
}

function RemoteDrone({ id }: { id: PlayerId }) {
  const { scene } = useGLTF(DRONE_URL)
  const parts = useMemo(() => buildDrone(false, scene), [scene])
  useFrame((_, dt) => {
    const g = parts.group
    const dbuf = remotes.get(id)
    const br = dbuf?.bracket(serverNow(), delayFor(dbuf.newest))
    const a = br?.a.dr, b = br?.b.dr
    g.visible = !!b
    if (!br || !b) return
    const from = a ?? b
    const p = samplePos(br, from.p as Vec3, b.p as Vec3, [0, 0, 0])
    g.position.set(p[0], p[1], p[2])
    g.rotation.set(0, 0, 0)
    g.rotateY(lerpAngle(from.r[0], b.r[0], br.k))
    g.rotateX(from.r[1] + (b.r[1] - from.r[1]) * br.k)
    g.rotateZ(from.r[2] + (b.r[2] - from.r[2]) * br.k)
    g.scale.setScalar(DRONE_SCALE)
    for (const pr of parts.props) pr.rotation.y += 60 * Math.min(dt, 0.1)
  })
  return <primitive object={parts.group} />
}
