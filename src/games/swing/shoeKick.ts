/**
 * Shoe Kick: kick your boot off the swing at a round hay bale stood on end.
 * 5 boots. On top 3 points (and the bale moves 1 m further out, up to 7 m),
 * hitting the side 2, landing within 1.5 m of it 1.
 */
import * as THREE from 'three'
import { juice } from '../fx'
import type RAPIER from '@dimforge/rapier3d-compat'
import { activeRun, addPoints, finishActivity, registerActivity, setStatus, shout, type Run } from '../activities'
import { onGameEvent } from '../events'
import { launch, projectileWorld, removeProjectile, type ProjectileEvent, type Projectile } from '../projectiles'
import { GRAVITY } from '../../world/trampolines'
import { launchPoint } from '../../world/swings'
import { sampleHeight, type Heightmap } from '../../terrain/heightmap'
import { seatRider, swingRider } from './rider'
import { swingLevel } from './level'
import { endSwing, swingScene, swingSpec, PUMP, SLOW } from './shared'

export const BOOTS = 5
/** A round bale stood on end. */
export const BALE = { radius: 0.75, height: 1.2, start: 5, step: 1, max: 7, near: 1.5 }

interface KickData { kicked: number; resolved: number; finishAt: number | null; reseatAt: number | null }

let hm: Heightmap | null = null
let bale: RAPIER.Collider | null = null

/** Where the bale stands now (ground under its centre). */
export function baleSpot() {
  const d = swingScene.bale ?? BALE.start
  const p = launchPoint(d)
  return { x: p.x, y: hm ? sampleHeight(hm, p.x, p.z) : 0, z: p.z }
}

function placeBale() {
  const pw = projectileWorld()
  if (!pw || !hm) return
  const p = baleSpot()
  const at = { x: p.x, y: p.y + BALE.height / 2, z: p.z }
  if (bale) bale.setTranslation(at)
  else bale = pw.world.createCollider(pw.R.ColliderDesc.cylinder(BALE.height / 2, BALE.radius).setTranslation(at.x, at.y, at.z))
}
function removeBale() {
  const pw = projectileWorld()
  if (bale && pw) pw.world.removeCollider(bale, false)
  bale = null
}
/** For checks: the bale's collider handle (null when no game runs). */
export const baleCollider = () => bale

export function registerShoeKick(h?: Heightmap): () => void {
  if (h) hm = h
  let off: (() => void) | null = null
  return registerActivity({
    id: 'swing-shoe-kick',
    name: 'Shoe Kick',
    blurb: 'Kick your boot off the swing onto the hay bale.',
    goal: 'Score the most points with 5 boots.',
    rules: [
      'Swing about half way up, then kick on the way forward. Higher swings throw farther.',
      'On top of the bale 3 points, and the bale moves back 1 m.',
      'Hit the side 2 points. Land within 1.5 m of it 1 point.',
    ],
    ...swingSpec('Shoe Kick', 2),
    controls: [PUMP, { key: 'Enter', pad: 'A', label: 'kick your boot' }, SLOW],
    scoring: 'points',
    units: 'pts',
    onStart: (run) => {
      const d: KickData = { kicked: 0, resolved: 0, finishAt: null, reseatAt: null }
      run.data.kick = d
      swingScene.bale = BALE.start
      swingScene.bootsOnTop = 0
      placeBale()
      seatRider('kick', swingLevel())
      setStatus(`Boot 1 of ${BOOTS}`)
      // Pro: swing too high and the slack rope drops you. Back on the seat after a moment.
      off = onGameEvent('swing:landed', () => { d.reseatAt = run.elapsed + 1.5 })
      swingRider.onKick = (pos, vel) => {
        if (d.kicked >= BOOTS) return
        d.kicked++
        const done = new Set<number>()
        launch({
          kind: 'boot', pos: new THREE.Vector3(pos.x, pos.y, pos.z), vel: new THREE.Vector3(vel.x, vel.y, vel.z),
          gravity: GRAVITY, bounce: 0.15, life: 6,
          onEvent: (e, p) => { if (!done.has(p.id)) { const pts = scoreBoot(e, p); if (pts !== null) { done.add(p.id); resolved(run, pts) } } },
        })
        if (d.kicked < BOOTS) setStatus(`Boot ${d.kicked + 1} of ${BOOTS}`)
        else setStatus('Last boot!')
      }
    },
    onTick: (run) => {
      const d = run.data.kick as KickData
      if (d.finishAt !== null && run.elapsed >= d.finishAt) { finishActivity(); return }
      if (d.reseatAt !== null && run.elapsed >= d.reseatAt) {
        d.reseatAt = null
        seatRider('kick', swingLevel())
      }
    },
    onEnd: () => {
      off?.()
      off = null
      removeBale()
      endSwing()
    },
  })
}

/** Points for a boot event, or null while it's still flying. */
export function scoreBoot(e: ProjectileEvent, p: Projectile): number | null {
  if (e.type === 'solid' && bale && e.collider === bale.handle) {
    const top = baleSpot().y + BALE.height
    if (e.point.y >= top - 0.15) {
      removeProjectile(p)
      swingScene.bootsOnTop++
      return 3
    }
    return 2
  }
  if (e.type === 'ground' || e.type === 'water') {
    const b = baleSpot()
    const off = Math.hypot(e.point.x - b.x, e.point.z - b.z) - BALE.radius
    return off <= BALE.near ? 1 : 0
  }
  if (e.type === 'rest' || e.type === 'gone') return 0
  return null
}

function resolved(run: Run, pts: number) {
  const d = run.data.kick as KickData
  // A boot still flying from a run that was quit doesn't count in the next one.
  if (activeRun() !== run || run.phase !== 'running') return
  d.resolved++
  const b = baleSpot()
  if (pts === 3) {
    addPoints(3, 'On top! +3')
    juice.ring(b.x, b.y + BALE.height + 0.02, b.z, 1.1, '#ffd45a')
    juice.sparkles(b.x, b.y + BALE.height + 0.2, b.z, 16, '#ffd45a', 2.5)
    juice.clods(b.x, b.y + BALE.height, b.z, 8, '#d9b25a', 1.6)
    juice.praise('On top!', 0.7, '#ffd45a')
    juice.shake(0.03)
    if ((swingScene.bale ?? BALE.start) < BALE.max) {
      swingScene.bale = Math.min(BALE.max, (swingScene.bale ?? BALE.start) + BALE.step)
      placeBale()
    }
  } else if (pts === 2) {
    addPoints(2, 'Hit the bale! +2')
    juice.clods(b.x, b.y + BALE.height * 0.6, b.z, 10, '#d9b25a', 2)
    juice.praise('Thwack!', 0.45, '#f3e2b0')
  } else if (pts === 1) {
    addPoints(1, 'Close! +1')
    juice.ring(b.x, b.y + 0.04, b.z, BALE.radius + BALE.near, '#cfe8a0')
  }
  else shout('Missed')
  if (d.resolved >= BOOTS) d.finishAt = run.elapsed + 0.8
}
