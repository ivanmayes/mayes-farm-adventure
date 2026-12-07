import * as THREE from 'three'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import type { PlayerMotor } from './motor'
import { surfaceAt } from '../vehicles/sim'
import { fx, juice, juiceSettings } from '../games/fx'
import { loop, sfx } from '../audio/sfx'

/**
 * Game feel for the character on foot, in the water and in the air: every move gets a
 * small, stacked response (dust, sound, a squash of the body, a nudge of the camera),
 * scaled by how big it is. Calm by default; it's a farm, not an arcade.
 *
 *   footsteps   a dust puff per footfall (grass flecks, road dust, wading splashes) and a soft step sound
 *   jump        a puff and a whoosh at take-off, a slight stretch
 *   landing     dust ring, thud, camera kick and a squash, all scaled by fall speed (hard-landing tier)
 *   running     lean into turns, a little wider view at speed, a slight camera roll on sharp turns
 *   water       entry splash by speed, wake and ripples swimming, bubbles treading water, drips climbing out
 *   flying      take-off burst, hand and foot trails over 15 m/s, a view punch on boost, wind by speed
 *   praise      now and then: "Big air 1.4 s!", "Cannonball!"
 *
 * Everything goes through the juice kit (src/games/fx.ts), so the HUD's effects strength and
 * reduced-motion settings apply. The motor reports the moments (motor.events); this file only reacts.
 */

/** Where each effect starts, tuned by feel. */
export const FEEL = {
  /** Fall speed (m/s) where landings start to show, and where they're "hard". */
  landSoft: 3.5,
  landHard: 14,
  /** Squash of the body on a big landing (y scale), and stretch at take-off. */
  squash: 0.85,
  stretch: 1.08,
  /** Seconds in the air (from a jump or a fall) for "Big air". */
  bigAir: 1.3,
  /** Entry speed (m/s) for "Cannonball!". */
  cannonball: 11,
  /** Flying faster than this leaves trails from the hands and feet, m/s. */
  trailSpeed: 15,
  /** Extra degrees of view at a sprint, and at full flying boost. */
  fovRun: 2.5,
  fovFly: 6,
  /** Praise toasts at most this often, seconds. */
  praiseGap: 12,
}

type Surface = 'grass' | 'gravel' | 'dirt' | 'mud' | 'water'
const DUST: Record<Surface, string> = { grass: '#9c8d68', gravel: '#bdb8ae', dirt: '#a8896a', mud: '#6d5539', water: '#dcecf2' }
const FLECK: Record<Surface, string> = { grass: '#6f7a3a', gravel: '#8f8b84', dirt: '#7a5a3a', mud: '#4e3b26', water: '#dcecf2' }

export interface JuiceFrame {
  dt: number
  motor: PlayerMotor
  hm: Heightmap
  /** On foot as the human (not an animal, not on the swing, not driving). */
  human: boolean
  /** Ground speed, m/s, and the body's turn rate, rad/s (positive = turning left). */
  hv: number
  yawRate: number
  sprint: boolean
}

export function createCharacterJuice(model: THREE.Object3D) {
  const bone = (...names: string[]) => {
    for (const n of names) {
      const b = model.getObjectByName(n)
      if (b) return b
    }
    return null
  }
  const feet = [bone('foot_l', 'LeftFoot', 'mixamorigLeftFoot'), bone('foot_r', 'RightFoot', 'mixamorigRightFoot')]
  const hands = [bone('hand_l', 'LeftHand', 'mixamorigLeftHand'), bone('hand_r', 'RightHand', 'mixamorigRightHand')]
  const limbs = [...hands, ...feet].filter((b): b is THREE.Object3D => !!b)
  const v = new THREE.Vector3()
  const prevLimb = limbs.map(() => new THREE.Vector3())
  const foot = feet.map(() => ({ h: 0, falling: false, armed: true }))

  const st = {
    seen: { jumps: 0, landings: 0, waterEntries: 0, waterExits: 0 },
    wasFlying: false,
    wasSprint: false,
    stepClock: 0,
    trailClock: 0,
    wakeClock: 0,
    bubbleClock: 0,
    dripT: 0,
    dripClock: 0,
    lastPraise: -100,
    time: 0,
    // Squash and stretch: a spring on the y scale.
    sy: 1,
    /** Body height scale the last squash or stretch started from (tests read it). */
    lastKick: 1,
    vy: 0,
    lean: 0,
    roll: 0,
    fov: 0,
    fovAdded: 0,
    trailsWarm: false,
    /** For tests: totals by kind of moment. */
    steps: 0,
    landings: 0,
    hardLandings: 0,
    splashes: 0,
    takeoffs: 0,
    boosts: 0,
    praise: [] as string[],
  }

  const motionK = () => (juiceSettings.reducedMotion ? 0 : juiceSettings.strength)
  const praise = (text: string, k: number) => {
    if (st.time - st.lastPraise < FEEL.praiseGap) return
    st.lastPraise = st.time
    st.praise.push(text)
    if (st.praise.length > 5) st.praise.shift()
    juice.praise(text, k)
  }
  const kick = (amount: number) => {
    // A squash (amount < 1) or stretch (> 1) that springs back; the effects slider scales it.
    const k = Math.min(1, juiceSettings.strength)
    st.sy = 1 + (amount - 1) * k
    st.vy = 0
    st.lastKick = st.sy
  }

  function footstep(m: PlayerMotor, hm: Heightmap, x: number, z: number, hv: number) {
    const gy = sampleHeight(hm, x, z)
    const wading = m.waterDepth > 0.12
    const surface: Surface = wading ? 'water' : surfaceAt(x, z, gy)
    const k = THREE.MathUtils.clamp(hv / 7, 0.15, 1) * (m.crouching ? 0.45 : 1)
    st.steps++
    if (wading) {
      const y = m.waterLevel
      fx.ripple(x, y, z, 0.25 + 0.25 * k)
      juice.drops(x, y, z, Math.round(2 + 4 * k), 0.6 + k, 1.2 + 1.5 * k, y)
    } else {
      juice.dust(x, gy + 0.04, z, Math.round(1 + 3 * k), DUST[surface], 0.35 + 0.6 * k, 0.07 + 0.06 * k)
      if (surface === 'grass' || surface === 'mud') juice.clods(x, gy + 0.03, z, Math.round(1 + 2 * k), FLECK[surface], 0.6 + 0.6 * k)
    }
    sfx.step(surface, k)
  }

  function landing(m: PlayerMotor, hm: Heightmap) {
    const speed = m.events.landSpeed
    if (speed < FEEL.landSoft || m.bouncing) return
    const k = THREE.MathUtils.clamp((speed - FEEL.landSoft) / (FEEL.landHard - FEEL.landSoft), 0, 1)
    const hard = speed >= FEEL.landHard
    const { x, z } = m.pos
    const gy = sampleHeight(hm, x, z)
    const surface: Surface = m.waterDepth > 0.12 ? 'water' : surfaceAt(x, z, gy)
    st.landings++
    juice.ring(x, gy, z, 0.7 + 1.3 * k + (hard ? 0.8 : 0), surface === 'gravel' ? '#e8e2d6' : '#f3ead2')
    juice.dust(x, gy + 0.05, z, Math.round(4 + 8 * k + (hard ? 6 : 0)), DUST[surface], 0.9 + 1.6 * k, 0.12 + 0.08 * k)
    if (hard) {
      st.hardLandings++
      juice.clods(x, gy + 0.05, z, 8, FLECK[surface], 2.4)
      juice.shake(0.12)
    } else juice.shake(0.02 + 0.06 * k)
    sfx.land(0.25 + 0.75 * k)
    kick(1 - (1 - FEEL.squash) * Math.max(0.35, k) * (hard ? 1.15 : 1))
    if (m.events.landAir > FEEL.bigAir && !m.bouncing) praise(`Big air ${m.events.landAir.toFixed(1)} s!`, 0.45)
  }

  function waterEntry(m: PlayerMotor) {
    const e = m.events.entrySpeed
    const size = THREE.MathUtils.clamp(e / 12, 0.15, 1)
    const { x, z } = m.pos
    const y = m.waterLevel
    st.splashes++
    fx.splash(x, y, z, 0.3 + 0.7 * size)
    juice.ring(x, y, z, 0.8 + 2.2 * size, '#eef6f8')
    juice.drops(x, y, z, Math.round(6 + 18 * size), 0.8 + 1.8 * size, 1.5 + 3.5 * size, y)
    sfx.splash(size)
    if (e > FEEL.cannonball) {
      juice.shake(0.06)
      praise('Cannonball!', 0.6)
    }
  }

  /** The view widens with speed: only our own share is added or taken back (JuiceView does the same for punches). */
  function applyFov(camera: THREE.Camera) {
    const cam = camera as THREE.PerspectiveCamera
    if (cam.isPerspectiveCamera && Math.abs(st.fov - st.fovAdded) > 0.01) {
      cam.fov += st.fov - st.fovAdded
      st.fovAdded = st.fov
      cam.updateProjectionMatrix()
    }
  }

  return {
    state: st,

    /** Call once per frame after the model is placed (bones posed for this frame). */
    update(f: JuiceFrame, squash: THREE.Object3D | null, camera: THREE.Camera) {
      const { dt, motor: m, hm, human, hv } = f
      st.time += dt
      const ev = m.events
      if (!human) {
        // Driving, on the swing, an animal: nothing of ours shows; catch up on the counters.
        st.seen = { jumps: ev.jumps, landings: ev.landings, waterEntries: ev.waterEntries, waterExits: ev.waterExits }
        st.wasFlying = m.flying
        st.sy = 1; st.vy = 0; st.lean = 0; st.roll = 0; st.fov = 0
        if (squash) { squash.scale.set(1, 1, 1); squash.rotation.set(0, 0, 0) }
        loop('wind', 0)
        st.trailsWarm = false
        applyFov(camera)
        return
      }
      const { x, z } = m.pos

      // ---- Moments the motor reported ----
      if (ev.jumps !== st.seen.jumps) {
        st.seen.jumps = ev.jumps
        const gy = sampleHeight(hm, x, z)
        juice.dust(x, gy + 0.04, z, 5, DUST[m.waterDepth > 0.12 ? 'water' : surfaceAt(x, z, gy)], 0.9, 0.1)
        sfx.whoosh(0.25)
        kick(FEEL.stretch)
      }
      if (ev.landings !== st.seen.landings) {
        st.seen.landings = ev.landings
        landing(m, hm)
      }
      if (ev.waterEntries !== st.seen.waterEntries) {
        st.seen.waterEntries = ev.waterEntries
        waterEntry(m)
      }
      if (ev.waterExits !== st.seen.waterExits) {
        st.seen.waterExits = ev.waterExits
        st.dripT = 1.6
      }

      // ---- Flying: take-off burst, boost punch, trails, wind ----
      if (m.flying && !st.wasFlying) {
        st.takeoffs++
        const gy = sampleHeight(hm, x, z)
        if (m.pos.y - gy < 3) {
          juice.ring(x, gy, z, 1.6, '#f6f1e2')
          juice.dust(x, gy + 0.05, z, 9, DUST[surfaceAt(x, z, gy)], 1.8, 0.14)
        }
        sfx.whoosh(0.6)
        kick(FEEL.stretch)
      }
      st.wasFlying = m.flying
      const speed = m.actualVel.length()
      if (m.flying && f.sprint && !st.wasSprint && hv > 4) {
        st.boosts++
        juice.punchFov(4)
        sfx.whoosh(0.8)
      }
      st.wasSprint = m.flying && f.sprint
      const trails = m.flying && speed > FEEL.trailSpeed && juiceSettings.strength > 0
      limbs.forEach((b, i) => {
        b.getWorldPosition(v)
        if (trails && st.trailsWarm) {
          // Fill the gap since last frame so a fast trail reads as a line, not dots.
          const p = prevLimb[i]
          const k = THREE.MathUtils.clamp((speed - FEEL.trailSpeed) / 15, 0, 1)
          const n = Math.min(5, Math.ceil(p.distanceTo(v) / 0.12))
          for (let s = 1; s <= n; s++) {
            const t = s / n
            juice.streak(p.x + (v.x - p.x) * t, p.y + (v.y - p.y) * t, p.z + (v.z - p.z) * t, '#f4f8ff', 0.018 + 0.014 * k, 0.12 + 0.06 * k)
          }
        }
        prevLimb[i].copy(v)
      })
      st.trailsWarm = true
      // Wind past the ears: flying fast, or falling a long way.
      const windSpeed = m.flying ? speed : !m.grounded && !m.swimming ? Math.max(0, -m.vel.y) : 0
      loop('wind', THREE.MathUtils.clamp((windSpeed - 5) / 25, 0, 1) * Math.min(1, juiceSettings.strength))

      // ---- Footsteps ----
      const onFoot = m.grounded && !m.flying && !m.swimming && !m.bouncing
      if (onFoot && hv > 0.6) {
        let stepped = false
        feet.forEach((b, i) => {
          if (!b) return
          b.getWorldPosition(v)
          const h = v.y - m.pos.y
          const ft = foot[i]
          // A footfall is the lowest point of the foot's swing, close to the ground.
          if (ft.falling && h > ft.h && ft.armed && ft.h < 0.16) {
            footstep(m, hm, v.x, v.z, hv)
            ft.armed = false
            stepped = true
          }
          if (h > 0.2 || h > ft.h + 0.05) ft.armed = true
          ft.falling = h < ft.h
          ft.h = h
        })
        // No foot bones on this character: fall back to a cadence from the speed.
        if (!feet[0] && !feet[1]) {
          st.stepClock += dt * (hv / (0.7 + hv * 0.12))
          if (st.stepClock > 1) { st.stepClock -= 1; footstep(m, hm, x, z, hv); stepped = true }
        }
        void stepped
        // A light dust trail at a sprint.
        if (hv > 6 && m.waterDepth < 0.12) {
          st.trailClock += dt
          if (st.trailClock > 0.09) {
            st.trailClock = 0
            const gy = sampleHeight(hm, x, z)
            const n = hv > 0 ? 1 / hv : 0
            juice.dust(x - m.actualVel.x * n * 0.5, gy + 0.08, z - m.actualVel.z * n * 0.5, 1, DUST[surfaceAt(x, z, gy)], 0.25, 0.1)
          }
        }
      } else {
        foot.forEach((ft) => { ft.armed = true; ft.falling = false })
      }

      // ---- Water: wake swimming, bubbles treading, drips climbing out ----
      if (m.swimming) {
        const y = m.waterLevel
        if (hv > 0.5) {
          st.wakeClock += dt
          if (st.wakeClock > 0.28) {
            st.wakeClock = 0
            const n = 1 / hv
            const bx = x - m.actualVel.x * n * 0.5, bz = z - m.actualVel.z * n * 0.5
            fx.ripple(bx, y, bz, 0.35 + hv * 0.12)
            juice.drops(x, y, z, 2, 0.6, 1.2, y)
          }
        } else {
          st.bubbleClock += dt
          if (st.bubbleClock > 0.55) {
            st.bubbleClock = Math.random() * 0.2
            juice.bubbles(x, y - 0.5, z, 2, y)
            if (Math.random() < 0.35) sfx.bubble()
          }
        }
        st.dripT = 0
      } else if (st.dripT > 0) {
        st.dripT -= dt
        st.dripClock += dt
        if (st.dripClock > 0.12) {
          st.dripClock = 0
          const a = Math.random() * Math.PI * 2
          const gy = sampleHeight(hm, x, z)
          juice.drops(x + Math.cos(a) * 0.22, m.pos.y + 0.5 + Math.random() * 0.9, z + Math.sin(a) * 0.22, 1, 0, 0, gy)
          if (Math.random() < 0.25) sfx.drip()
        }
      }

      // ---- The body: squash and stretch, lean into turns ----
      st.vy += (-260 * (st.sy - 1) - 18 * st.vy) * dt
      st.sy += st.vy * dt
      const leanTarget = onFoot ? THREE.MathUtils.clamp(-f.yawRate * hv * 0.014, -0.17, 0.17) * Math.min(1, juiceSettings.strength) : 0
      st.lean += (leanTarget - st.lean) * (1 - Math.exp(-dt * 8))
      if (squash) {
        const xz = 1 / Math.sqrt(Math.max(0.5, st.sy))
        squash.scale.set(xz, st.sy, xz)
        squash.rotation.set(0, 0, st.lean)
      }

      // ---- What the camera should do (applied by camera()) ----
      const runK = onFoot ? THREE.MathUtils.clamp((hv - 4) / 3.5, 0, 1) * FEEL.fovRun : 0
      const flyK = m.flying ? THREE.MathUtils.clamp((speed - 8) / 24, 0, 1) * FEEL.fovFly : 0
      st.fov += ((runK + flyK) * motionK() - st.fov) * (1 - Math.exp(-dt * 3))
      const rollTarget = onFoot && hv > 3 ? THREE.MathUtils.clamp(f.yawRate * hv * 0.0035, -0.035, 0.035) * motionK() : 0
      st.roll += (rollTarget - st.roll) * (1 - Math.exp(-dt * 6))
      applyFov(camera)
    },

    /** Call right after the third-person camera's lookAt: rolls it a touch in sharp turns. */
    camera(camera: THREE.Camera) {
      if (Math.abs(st.roll) > 1e-4) camera.rotateZ(st.roll)
    },
  }
}

export type CharacterJuice = ReturnType<typeof createCharacterJuice>
