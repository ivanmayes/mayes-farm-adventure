import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Heightmap } from '../../terrain/heightmap'
import { sampleHeight } from '../../terrain/heightmap'
import { registerGameState, TEST_MODE } from '../../debug/testHooks'
import { baleColliders } from './baleColliders'
import { hay, hayRestart, tickHayFeel, tickHayFree, tickHayReturn } from './baleDash'
import { frameInput } from '../../controls/frameInput'
import { useActivityHud } from '../activities'
import { juiceState } from '../fx'
import { BALE_HALF, BALE_R, SLOTS, SPEAR_TIP } from './spots'

const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd54a', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })
const slotMat = new THREE.MeshBasicMaterial({ color: '#ff8a3d', transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide })
const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * Bale Dash in the scene: colliders for the bales lying in the field and in the row (rebuilt
 * when one is picked up or dropped), a glow ring round the bale the spear is lined up on, the
 * glowing spot in the row where the next bale goes, and the tractor going home after a run.
 */
export function HayingView({ hm }: { hm: Heightmap }) {
  const { world, rapier } = useRapier()
  const body = useRef<RAPIER.RigidBody | null>(null)
  const live = useRef<RAPIER.Collider[]>([])
  const seen = useRef(-1)
  const ring = useRef<THREE.Mesh>(null)
  const slot = useRef<THREE.Mesh>(null)
  const ringGeo = useMemo(() => new THREE.RingGeometry(BALE_R + 0.35, BALE_R + 0.6, 32).rotateX(-Math.PI / 2), [])
  const slotGeo = useMemo(() => new THREE.PlaneGeometry(BALE_HALF * 2 + 0.3, BALE_R * 2 + 0.3).rotateX(-Math.PI / 2), [])

  useEffect(() => {
    body.current = world.createRigidBody(rapier.RigidBodyDesc.fixed())
    return () => {
      if (body.current) world.removeRigidBody(body.current)
      body.current = null
      live.current = []
      seen.current = -1
    }
  }, [world, rapier])

  useEffect(() => registerGameState('haying', () => {
    const sim = hay.sim
    const tip = sim ? sim.toWorld(SPEAR_TIP, new THREE.Vector3()) : null
    return {
      running: hay.running, level: hay.level, stacked: hay.stacked, nextSlot: hay.nextSlot, target: hay.target,
      carrying: hay.bales.find((b) => b.carried)?.i ?? null,
      bales: hay.bales.map((b) => ({ i: b.i, x: r2(b.x), z: r2(b.z), rot: r2(b.rot), carried: b.carried, slot: b.slot, out: b.out })),
      slots: SLOTS.map((s) => [r2(s.x), r2(s.z), r2(s.rot)]),
      tractor: sim ? { x: r2(sim.pos.x), z: r2(sim.pos.z), heading: r2(sim.heading), speed: r2(sim.speed) } : null,
      spearTip: tip ? [r2(tip.x), r2(tip.z)] : null,
      colliders: live.current.length,
      returning: !!hay.returning,
      combo: hay.combo, perfects: hay.perfects, bonus: hay.bonus, canRestart: hay.canRestart,
      juice: { ...juiceState.count },
    }
  }), [])

  useEffect(() => {
    if (!TEST_MODE) return
    window.__haying = {
      drop: () => { hay.testDrop = true },
      place: (x: number, z: number, heading: number) => { hay.sim?.place(x, z, heading) },
    }
    return () => { delete window.__haying }
  }, [])

  useFrame((_, dt) => {
    tickHayReturn(hm)
    tickHayFree(hm)
    tickHayFeel(hm, Math.min(dt, 0.1))
    // One press plays again while Bale Dash's results card is up.
    if (hay.canRestart && frameInput.actions.has('again')) {
      if (useActivityHud.getState().result?.name === 'Bale Dash') hayRestart()
      else hay.canRestart = false
    }
    const b = body.current
    if (b && seen.current !== hay.version) {
      seen.current = hay.version
      for (const c of live.current) world.removeCollider(c, false)
      live.current = []
      live.current = baleColliders(rapier, world, b, hm, hay.bales)
    }
    const t = performance.now() / 1000
    const target = hay.target !== null ? hay.bales[hay.target] : null
    if (ring.current) {
      ring.current.visible = !!target
      if (target) {
        ring.current.position.set(target.x, sampleHeight(hm, target.x, target.z) + 0.08, target.z)
        ring.current.scale.setScalar(1 + 0.06 * Math.sin(t * 5))
      }
    }
    const carrying = hay.bales.some((x) => x.carried)
    const s = hay.nextSlot !== null ? SLOTS[hay.nextSlot] : null
    if (slot.current) {
      slot.current.visible = carrying && !!s
      if (s) {
        slot.current.position.set(s.x, sampleHeight(hm, s.x, s.z) + 0.08, s.z)
        slot.current.rotation.y = s.rot
        slotMat.opacity = 0.35 + 0.2 * Math.sin(t * 4)
      }
    }
  })

  return (
    <>
      <mesh ref={ring} geometry={ringGeo} material={ringMat} visible={false} renderOrder={2} />
      <mesh ref={slot} geometry={slotGeo} material={slotMat} visible={false} renderOrder={2} />
    </>
  )
}

declare global {
  interface Window {
    /** ?test only: press Bale Dash's drop without the keyboard; put the tractor somewhere (heading 0 = north). */
    __haying?: { drop: () => void; place: (x: number, z: number, heading: number) => void }
  }
}
