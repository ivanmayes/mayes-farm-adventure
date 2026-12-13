import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { useRapier } from '@react-three/rapier'
import * as THREE from 'three'
import { smoothstep } from '../world/geometry'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight } from '../terrain/heightmap'
import { useWorld, world, type PlayerStatus } from '../world/store'
import { frameInput } from '../controls/frameInput'
import { buildStaticColliders } from '../physics/colliders'
import { PlayerMotor, player } from './motor'
import { DebugColliders } from './DebugColliders'
import { createFlyPose } from './flyPose'
import { createCharacterJuice } from './characterJuice'
import { createBouncePose } from './bouncePose'
import { createSwingPose } from './swingPose'
import { createClimbPose } from './climbPose'
import { createBalancePose } from './balancePose'
import { safeSpot } from '../ui/hud/nav'
import { registerGameState, TEST_MODE } from '../debug/testHooks'
import { garage, isStranded, strandedNear, vehicleWithinReach } from '../vehicles/garage'
import type { VehicleSim } from '../vehicles/sim'
import { TRAMPOLINES, matTop, trampolineFx } from '../world/trampolines'
import { boing, sfx } from '../audio/sfx'
import { nearestInteractable } from '../games/interact'
import { leaveMole, mole } from '../games/mole/mole'
import { emitGameEvent } from '../games/events'
import { scopeState } from '../games/ScopeView'
import { aimState, heldTool, updateAim } from '../games/aim'
import { playerRequests } from '../games/playerApi'
import { activeRun } from '../games/activities'
import { airTrail } from '../games/trampoline/juice'
import { ASSIST, canStartFlip, gradeLanding, landTrick, landingBounce, newAir, startFlip, startSeatDrop, stepTrick } from '../games/trampoline/tricks'
import { assistLevel } from '../games/trampoline/assist'
import { skyStars } from '../games/trampoline/skyStars'
import { ANIMALS, type AnimalId } from '../animals/animals'
import { animalState, becomeAnimal, becomeHuman, closePicker, movePicker, openPicker, pickEntry, rideAnimalFor, rideKind, rideName, rideableNear } from '../animals/state'
import { herdWait } from '../scene/Animals'
import { AnimalAvatar, animalView } from '../animals/AnimalAvatar'
import { aimBones, STRADDLE_CALVES, STRADDLE_THIGHS } from './straddle'
import { animalMotion } from '../animals/juice'
import { rearPitch, tickSenses } from '../animals/senses'
import { juiceSettings } from '../games/fx'
import { eagleFlight } from '../animals/eagle'
import { pilot } from '../games/drone/pilot'
import { NO_CLIMB_INPUT, climber, climberSnapshot, dropClimber, tickClimber } from '../games/climbing/climber'
import { crosser, dropCrosser, tickCrosser } from '../games/creek/crosser'
import { NO_CROSS_INPUT } from '../games/creek/cross'
import { NO_SWING_INPUT, dropRider, releaseGlow, riderSnapshot, swingRider, swingTimeScale, tickSwing } from '../games/swing/rider'
import { amplitude } from '../games/swing/pendulum'
import { SWING, bearingDir, restPoint, seatAt } from '../world/swings'
import { onGameEvent } from '../games/events'
import { playClip } from '../games/playerApi'
import { useActivityHud } from '../games/activities'

import { CHARACTERS, MANNEQUIN_URL, characterById } from './characters'
import { stylize, toonify } from './characters/stylize'
import { clipsFor } from './characters/retarget'
import { createCharacterFx } from './characters/fx'
import { useCosmetics, wearingKey, wearingOf } from './characters/cosmetics'
import { dress } from './characters/dress'
import { useStretch } from '../world/bluffStretch'

// Every character is small, so load them all up front: switching is then instant.
for (const c of CHARACTERS) useGLTF.preload(c.url)

/** Clip names in the Quaternius Universal Animation Library. */
const CLIP = {
  climbOut: 'ClimbUp_1m_RM',
  sit: 'Sitting_Idle_Loop',
  idle: 'Idle_Loop',
  walk: 'Walk_Loop',
  jog: 'Jog_Fwd_Loop',
  sprint: 'Sprint_Loop',
  crouchIdle: 'Crouch_Idle_Loop',
  crouchMove: 'Crouch_Fwd_Loop',
  jumpStart: 'Jump_Start',
  jumpLoop: 'Jump_Loop',
  land: 'Jump_Land',
  swimIdle: 'Swim_Idle_Loop',
  swimMove: 'Swim_Fwd_Loop',
  drive: 'Driving_Loop',
} as const

/** Number keys 1-9 (and the d-pad) play these, to check the rig. */
const EMOTES = ['Dance_Loop', 'Interact', 'Roll', 'PickUp_Table', 'Fixing_Kneeling', 'Sitting_Idle_Loop', 'Push_Loop', 'Driving_Loop', 'Death01']

/** Ground speed (m/s) each locomotion clip was animated for; playback rate scales to match. */
const NOMINAL: Partial<Record<string, number>> = {
  [CLIP.walk]: 1.5,
  [CLIP.jog]: 4.0,
  [CLIP.sprint]: 6.8,
  [CLIP.crouchMove]: 1.3,
  [CLIP.swimMove]: 1.9,
}

// x, z, camera yaw: on the grass ~7 m off the farmhouse's north-west corner, looking
// west-southwest along the parked vehicles with the house wall at the left. Yaw 0 looks north (-z).
const SPAWN: [number, number, number] = [-137, -534, (2 * Math.PI) / 3]
/** Height of the hips: flips turn the body about this point. */
const FLIP_PIVOT = 0.95

/**
 * The swing's camera: side-on from the open north-east (the trunk is behind the seat),
 * turned a little toward the landing side so the limb reads at an angle instead of
 * end-on, and aimed out along the launch line so the arc and the landing lawn both fit.
 */
const SWING_LIMB = bearingDir(SWING.limbBearing)
const SWING_LAUNCH = bearingDir(SWING.launchBearing)
const SWING_CAM_YAW = Math.atan2(SWING_LIMB.x + 0.3 * SWING_LAUNCH.x, SWING_LIMB.z + 0.3 * SWING_LAUNCH.z)
const SWING_CAM_AIM = 1.2
const PUMP_WORDS: Record<string, string> = { perfect: 'Perfect pump!', good: 'Good pump', weak: 'Pump at the end of the swing', early: 'Too early' }

/** Model yaw for a camera yaw: the mannequin faces +z, the camera looks down -z. */
const faceAway = (camYaw: number) => camYaw + Math.PI
/** Swings the third-person camera around the character without turning them (tests, photos). */
export const playerCamera = { orbit: 0 }

/**
 * What the character looks like this frame, for others in the shared farm (src/net/NetSync.tsx):
 * the drawn root (position, facing, hidden or not) and the main clip with its playback rate.
 */
export const playerView: { root: THREE.Object3D | null; clip: string; rate: number } = { root: null, clip: '', rate: 1 }

export function Player({ hm }: { hm: Heightmap }) {
  const { world: physics, rapier } = useRapier()
  const camera = useThree((s) => s.camera)
  const mode = useWorld((s) => s.mode)
  const resetToken = useWorld((s) => s.resetToken)
  const debug = useWorld((s) => s.debug)
  const character = characterById(useWorld((s) => s.character))

  // Skins share the mannequin's rig, so the mannequin's clips drive all of them.
  const mannequin = useGLTF(MANNEQUIN_URL)
  const gltf = useGLTF(character.url)
  const model = useMemo(() => {
    const m = cloneSkinned(gltf.scene)
    m.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true
        o.receiveShadow = true
        o.frustumCulled = false // skinned bounds don't follow the animation
      }
    })
    if (character.painted) stylize(m)
    if (character.toon) toonify(m)
    return m
  }, [gltf.scene, character.painted, character.toon])

  // Tint the grey mannequin so it reads against the pasture: denim body, tan joints.
  // Family characters bring their own colours.
  useEffect(() => {
    if (!character.tintMannequin) return
    model.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      mesh.material = mats.map((mat) => {
        const c = (mat as THREE.MeshStandardMaterial).clone()
        c.color.set(c.name === 'M_Joints' ? '#c9a46a' : '#4f6f8f')
        c.roughness = 0.7
        return c
      }) as unknown as THREE.Material
      if (mats.length === 1) mesh.material = (mesh.material as unknown as THREE.Material[])[0]
    })
  }, [model, character.tintMannequin])

  const animations = useMemo(() => clipsFor(character.ownSkeleton, mannequin, model), [character.ownSkeleton, mannequin, model])
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model])
  const flyPose = useMemo(() => createFlyPose(model), [model])
  const charJuice = useMemo(() => createCharacterJuice(model), [model])
  const bouncePose = useMemo(() => createBouncePose(model), [model])
  const swingPose = useMemo(() => createSwingPose(model), [model])
  const fx = useMemo(() => createCharacterFx(model, character.id), [model, character.id])
  // Scarf or cape, hat, clothes, costume: whatever this kid has picked in the dressing room.
  const wornKey = useCosmetics((s) => wearingKey(wearingOf(character.id, s.worn)))
  useEffect(() => {
    dress(model, character.id, fx, wearingOf(character.id, useCosmetics.getState().worn))
    return () => fx.dispose()
  }, [fx, model, character.id, wornKey])
  const climbPose = useMemo(() => createClimbPose(model), [model])
  const balancePose = useMemo(() => createBalancePose(model), [model])
  const actions = useMemo(() => {
    const map = new Map<string, THREE.AnimationAction>()
    for (const clip of animations) map.set(clip.name, mixer.clipAction(clip))
    // One-shot clips: they play once and hold the last frame until something else plays.
    for (const name of [CLIP.jumpStart, CLIP.land, 'Roll', 'Interact', 'PickUp_Table', 'Death01', 'OverhandThrow', 'Pistol_Shoot',
      'Punch_Jab', 'Sword_Attack', 'Melee_Hook', 'Sitting_Enter', 'Sitting_Exit', 'ClimbUp_1m_RM', 'Hit_Chest', 'Hit_Knockback',
      'Yes', 'Spell_Simple_Shoot', 'Consume', 'Farm_Harvest', 'Farm_PlantSeed']) {
      const a = map.get(name)
      if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true }
    }
    return map
  }, [animations, mixer])

  const { motor, staticWorld } = useMemo(() => {
    // Static colliders for the whole farm are built once, together with the character.
    const t = performance.now()
    const sw = buildStaticColliders(rapier, physics, hm, { stream: true })
    console.info('[physics] colliders', sw.counts, `${Math.round(performance.now() - t)} ms`)
    const [x, z] = SPAWN
    return { motor: new PlayerMotor(rapier, physics, hm, new THREE.Vector3(x, sampleHeight(hm, x, z) + 0.3, z)), staticWorld: sw }
  }, [rapier, physics, hm])
  // The climbing bluff rose or fell (world/bluffStretch.ts): the physics ground follows.
  useEffect(() => useStretch.subscribe((s, p) => { if (s.version !== p.version) staticWorld.refreshTerrain() }), [staticWorld])
  useEffect(() => {
    player.motor = motor
    const r2 = (n: number) => Math.round(n * 100) / 100
    const unregister = registerGameState('player', () => ({
      position: [r2(motor.pos.x), r2(motor.pos.y), r2(motor.pos.z)],
      velocity: [r2(motor.vel.x), r2(motor.vel.y), r2(motor.vel.z)],
      /** Which way the camera looks, degrees (0 = north, 90 = west, as #at=). W walks this way. */
      camYawDeg: r2(THREE.MathUtils.radToDeg(st.current.camYaw)),
      aboveGround: r2(motor.pos.y - sampleHeight(hm, motor.pos.x, motor.pos.z)),
      speed: r2(Math.hypot(motor.actualVel.x, motor.actualVel.z)),
      grounded: motor.grounded,
      swimming: motor.swimming,
      flying: motor.flying,
      crouching: motor.crouching,
      onSteep: motor.onSteep,
      waterDepth: r2(motor.waterDepth),
      status: world().status,
      animation: st.current.current,
      character: world().character,
      ...(() => {
        const w = wearingOf(world().character, useCosmetics.getState().worn)
        return { wearing: w.neck?.id ?? null, outfit: w.costume?.id ?? null, top: w.look.top?.id || null, bottom: w.look.bottom?.id || null, head: w.head?.id ?? null }
      })(),
      driving: garage.driving?.spec.kind ?? null,
      /** Driving: the top of the driver's head in the vehicle's chassis frame (x right, y up, z forward). */
      driverHead: garage.driving ? st.current.driverHead.map(r2) : null,
      animal: animalState.id ? {
        id: animalState.id, ride: animalState.ride?.kind ?? null, sensing: animalState.senseT > 0, clip: animalView.clip,
        body: motor.body.id, buck: r2(animalState.buck), facing: r2(animalState.facing),
        wings: animalState.id === 'eagle' ? { flaps: eagleFlight.flaps, diving: eagleFlight.diving } : undefined,
      } : null,
      picker: world().animalPicker,
      /** Game feel (characterJuice.ts): totals of each kind of moment, and the body's squash. */
      juice: {
        steps: charJuice.state.steps, landings: charJuice.state.landings, hardLandings: charJuice.state.hardLandings,
        splashes: charJuice.state.splashes, takeoffs: charJuice.state.takeoffs, boosts: charJuice.state.boosts,
        squash: r2(charJuice.state.sy), lastKick: r2(charJuice.state.lastKick), praise: charJuice.state.praise.slice(),
        jumps: motor.events.jumps, lastLandSpeed: r2(motor.events.landSpeed),
      },
      flyPose: flyPose.state,
      bouncePose: bouncePose.state,
      trampoline: {
        bouncing: motor.bouncing,
        /** Feet above the mat of the trampoline you're on (null when not bouncing): what a player judges a landing by. */
        aboveMat: motor.bouncing ? r2(motor.pos.y - matTop(hm, TRAMPOLINES.find((t) => t.id === trampolineFx.id) ?? TRAMPOLINES[0])) : null,
        bounces: trampolineFx.count,
        lastBounceSpeed: r2(motor.bounceSpeed),
        height: r2(st.current.bounceHeight),
        best: r2(st.current.bestBounce),
        flipping: st.current.air.dir !== 0,
        flips: st.current.flips,
        level: assistLevel(),
        spin: r2(st.current.air.spin),
        twist: r2(st.current.air.twist),
        seat: st.current.air.seat,
        lastTrick: st.current.lastTrick,
      },
      swing: riderSnapshot(),
      climbing: climberSnapshot(),
    }))
    // Tests set up edge cases (stepping off a ledge, falling onto the ground) straight on the motor.
    if (TEST_MODE) (window as unknown as { __player?: typeof player }).__player = player
    return () => {
      player.motor = null
      unregister()
    }
  }, [motor, hm, flyPose, bouncePose, charJuice])

  // Off the swing in a heap (a flopped flip, or the rope went slack): roll out of it.
  useEffect(() => onGameEvent('swing:landed', (e) => { if (e.grade === 'flop' || e.slack) playClip('Roll') }), [])

  const group = useRef<THREE.Group>(null)
  const st = useRef({
    current: '' as string,
    facing: faceAway(SPAWN[2]),
    camYaw: SPAWN[2],
    camPitch: -0.22,
    camDist: 4.5,
    /** 0..1: how far the camera has swung round to a game's showcase, and the point it shows. */
    showBlend: 0,
    showAt: new THREE.Vector3(),
    /** 0..1: how far the camera has eased into a game's focus framing, and that framing. */
    focusBlend: 0,
    focusAt: new THREE.Vector3(),
    focusPitch: 0,
    focusDist: 0,
    /** The camera distance you had as yourself, kept while you are an animal. */
    humanCamDist: 4.5,
    camTarget: new THREE.Vector3(),
    camPos: new THREE.Vector3(),
    emote: '' as string,
    hudTimer: 0,
    prompt: '',
    visualY: 0,
    snapCamera: true,
    /** A one-shot clip a tool or a game asked for (throw, swing, cheer), and how long it's played. */
    action: '',
    actionT: 0,
    actionRate: 1,
    actionFrom: 0,
    // Trampoline
    /** What the body is doing in the air this bounce (src/games/trampoline/tricks.ts). */
    air: newAir(),
    flips: 0,
    /** The last landed trick, for the HUD (name and grade) and tests. */
    lastTrick: { name: '', grade: 'clean' as string, points: 0 },
    trickText: '',
    trickAt: -10,
    /** Seconds left of the sit-down after a flop, and of windmilling arms after a wobble. */
    flopT: 0,
    wobbleT: 0,
    /** Jump went down while falling (a pump): it doesn't tuck until it's let go. */
    pumpHold: false,
    bounceHeight: 0,
    bestBounce: 0,
    driverHead: [0, 0, 0] as number[],
    seenBounces: 0,
    // Animals
    /** Which animal the camera was set up for (its distance changes when you change). */
    camFor: '' as string,
    /** Picker: the stick was pushed sideways last frame (one step per push). */
    pickerStick: 0,
    buckT: 0,
    /** In the air from an animal's jump verb. */
    animalAir: false,
    /** On the swing (seated or flying off it) last frame, and the zoom to go back to after. */
    wasOnSwing: false,
    camDistBeforeSwing: 4.5,
    /** On the rock last frame, and the zoom to go back to after. */
    wasClimbing: false,
    /** On the creek stones last frame (src/games/creek): the over-the-shoulder camera, its sideways look. */
    wasCrossing: false,
    crossOrbit: 0,
    /** Stick / S held back last frame (Crawdad Catch turns round on the press). */
    crossBack: false,
    camDistBeforeClimb: 4.5,
  })
  const pivot = useRef<THREE.Group>(null)
  /** Squash, stretch and the lean into turns, about the feet (characterJuice.ts). */
  const squash = useRef<THREE.Group>(null)

  // A new character has a new mixer: start its clip from scratch.
  useEffect(() => {
    st.current.current = ''
    st.current.emote = ''
  }, [actions])

  // Playing the mole (src/games/mole): the character steps out of the world while
  // MoleView drives the camera, and comes back where the mole climbs out.
  useEffect(() => {
    mole.host = {
      become: () => {
        // The mole is a body of its own: stop being a fox (or get off the horse) first.
        if (animalState.id) becomeHuman()
        mole.camYaw = st.current.camYaw
        motor.collider.setEnabled(false)
        motor.crouching = false
        st.current.emote = ''
      },
      leave: (x, y, z) => {
        motor.collider.setEnabled(true)
        motor.teleport(new THREE.Vector3(x, y, z))
        const s = st.current
        s.camYaw = mole.camYaw
        s.facing = faceAway(mole.camYaw)
        s.camPitch = -0.22
        s.snapCamera = true
      },
    }
    return () => {
      mole.host = null
    }
  }, [motor])

  // Reset: back to the spawn point.
  useEffect(() => {
    leaveMole()
    const [x, z, yaw] = SPAWN
    dropRider()
    dropClimber()
    dropCrosser()
    motor.teleport(new THREE.Vector3(x, sampleHeight(hm, x, z) + 0.3, z))
    st.current.camYaw = yaw
    st.current.facing = faceAway(yaw)
    st.current.camPitch = -0.22
    st.current.snapCamera = true
  }, [resetToken, motor, hm])

  // Start somewhere else: #at=x,z[,yawDeg] (meters, same axes as the HUD readout: x east, z south).
  useEffect(() => {
    const m = location.hash.match(/at=([-\d.,]+)/)
    if (!m) return
    const [x, z, yd] = m[1].split(',').map(Number)
    if (!Number.isFinite(x) || !Number.isFinite(z)) return
    motor.teleport(new THREE.Vector3(x, sampleHeight(hm, x, z) + 0.3, z))
    const yaw = THREE.MathUtils.degToRad(yd || 0)
    st.current.camYaw = yaw
    st.current.facing = faceAway(yaw)
    st.current.snapCamera = true
  }, [motor, hm])

  // Coming back from the free camera or tour: put the camera behind the character again.
  useEffect(() => {
    if (mode === 'walk') st.current.snapCamera = true
  }, [mode])

  const play = (name: string, fade = 0.2, rate = 1, from = 0) => {
    const s = st.current
    const next = actions.get(name)
    if (!next) return
    next.timeScale = rate
    playerView.clip = name
    playerView.rate = rate
    if (s.current === name) return
    const prev = actions.get(s.current)
    next.reset().setEffectiveWeight(1).fadeIn(fade).play()
    if (from) next.time = from
    prev?.fadeOut(fade)
    s.current = name
  }

  const tmp = useMemo(() => ({ fwd: new THREE.Vector3(), right: new THREE.Vector3(), dir: new THREE.Vector3(), q: new THREE.Quaternion(), e: new THREE.Euler(), up: new THREE.Vector3(), side: new THREE.Vector3() }), [])
  const pelvis = useMemo(() => model.getObjectByName('pelvis') ?? model.getObjectByName('Hips') ?? null, [model])
  const headBone = useMemo(() => model.getObjectByName('head') ?? model.getObjectByName('Head') ?? null, [model])
  const thighs = useMemo(() => [model.getObjectByName('thigh_l') ?? null, model.getObjectByName('thigh_r') ?? null] as const, [model])
  const calves = useMemo(() => [model.getObjectByName('calf_l') ?? null, model.getObjectByName('calf_r') ?? null] as const, [model])
  const handBone = useMemo(() => model.getObjectByName('hand_r') ?? model.getObjectByName('RightHand') ?? null, [model])
  /** The skeleton's root and where it rests (the creek climb-out clip's root motion is undone). */
  const rootBone = useMemo(() => model.getObjectByName('root') ?? null, [model])
  const rootRest = useMemo(() => rootBone?.position.clone() ?? new THREE.Vector3(), [rootBone])

  /** Climb in: the character's collider goes away and the vehicle takes the controls. */
  const enter = (v: VehicleSim) => {
    garage.driving = v
    v.occupied = true
    v.body.wakeUp()
    motor.collider.setEnabled(false)
    motor.crouching = false
    st.current.emote = ''
    useWorld.setState({ driving: v.spec.kind, prompt: '' })
  }

  /** Climb out on the driver's side, or wherever there's room. */
  const exit = (v: VehicleSim) => {
    const [ex, , ez] = v.spec.exit
    const tries: [number, number][] = [[ex, ez], [-ex, ez], [0, -3.2], [0, 3.4], [ex * 1.8, ez], [-ex * 1.8, ez]]
    const { halfHeight, radius } = motor.body
    const shape = new rapier.Capsule(halfHeight, radius)
    let spot: THREE.Vector3 | null = null
    for (const [lx, lz] of tries) {
      const p = v.toWorld([lx, 0, lz])
      p.y = Math.max(sampleHeight(hm, p.x, p.z), p.y - 1.5) + 0.05
      const hit = physics.intersectionWithShape({ x: p.x, y: p.y + radius + halfHeight + 0.05, z: p.z }, { x: 0, y: 0, z: 0, w: 1 }, shape,
        undefined, undefined, motor.collider)
      if (!hit) { spot = p; break }
    }
    // Boxed in on every side: out through the roof.
    if (!spot) spot = v.toWorld([0, 3, 0])
    garage.driving = null
    v.occupied = false
    motor.collider.setEnabled(true)
    motor.teleport(spot)
    const s = st.current
    s.facing = Math.atan2(spot.x - v.pos.x, spot.z - v.pos.z)
    s.camYaw = v.heading
    s.snapCamera = true
    useWorld.setState({ driving: null })
  }

  // Fast travel from the map: get out of any vehicle, then land on a dry, flat spot near the target.
  const travel = useWorld((s) => s.travel)
  useEffect(() => {
    if (!travel.token) return
    leaveMole()
    if (garage.driving) exit(garage.driving)
    dropRider()
    dropClimber()
    dropCrosser()
    const [x, z] = safeSpot(hm, travel.x, travel.z)
    motor.teleport(new THREE.Vector3(x, sampleHeight(hm, x, z) + 0.3, z))
    motor.flying = false
    const yaw = THREE.MathUtils.degToRad(travel.yawDeg)
    st.current.camYaw = yaw
    st.current.facing = faceAway(yaw)
    st.current.camPitch = -0.22
    st.current.snapCamera = true
  }, [travel, motor, hm])


  /** As an animal: facing, verbs, the animal model, and the rider in the saddle. Returns the HUD status. */
  const animalFrame = (dt: number, id: AnimalId): PlayerStatus => {
    const s = st.current
    const spec = ANIMALS[id]
    if (s.camFor !== id) {
      if (!s.camFor) s.humanCamDist = s.camDist
      s.camFor = id
      s.camDist = spec.camDist
      // Changing on the spot: the animal faces the way you did (a mounted horse keeps its own way).
      if (!animalState.ride) animalState.facing = eagleFlight.heading = s.facing
    }
    const hv = Math.hypot(motor.actualVel.x, motor.actualVel.z)
    if (id === 'eagle' && motor.flying) s.facing = eagleFlight.heading
    else if (hv > 0.3) s.facing = Math.atan2(motor.actualVel.x, motor.actualVel.z)
    // Standing still keeps whatever way the animal faces (a mounted horse, a twisting bull).
    else s.facing = animalState.facing
    if (s.snapCamera) animalState.facing = s.facing
    else {
      let d = s.facing - animalState.facing
      d = Math.atan2(Math.sin(d), Math.cos(d))
      animalState.facing += d * (1 - Math.exp(-dt * (id === 'horse' || id === 'bull' ? 6 : 12)))
    }
    if (id === 'eagle') eagleFlight.heading = motor.flying ? eagleFlight.heading : animalState.facing
    animalState.senseT = Math.max(0, animalState.senseT - dt)
    tickSenses(dt)

    // The jump verb: tell the games where it left the ground and where it came down.
    const justJumped = motor.jumpedAt === motor.time
    if (justJumped) {
      s.animalAir = true
      if (id === 'bull') s.buckT = 0.8
      emitGameEvent('animal:jump', { id, x: motor.pos.x, z: motor.pos.z })
    } else if (s.animalAir && (motor.grounded || motor.swimming)) {
      s.animalAir = false
      emitGameEvent('animal:land', { id, x: motor.pos.x, z: motor.pos.z })
    }
    if (animalState.buckRequest > 0) {
      s.buckT = 0.8
      if (motor.grounded) motor.vel.y = 2 + animalState.buckRequest * 2.5
      animalState.buckRequest = 0
    }
    // Bull buck: nose down, back legs kick up, then back. Horse: nose up on the way up a jump.
    s.buckT = Math.max(0, s.buckT - dt)
    const buck = s.buckT > 0 ? -Math.sin((1 - s.buckT / 0.8) * Math.PI * 2) * 0.45 : 0
    animalState.buck = buck
    const pitch = id === 'bull' ? buck : id === 'horse' ? (!motor.grounded ? THREE.MathUtils.clamp(motor.vel.y * 0.06, -0.3, 0.35) : 0) + rearPitch() : 0

    const flying = id === 'eagle' && motor.flying
    const turn = flying ? THREE.MathUtils.clamp(-(hv > 1 ? 1 : 0) * Math.atan2(Math.sin(s.facing - animalState.facing), Math.cos(s.facing - animalState.facing)) * 2, -0.7, 0.7) : 0
    const pos = tmp.dir.copy(motor.pos)
    if (motor.swimming && id === 'snake') pos.y = motor.waterLevel - 0.04
    animalView.update?.(dt, {
      id, rideKind: rideKind(), pos, facing: animalState.facing, speed: hv, vy: motor.vel.y,
      grounded: motor.grounded, swimming: motor.swimming, low: motor.crouching, sensing: animalState.senseT > 0,
      sinceJump: motor.time - motor.jumpedAt,
      wings: !flying ? 'ground' : eagleFlight.diving ? 'dive' : eagleFlight.flapT > 0 ? 'flap' : 'glide',
      bank: turn, pitch: flying ? THREE.MathUtils.clamp(motor.vel.y * 0.04, -0.6, 0.4) : pitch,
    })

    // Riding: you sit in the saddle (your own character, in the driving pose).
    const g = group.current
    if (g) {
      g.visible = !!spec.ride
      if (spec.ride) {
        play(CLIP.drive, 0.3)
        mixer.update(dt)
        // Hips on the top of the animal's back (AnimalAvatar finds it from the model), a hand above it.
        const seat = animalView.saddle ? tmp.right.copy(animalView.saddle) : tmp.right.set(0, spec.ride === 'bull' ? 1.32 : 1.25, 0).add(motor.pos)
        if (animalView.saddle) seat.y += 0.04
        else seat.y += Math.max(0, -pitch) * 0.4
        g.rotation.set(-pitch * 0.6, animalState.facing, 0)
        g.position.copy(seat)
        model.quaternion.identity()
        model.position.set(0, 0, 0)
        if (pelvis) {
          g.updateMatrixWorld(true)
          g.position.add(seat.sub(pelvis.getWorldPosition(tmp.fwd)))
        }
        g.rotation.x = 0
        // Astride, not in a car seat: thighs down the animal's sides instead of out in front.
        g.updateMatrixWorld(true)
        aimBones(g, thighs, STRADDLE_THIGHS)
        aimBones(g, calves, STRADDLE_CALVES)
        fx.update(dt)
      }
    }
    if (flying) return 'flying'
    if (motor.swimming) return 'swimming'
    if (!motor.grounded && motor.airTime > 0.12) return motor.vel.y > 0 ? 'jumping' : 'falling'
    if (motor.crouching) return 'crouching'
    return hv < 0.25 ? 'idle' : hv < 2.6 ? 'walking' : hv < 7 ? 'jogging' : 'sprinting'
  }

  /** On the rock: the idle clip with arms and legs bent onto the holds, and a camera out from the wall. */
  const climbFrame = (dt: number, active: boolean) => {
    const s = st.current
    const b = climber.body
    play(CLIP.idle, 0.2)
    mixer.update(dt)
    const g = group.current
    if (g) {
      g.visible = true
      s.facing = b.facing
      g.rotation.set(0, b.facing, 0)
      model.quaternion.identity()
      model.position.set(0, 0, 0)
      pivot.current?.rotation.set(0, 0, 0)
      g.position.copy(b.pelvis)
      if (pelvis) {
        g.updateMatrixWorld(true)
        g.position.add(tmp.dir.copy(b.pelvis).sub(pelvis.getWorldPosition(tmp.fwd)))
      }
      s.visualY = motor.pos.y
      g.updateMatrixWorld(true)
      flyPose.update(dt, { flying: false, local: tmp.dir.set(0, 0, 0), yawRate: 0 })
      bouncePose.update(dt, { tuck: 0, open: 0, wobble: 0 })
      climbPose.update(dt, { on: b.onWall, targets: { armL: b.handL, armR: b.handR, legL: b.footL, legR: b.footR }, out: b.out, grip: { l: b.gripL, r: b.gripR }, footOn: { l: b.footOnL, r: b.footOnR } })
      fx.update(dt)
      if (handBone) handBone.getWorldPosition(playerRequests.hand)
    }
    if (active) {
      // Out from the wall, a little to the side and below, looking up the route.
      if (!s.wasClimbing) {
        s.camDistBeforeClimb = s.camDist
        s.camYaw = Math.atan2(b.out.x, b.out.z) + 0.35
        s.camPitch = 0.12
        s.camDist = 6.5
      }
      // Over the top: swing slowly round behind the climber to look out over the valley.
      if (climber.phase === 'topout') {
        const want = Math.atan2(b.out.x, b.out.z) + Math.PI * 0.78
        s.camYaw += Math.atan2(Math.sin(want - s.camYaw), Math.cos(want - s.camYaw)) * (1 - Math.exp(-dt * 1.6))
        s.camPitch += (-0.3 - s.camPitch) * (1 - Math.exp(-dt * 1.6))
        s.camDist += (9 - s.camDist) * (1 - Math.exp(-dt * 1.6))
      }
      const target = tmp.dir.copy(b.pelvis)
      target.y += 1.0
      if (s.snapCamera) s.camTarget.copy(target)
      else s.camTarget.lerp(target, 1 - Math.exp(-dt * 8))
      // Never round the back of the bluff: the camera stays on the open side of the face.
      const base = Math.atan2(b.out.x, b.out.z)
      if (climber.phase !== 'topout') s.camYaw = base + THREE.MathUtils.clamp(Math.atan2(Math.sin(s.camYaw - base), Math.cos(s.camYaw - base)), -1.2, 1.2)
      const cp = Math.cos(s.camPitch)
      const oy = s.camYaw + playerCamera.orbit
      const off = new THREE.Vector3(Math.sin(oy) * cp, -Math.sin(s.camPitch), Math.cos(oy) * cp)
      const want = s.camTarget.clone().addScaledVector(off, s.camDist)
      const ground = sampleHeight(hm, want.x, want.z) + 0.8
      if (want.y < ground) want.y = ground
      if (s.snapCamera) s.camPos.copy(want)
      else s.camPos.lerp(want, 1 - Math.exp(-dt * 10))
      camera.position.copy(s.camPos)
      // The shared juice kit's camera shake (src/games/fx.ts): jitter, then die away fast.
      if (playerRequests.shake > 0.002) {
        const k = playerRequests.shake
        camera.position.x += (Math.random() * 2 - 1) * k
        camera.position.y += (Math.random() * 2 - 1) * k
        camera.position.z += (Math.random() * 2 - 1) * k
        playerRequests.shake = k * Math.exp(-dt * 16)
      } else playerRequests.shake = 0
      camera.lookAt(s.camTarget)
      s.snapCamera = false
    }
    s.wasClimbing = true
    s.hudTimer += dt
    if (s.hudTimer > 0.15) {
      s.hudTimer = 0
      const w = world()
      if (w.status !== 'climbing' || w.flying) useWorld.setState({ status: 'climbing', flying: false })
      if (w.prompt) useWorld.setState({ prompt: '' })
    }
  }

  /** On the creek stones (src/games/creek/crosser.ts): the body tipped about the feet, arms out, and the camera over the right shoulder. */
  const creekFrame = (dt: number, active: boolean, lookX: number) => {
    const s = st.current
    const cs = crosser.state
    if (!cs) return
    const b = cs.body
    // Clips: idle (crouched if held), the hop, falling, under and bobbing up, swimming back, hauling out.
    if (b.swim) play(cs.phase === 'swim' && cs.swimDur > 0.7 ? CLIP.swimMove : CLIP.swimIdle, cs.phase === 'under' ? 0.1 : 0.25)
    else if (cs.phase === 'hop') play(cs.phaseT < 0.12 ? CLIP.jumpStart : CLIP.jumpLoop, 0.08, 1.6)
    else if (cs.phase === 'topple' || cs.phase === 'boing') play(CLIP.jumpLoop, 0.15)
    else if (cs.phase === 'climb') play(CLIP.climbOut, 0.12, 0.7)
    else if (crosser.input.crouch && cs.phase === 'stand') play(CLIP.crouchIdle, 0.2)
    else play(CLIP.idle, 0.2)
    mixer.update(dt)
    // The climb-out clip carries its own root motion: the crossing already moves the body.
    if (rootBone && cs.phase === 'climb') rootBone.position.copy(rootRest)
    const g = group.current
    if (g) {
      g.visible = true
      s.facing = b.facing
      // Tip about the feet: + leans to the character's right.
      const k = cs.phase === 'topple' ? Math.min(1, cs.phaseT / 0.55) : 0
      // Shaking off like a wet dog: quick twists either way, dying out.
      const shakeK = cs.phase === 'shake' ? Math.max(0, 1 - cs.phaseT / 0.8) : 0
      const twist = Math.sin(cs.phaseT * 34) * 0.45 * shakeK
      const roll = cs.phase === 'topple' ? b.lean * (0.45 + k * k * 1.15) : cs.phase === 'shake' ? Math.sin(cs.phaseT * 34 + 1) * 0.08 * shakeK : b.lean * 0.42 + b.tilt
      g.rotation.set(0, b.facing + twist, 0, 'YXZ')
      g.rotation.z = roll
      model.quaternion.identity()
      model.position.set(0, 0, 0)
      // Little Splasher's spring: a whole somersault back onto the rock.
      const flip = cs.phase === 'boing' ? -Math.PI * 2 * smoothstep(0.1, 0.85, cs.phaseT / 0.75) : 0
      pivot.current?.rotation.set(cs.phase === 'topple' && Math.abs(b.lean) < 0.5 ? k * 1.2 : flip, 0, 0)
      g.position.set(b.x, b.y, b.z)
      s.visualY = b.y
      g.updateMatrixWorld(true)
      flyPose.update(dt, { flying: false, local: tmp.dir.set(0, 0, 0), yawRate: 0 })
      bouncePose.update(dt, { tuck: 0, open: 0, wobble: 0 })
      const balancing = b.swim || cs.phase === 'climb' ? 0 : 1
      balancePose.update(dt, { on: balancing, lean: b.lean, windmill: cs.phase === 'topple' ? 1 : b.windmill, air: cs.phase === 'hop' || cs.phase === 'boing' ? 1 : 0, time: cs.t })
      fx.update(dt)
      if (handBone) handBone.getWorldPosition(playerRequests.hand)
    }
    if (active) {
      // Over the right shoulder, looking past you at the stone you'd hop to.
      const fx2 = Math.sin(b.facing), fz2 = Math.cos(b.facing)
      const rx = -fz2, rz = fx2
      s.crossOrbit = THREE.MathUtils.clamp(s.crossOrbit - lookX, -1.1, 1.1) * Math.exp(-dt * 1.5)
      const o = s.crossOrbit
      const bx = -fx2 * Math.cos(o) - rx * Math.sin(o), bz = -fz2 * Math.cos(o) - rz * Math.sin(o)
      const inWater = b.swim || cs.phase === 'topple' || cs.phase === 'climb' || cs.phase === 'boing'
      const back = inWater ? 2.4 : 3.0, up = inWater ? 1.25 : 1.8
      const want = tmp.dir.set(b.x + bx * back + rx * 0.75, (inWater ? cs.course.water : b.y) + up, b.z + bz * back + rz * 0.75)
      const ground = sampleHeight(hm, want.x, want.z) + 0.5
      if (want.y < ground) want.y = ground
      if (s.snapCamera || !s.wasCrossing) s.camPos.copy(want)
      else s.camPos.lerp(want, 1 - Math.exp(-dt * 6))
      const aimed = crosser.aimed >= 0 ? cs.course.stones[crosser.aimed] : null
      // In the water, watch yourself splash about; on the stones, look ahead.
      const ahead = inWater ? 1.2 : 3.6
      const look = tmp.fwd.set(b.x + fx2 * ahead, (inWater ? cs.course.water + 0.1 : b.y + 0.5), b.z + fz2 * ahead)
      if (aimed) look.lerp(tmp.right.set(aimed.x, aimed.y + 0.4, aimed.z), 0.45)
      if (s.snapCamera || !s.wasCrossing) s.camTarget.copy(look)
      else s.camTarget.lerp(look, 1 - Math.exp(-dt * 7))
      camera.position.copy(s.camPos)
      if (playerRequests.shake > 0.002) {
        const k2 = playerRequests.shake
        camera.position.x += (Math.random() * 2 - 1) * k2
        camera.position.y += (Math.random() * 2 - 1) * k2
        camera.position.z += (Math.random() * 2 - 1) * k2
        playerRequests.shake = k2 * Math.exp(-dt * 16)
      } else playerRequests.shake = 0
      camera.lookAt(s.camTarget)
      // The view rolls a little with your lean, so you feel the wobble.
      if (!inWater) camera.rotateZ(-b.lean * 0.05)
      // Keep the ordinary camera behind you for when you step off.
      s.camYaw = b.facing + Math.PI
      s.snapCamera = false
    }
    s.wasCrossing = true
    s.hudTimer += dt
    if (s.hudTimer > 0.15) {
      s.hudTimer = 0
      const w = world()
      const status = b.swim ? 'swimming' : 'balancing'
      if (w.flying || w.status !== status) useWorld.setState({ flying: false, status })
      if (w.prompt) useWorld.setState({ prompt: '' })
    }
  }

  useFrame((_, rawDt) => {
    // Trees and rocks only have colliders near the character and whatever it's driving.
    const drivingAt = garage.driving?.pos
    staticWorld.streamAround(drivingAt ? [motor.pos, drivingAt] : [motor.pos])
    // A perfect let-go off the swing slows everything for a moment (src/games/swing/rider.ts).
    const dt = Math.min(rawDt, 1 / 20) * swingTimeScale(Math.min(rawDt, 1 / 20))
    const s = st.current
    const inp = frameInput
    const active = world().mode === 'walk'
    /** Not on foot this frame (the mole, the drone, a vehicle): the character's effects stand down. */
    const juiceOff = () => charJuice.update({ dt, motor, hm, human: false, hv: 0, yawRate: 0, sprint: false }, squash.current, camera)

    // Being the mole: MoleView has the controls and the camera; the character waits, hidden, over the mole.
    if (group.current) group.current.visible = !mole.active
    if (mole.active && mole.sim) {
      // B / d-pad down as the mole: climb out and open the picker (not during the Worm Hunt).
      const run = activeRun()
      if (active && inp.actions.has('animalPicker') && !(run && run.phase !== 'done')) {
        openPicker() // lit on the mole entry: picking it again digs straight back in
        leaveMole()
        juiceOff()
        return
      }
      motor.pos.set(mole.sim.x, mole.sim.ground(), mole.sim.z)
      s.camYaw = mole.camYaw
      s.snapCamera = true
      juiceOff()
      return
    }

    // ---- Camera-relative movement intent ----
    // While piloting, look and zoom belong to the drone camera.
    if (active && !pilot.active) {
      // A game asked for a view once (Garden Guard looks across its bed at Go).
      if (playerRequests.view) {
        s.camYaw = playerRequests.view.yaw
        s.camPitch = playerRequests.view.pitch
        playerRequests.view = null
      }
      // A zoomed scope (ScopeView) turns slower, so aiming stays steady.
      // On a controller, an assisting scope also slows the look over a target.
      scopeState.steadyHeld = inp.steady
      const lookScale = 1 / scopeState.zoom * (inp.gamepad && scopeState.slow ? 0.45 : 1)
      s.camYaw -= inp.lookX * lookScale
      // Up to ~20° below the head: further and the camera ends up in the ground looking up.
      s.camPitch = THREE.MathUtils.clamp(s.camPitch - inp.lookY * lookScale, -1.35, 0.35)
      // LB / RB switch tabs on a start card, and aiming a tool that tilts (rocks) borrows the wheel / bumpers: don't zoom then.
      if (!useActivityHud.getState().briefing && !(aimState.tool?.tilt && aimState.aiming)) s.camDist = THREE.MathUtils.clamp(s.camDist * Math.pow(1.15, inp.zoom), 1.6, 18)
    }
    tmp.fwd.set(-Math.sin(s.camYaw), 0, -Math.cos(s.camYaw))
    tmp.right.set(Math.cos(s.camYaw), 0, -Math.sin(s.camYaw))
    const mx = active ? inp.moveX : 0
    const my = active ? inp.moveY : 0
    const a = active ? new Set<string>(inp.actions) : new Set<string>()

    // ---- Flying the drone: stand at the pad watching it. No moving, no E, no camera: the drone
    // takes all of that (src/games/drone/Drone.tsx), and E is its climb key. ----
    if (pilot.active && pilot.sim) {
      if (animalState.id) becomeHuman()
      play(CLIP.idle, 0.3)
      mixer.update(dt)
      const g = group.current
      if (g) {
        s.facing = Math.atan2(pilot.sim.pos.x - motor.pos.x, pilot.sim.pos.z - motor.pos.z)
        g.rotation.set(0, s.facing, 0)
        g.position.copy(motor.pos)
        pivot.current?.rotation.set(0, 0, 0)
      }
      s.camYaw = faceAway(s.facing)
      s.snapCamera = true
      if (world().prompt) useWorld.setState({ prompt: '' })
      juiceOff()
      return
    }
    // ---- On the bluff (src/games/climbing/climber.ts): the climber has the body, the hands and the camera ----
    if (climber.on) {
      if (animalState.id) becomeHuman()
      tickClimber(dt, active ? {
        x: mx, y: my, left: a.has('climbLeft'), right: a.has('climbRight'), reach: a.has('jump'),
        chalk: a.has('toggleCrouch'), letGo: inp.letGo,
      } : NO_CLIMB_INPUT)
      climbFrame(dt, active)
      return
    }
    if (s.wasClimbing) {
      s.wasClimbing = false
      s.camDist = s.camDistBeforeClimb
      if (climber.phase === 'topout') {
        // Stood up on top: turn round to the view, and keep the camera looking out over the valley.
        s.facing = climber.body.facing + Math.PI
        playerRequests.face = s.facing
      } else {
        s.camYaw = climber.body.facing + Math.PI
        s.facing = climber.body.facing
      }
    }
    // ---- On the creek stones (src/games/creek): balance, hops and the camera belong to the crossing ----
    if (crosser.on) {
      if (animalState.id) becomeHuman()
      const back = active && inp.moveY < -0.6
      const turn = back && !s.crossBack
      s.crossBack = back
      tickCrosser(dt, active ? {
        lean: (inp.leanR ? 1 : 0) - (inp.leanL ? 1 : 0), crouch: inp.low, hop: a.has('jump'), long: inp.sprint, side: mx, turn,
      } : NO_CROSS_INPUT)
      creekFrame(dt, active, active ? inp.lookX : 0)
      return
    }
    if (s.wasCrossing) {
      s.wasCrossing = false
      s.crossOrbit = 0
      s.snapCamera = true
    }
    // ---- Tree swing (src/games/swing/rider.ts): E gets off; jump flips, it never starts flying ----
    let swingGetOff = false
    if (swingRider.seated || swingRider.inFlight) {
      a.delete('toggleFly')
      a.delete('toggleCrouch') // C / B drag your feet here
      swingGetOff = a.delete('interact') && swingRider.seated
    }
    // X on a start card changes its option row (Easy / Pro), it doesn't crouch.
    if (useActivityHud.getState().briefing) a.delete('toggleCrouch')
    // The drone and the swing are for you, not an animal.
    if (animalState.id && swingRider.seated) becomeHuman()
    // ---- Animals: the picker (B / d-pad down) and turning back (F / pad Y) ----
    const picking = world().animalPicker !== null
    // A running game owns your body: no switching until it ends (R quits it).
    const game = activeRun()
    const inGame = !!game && game.phase !== 'done'
    // D-pad down still means "down" while flying on a controller.
    // D-pad down is also "harder level" on a start card, and you can't change on the swing.
    if (a.has('animalPicker') && !inGame && !garage.driving && !(motor.flying && inp.gamepad) && !useActivityHud.getState().briefing && !swingRider.seated && !swingRider.inFlight) {
      if (picking) closePicker()
      else openPicker()
    } else if (picking) {
      const stick = Math.abs(mx) > 0.5 ? Math.sign(mx) : 0
      if (stick && stick !== s.pickerStick) movePicker(stick)
      s.pickerStick = stick
      if (inp.gamepad) {
        // The d-pad's left / right (its emote buttons) step through the list.
        if (a.has('emote2')) movePicker(-1)
        if (a.has('emote3')) movePicker(1)
      } else for (let i = 1; i <= 8; i++) if (a.has(`emote${i}`)) pickEntry(i - 1)
      if (a.has('jump') || a.has('interact')) pickEntry(world().animalPicker ?? 0)
      else if (a.has('seatDrop') || a.has('reset')) closePicker()
    }
    // The picker has the buttons this frame.
    if (picking) a.clear()
    if (animalState.id) {
      // F / pad Y: back to being you. A quick double jump (flapping, pouncing) never does.
      if (a.has('toggleFly') && !a.has('doubleTap') && !inGame) {
        becomeHuman()
        // Pad Y is also E: without this the same press climbs straight back on.
        a.delete('interact')
      }
      a.delete('toggleFly')
      // Q / pad B: sense.
      if (a.has('seatDrop')) {
        animalState.senseT = 4
        if (animalState.id) emitGameEvent('animal:sense', { id: animalState.id })
        a.delete('seatDrop')
      }
      for (const act of a) if (act.startsWith('emote')) a.delete(act)
    }
    if (animalState.id && a.has('interact')) {
      // As an animal: a game's start ring first, otherwise E gets off a ridden animal.
      const it = nearestInteractable(motor.pos.x, motor.pos.z)
      if (it) it.item.use()
      else if (animalState.ride && !inGame) becomeHuman()
      a.delete('interact')
    }
    if (!animalState.id && a.has('interact') && !garage.driving && !motor.flying) {
      // Next to a horse or the bull: climb on (vehicles and start rings come first, below).
      const v = vehicleWithinReach(motor.pos.x, motor.pos.z, motor.pos.y)
      const ride = v || nearestInteractable(motor.pos.x, motor.pos.z) ? null : rideableNear(motor.pos.x, motor.pos.z)
      if (ride) {
        becomeAnimal(rideAnimalFor(ride.kind), ride)
        a.delete('interact')
        a.delete('toggleFly')
      }
    }

    // ---- A race: no flying, and it can put you straight into the vehicle you race (src/games/race/) ----
    if (playerRequests.noFly) {
      a.delete('toggleFly')
      motor.flying = false
    }
    if (playerRequests.exit) {
      playerRequests.exit = false
      if (garage.driving) exit(garage.driving)
    }
    if (playerRequests.enter) {
      const v = playerRequests.enter
      playerRequests.enter = null
      if (garage.driving !== v) {
        if (garage.driving) exit(garage.driving)
        enter(v)
      }
      a.delete('interact')
    }

    // ---- Vehicles: get in / out (E, gamepad Y) ----
    if (a.has('interact')) {
      if (garage.driving) {
        exit(garage.driving)
        a.delete('toggleFly')
      } else if (!motor.flying) {
        // Sunk or rolled over: have it towed out (from the bank, or swimming next to it).
        // Otherwise climb in, even swimming: you can swim out to one in the pond.
        const stuck = strandedNear(motor.pos.x, motor.pos.z)
        const v = vehicleWithinReach(motor.pos.x, motor.pos.z, motor.pos.y)
        if (stuck && (!v || isStranded(v))) { stuck.recover(); a.delete('toggleFly') }
        else if (v) { enter(v); a.delete('toggleFly') }
        else {
          // Anything else you can use here: a mini game's start spot, the swing... (src/games/interact.ts)
          const it = nearestInteractable(motor.pos.x, motor.pos.z)
          if (it) { it.item.use(); a.delete('toggleFly') }
        }
      }
    }
    const driving = garage.driving
    if (driving) {
      // Sitting in the vehicle: the vehicle drives, the camera follows it (Vehicles.tsx).
      play(CLIP.drive, 0.3)
      mixer.update(dt)
      const g = group.current
      if (g) {
        const seat = driving.toWorld(driving.spec.seat)
        g.quaternion.copy(driving.quat)
        g.position.copy(seat)
        model.quaternion.identity()
        model.position.set(0, 0, 0)
        // Put the hips on the seat, whatever height the clip sits at.
        if (pelvis) {
          g.updateMatrixWorld(true)
          const hip = pelvis.getWorldPosition(tmp.dir)
          // Small drivers sit up until their eyes reach spec.eye (a booster cushion), so they see out.
          const eye = driving.spec.eye
          if (eye !== undefined && headBone) {
            const up = tmp.up.set(0, 1, 0).applyQuaternion(driving.quat)
            const headAbove = headBone.getWorldPosition(tmp.side).sub(hip).dot(up) + 0.06
            const lift = eye - (driving.spec.seat[1] + headAbove)
            if (lift > 0) seat.addScaledVector(up, Math.min(lift, 0.3))
          }
          g.position.add(seat.sub(hip))
          if (headBone && TEST_MODE) {
            g.updateMatrixWorld(true)
            const h = headBone.getWorldPosition(tmp.side)
            h.sub(driving.toWorld([0, 0, 0])).applyQuaternion(tmp.q.copy(driving.quat).invert())
            s.driverHead = [h.x, h.y + 0.2, h.z]
          }
        }
        motor.pos.copy(driving.toWorld([0, 0, 0]))
      }
      fx.update(dt)
      s.hudTimer += dt
      if (s.hudTimer > 0.15) {
        s.hudTimer = 0
        if (world().status !== 'driving') useWorld.setState({ status: 'driving', flying: false })
      }
      juiceOff()
      return
    }
    if (a.has('toggleWalk')) motor.walkMode = !motor.walkMode
    // On a trampoline, quick double jumps are pumping, not "start flying" (F still flies).
    const trampolineDist = Math.min(...TRAMPOLINES.map((t) => Math.hypot(motor.pos.x - t.x, motor.pos.z - t.z) - t.radius))
    const nearTrampoline = trampolineDist < 2
    if (a.has('doubleTap') && (motor.bouncing || nearTrampoline)) a.delete('toggleFly')
    // C while bouncing: stop on the next landing.
    if (a.has('toggleCrouch') && motor.bouncing) {
      motor.stopBounce = true
      a.delete('toggleCrouch')
    }
    if (a.has('toggleCrouch') && !motor.flying && !motor.swimming) motor.crouching = !motor.crouching
    for (const act of a) {
      const n = act.match(/^emote(\d)$/)
      if (n) s.emote = EMOTES[Number(n[1]) - 1] ?? ''
    }

    // A game can hold the player still for a moment (src/games/playerApi.ts).
    if (playerRequests.freeze > 0) playerRequests.freeze = Math.max(0, playerRequests.freeze - dt)
    const frozen = playerRequests.freeze > 0 || picking

    // ---- Trampoline tricks: before the motor, so it knows how the next landing will go ----
    const level = assistLevel()
    motor.pumpWindow = ASSIST[level].pumpWindow
    const inAir = motor.bouncing && !motor.grounded
    // Sky stars needs steering in the air, so the stick moves you there instead of twisting.
    const steerInAir = skyStars.list.length > 0
    if (!inp.up) s.pumpHold = false
    if (inAir) {
      // Jump on the way up starts a somersault (pull back for a back flip); Q / B lands you sitting.
      if (a.has('seatDrop') && !heldTool()) startSeatDrop(s.air)
      if (a.has('jump') && canStartFlip(s.air, motor.vel.y, motor.bounceSpeed, motor.time - motor.lastBounceAt, motor.lastPumped)) startFlip(s.air, my < -0.3 ? -1 : 1, motor.vel.y)
      // A press on the way down is a pump for the next bounce, not a tuck: holding it
      // used to keep spinning you past upright (playtest: landings ~43 deg over).
      if (a.has('jump') && motor.vel.y < 0) s.pumpHold = true
      stepTrick(s.air, dt, { tuck: active && inp.up && !s.pumpHold, twist: !steerInAir && Math.abs(mx) > 0.5 ? Math.sign(mx) : 0 }, level)
      motor.landing = landingBounce(gradeLanding(s.air, level).grade)
    }
    // In the air on the mat, sideways on the stick twists instead of drifting.
    const sideways = inAir && !steerInAir ? 0 : mx
    if (!swingRider.seated) motor.step(dt, {
      wishX: frozen || playerRequests.planted ? 0 : tmp.fwd.x * my + tmp.right.x * sideways,
      wishZ: frozen || playerRequests.planted ? 0 : tmp.fwd.z * my + tmp.right.z * sideways,
      up: active && inp.up,
      // As an animal, Q / pad B is the sense: only the low verb's keys mean down (B used to slow the eagle).
      down: active && (animalState.id ? inp.low : inp.down),
      sprint: active && (inp.sprint || playerRequests.autoSprint),
      jump: !frozen && !playerRequests.planted && a.has('jump') && !swingRider.inFlight,
      toggleFly: !playerRequests.planted && a.has('toggleFly'),
      analog: inp.gamepad,
    })
    if (motor.flying || (motor.grounded === false && motor.airTime > 0.2)) motor.crouching = false
    tickSwing(dt, active ? {
      pump: a.has('swingPump'), release: a.has('swingRelease'), drag: inp.down, jump: a.has('jump'), tuck: inp.up,
      // A stick flick pumps on a controller (WASD would pump by accident).
      back: my < -0.3, stick: inp.gamepad ? Math.hypot(mx, my) : 0, getOff: swingGetOff,
    } : NO_SWING_INPUT)
    const onSwing = swingRider.seated || swingRider.inFlight

    // ---- Tools: aim and fire (src/games/aim.ts) ----
    const tool = heldTool()
    if (tool && active && !motor.flying && !motor.swimming && !frozen && !onSwing && !animalState.id) {
      const look = camera.getWorldDirection(new THREE.Vector3())
      const hand = new THREE.Vector3(motor.pos.x, motor.pos.y + 1.55, motor.pos.z).addScaledVector(tmp.right, 0.25)
      const fired = updateAim(dt, { aim: inp.aim, fireHeld: inp.fireHeld, firePressed: a.has('fire') }, hand, look, camera.position)
      if (fired) { s.action = fired; s.actionT = 0; s.actionRate = 1; s.actionFrom = 0; s.current = '' }
    } else if (aimState.aiming || aimState.path.length) {
      aimState.aiming = aimState.charging = false
      aimState.path.length = 0
    }
    const pose = playerRequests.pose
    playerRequests.pose = ''
    if (playerRequests.clip) {
      s.action = playerRequests.clip
      s.actionT = 0
      s.actionRate = playerRequests.clipRate
      s.actionFrom = playerRequests.clipFrom
      s.current = ''
      playerRequests.clip = ''
      playerRequests.clipRate = 1
      playerRequests.clipFrom = 0
    }
    const aimingNow = !!tool && (aimState.aiming || aimState.charging)

    // ---- Trampoline: landings, height, sound ----
    if (trampolineFx.count !== s.seenBounces) {
      // Just bounced: how did the trick land?
      s.seenBounces = trampolineFx.count
      const id = trampolineFx.id
      const landed = landTrick(s.air, level)
      if (landed.flips > 0 && landed.grade !== 'flop') {
        for (let i = 0; i < landed.flips; i++) emitGameEvent('trampoline:flip', { id, dir: landed.dir as 1 | -1 })
        s.flips += landed.flips
      }
      emitGameEvent('trampoline:trick', { id, ...landed, height: s.bounceHeight })
      s.lastTrick = { name: landed.name, grade: landed.grade, points: landed.points }
      if (landed.name || landed.grade !== 'clean') {
        // A flop doesn't count as the trick, so don't name it: just say so.
        s.trickText = landed.grade === 'flop' ? 'Flop! · land upright to count it'
          : landed.name ? `${landed.name}${landed.grade === 'clean' ? '!' : ' · wobbly'}` : 'Wobbly!'
        s.trickAt = motor.time
      }
      if (landed.grade === 'flop') {
        s.flopT = 0.45
        sfx.thunk(0.5)
      } else if (landed.grade === 'wobbly') s.wobbleT = 0.7
      s.air = newAir()
      boing(trampolineFx.impact)
      emitGameEvent('trampoline:bounce', { id, speed: motor.bounceSpeed, impact: trampolineFx.impact, pumpLead: motor.lastPumpLead })
    }
    if (motor.bouncing && s.air.dir !== 0) airTrail(motor.pos.x, motor.pos.y + 0.9, motor.pos.z, s.air.tucked, dt)
    if (!motor.bouncing && (s.air.dir !== 0 || s.air.seat || s.air.twist > 0)) s.air = newAir()
    s.flopT = Math.max(0, s.flopT - dt)
    s.wobbleT = Math.max(0, s.wobbleT - dt)
    if (motor.bouncing) {
      const t = TRAMPOLINES.find((t) => t.id === trampolineFx.id)
      if (t) {
        const h = motor.pos.y - matTop(hm, t)
        if (motor.time - motor.lastBounceAt < 0.05) s.bounceHeight = 0
        s.bounceHeight = Math.max(s.bounceHeight, h)
        s.bestBounce = Math.max(s.bestBounce, s.bounceHeight)
      }
    }

    let status: PlayerStatus
    // For the character's effects: on foot as the human this frame, ground speed and turn rate.
    let juiceHuman = false, juiceHv = 0, juiceYaw = 0
    const asAnimal = animalState.id ? ANIMALS[animalState.id] : null
    if (asAnimal) {
      status = animalFrame(dt, asAnimal.id)
    } else {
      if (group.current) group.current.visible = true
      // Back to you: the next animal runs its setup again (facing, camera) and the camera comes back in.
      if (s.camFor) {
        s.camFor = ''
        s.camDist = s.humanCamDist
        s.animalAir = false
      }
      // ---- Animation ----
      const hv = Math.hypot(motor.actualVel.x, motor.actualVel.z)
      const moving = Math.hypot(mx, my) > 0.05
      if (s.emote && (moving || a.has('jump') || motor.flying || motor.swimming || !motor.grounded)) s.emote = ''
      // One-shot action clips (a throw, a swing) play over everything on the ground.
      if (s.action) {
        s.actionT += dt
        const len = ((actions.get(s.action)?.getClip().duration ?? 0.8) - s.actionFrom) / s.actionRate
        if (s.actionT > len || motor.swimming || motor.flying) s.action = ''
      }
      if (swingRider.seated) {
        play(CLIP.sit, 0.15)
        status = 'swinging'
      } else if (pose && motor.grounded && !motor.swimming && !motor.flying) {
        play(pose, 0.2)
        status = 'idle'
      } else if (s.action && !motor.swimming && !motor.flying) {
        play(s.action, 0.08, s.actionRate, s.actionFrom)
        status = 'emote'
      } else if (aimingNow && motor.grounded && tool?.clip?.aim && hv < 2.6) {
        play(tool.clip.aim, 0.15)
        status = 'idle'
      } else if (s.emote) {
        play(s.emote, 0.25)
        status = 'emote'
      } else if (motor.flying) {
        play(CLIP.jumpLoop, 0.3, 0.5)
        status = 'flying'
      } else if (motor.swimming) {
        if (hv > 0.35) play(CLIP.swimMove, 0.3, THREE.MathUtils.clamp(hv / NOMINAL[CLIP.swimMove]!, 0.6, 1.8))
        else play(CLIP.swimIdle, 0.4)
        status = 'swimming'
      } else if (s.air.seat || s.flopT > 0) {
        play(CLIP.sit, 0.08) // seat drop, or sat down hard after a flop
        status = motor.vel.y > 0 ? 'jumping' : 'falling'
      } else if (motor.bouncing && !motor.grounded) {
        play(CLIP.jumpLoop, 0.15)
        status = motor.vel.y > 0 ? 'jumping' : 'falling'
      } else if (swingRider.inFlight || (!motor.grounded && motor.airTime > 0.12)) {
        const sinceJump = motor.time - motor.jumpedAt
        if (sinceJump < 0.3) play(CLIP.jumpStart, 0.08, 1.6)
        else play(CLIP.jumpLoop, 0.25)
        status = motor.vel.y > 0 ? 'jumping' : 'falling'
      } else if (motor.sinceLanding < 0.22 && hv < 2) {
        play(CLIP.land, 0.06, 1.5)
        status = 'idle'
      } else if (motor.crouching) {
        if (hv > 0.2) play(CLIP.crouchMove, 0.2, THREE.MathUtils.clamp(hv / NOMINAL[CLIP.crouchMove]!, 0.5, 1.6))
        else play(CLIP.crouchIdle, 0.25)
        status = 'crouching'
      } else if (hv < 0.25) {
        play(CLIP.idle, 0.25)
        status = motor.waterDepth > 0.45 ? 'wading' : 'idle'
      } else {
        const clip = hv < 2.6 ? CLIP.walk : hv < 5.5 ? CLIP.jog : CLIP.sprint
        play(clip, 0.2, THREE.MathUtils.clamp(hv / NOMINAL[clip]!, 0.55, 1.6))
        status = motor.waterDepth > 0.45 ? 'wading' : clip === CLIP.walk ? 'walking' : clip === CLIP.jog ? 'jogging' : 'sprinting'
      }
      mixer.update(dt)

      // ---- Place the model ----
      const g = group.current
      if (g && swingRider.seated) {
        // On the seat: facing forward along the launch line, tilted with the ropes and leaning into the swing.
        const { theta, omega } = swingRider.state
        const lean = theta + THREE.MathUtils.clamp(omega * 0.1, -0.25, 0.25)
        s.facing = Math.atan2(SWING_LAUNCH.x, SWING_LAUNCH.z)
        tmp.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.facing)
        const up = tmp.fwd.set(-SWING_LAUNCH.x * Math.sin(lean), Math.cos(lean), -SWING_LAUNCH.z * Math.sin(lean))
        g.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, up).multiply(tmp.q)
        model.quaternion.identity()
        model.position.set(0, 0, 0)
        pivot.current?.rotation.set(0, 0, 0)
        const seat = seatAt(hm, theta)
        const seatV = new THREE.Vector3(seat.x, seat.y + 0.06, seat.z)
        g.position.copy(seatV)
        if (pelvis) {
          g.updateMatrixWorld(true)
          g.position.add(seatV.sub(pelvis.getWorldPosition(tmp.dir)))
        }
        s.visualY = motor.pos.y
        flyPose.update(dt, { flying: false, local: tmp.dir.set(0, 0, 0), yawRate: 0 })
        bouncePose.update(dt, { tuck: 0, open: 0, wobble: 0 })
        swingPose.update(dt, { seated: 1, kick: THREE.MathUtils.clamp(omega * 1.2, -1, 1) })
        fx.update(dt)
      } else if (g) {
        // Face the direction of travel (or the camera direction while hovering/swimming in place).
        // Flying always faces where the camera looks, so strafing banks and backing up leans back.
        if (playerRequests.face !== null) s.facing = playerRequests.face
        else if (motor.flying || aimingNow || (s.action && tool)) s.facing = faceAway(s.camYaw)
        else if (hv > 0.3) s.facing = Math.atan2(motor.actualVel.x, motor.actualVel.z)
        playerRequests.face = null
        const cur = g.rotation.y
        let d = s.facing - cur
        d = Math.atan2(Math.sin(d), Math.cos(d))
        g.rotation.y = s.snapCamera ? s.facing : cur + d * (1 - Math.exp(-dt * (motor.flying ? 8 : 12)))
        const yawRate = dt > 0 ? Math.atan2(Math.sin(g.rotation.y - cur), Math.cos(g.rotation.y - cur)) / dt : 0
        juiceHuman = !swingRider.inFlight && !s.snapCamera
        juiceHv = hv
        juiceYaw = yawRate
        // Swimming: the swim clips lie flat at the rig origin, so lift the body to the surface.
        // Front crawl lies flat at the rig origin, so it rides at the surface; treading water sits deeper.
        const targetY = motor.swimming ? motor.waterLevel - (hv > 0.35 ? 0.02 : 0.15) : motor.pos.y
        s.visualY = s.snapCamera ? targetY : THREE.MathUtils.lerp(s.visualY, targetY, 1 - Math.exp(-dt * (motor.swimming ? 6 : 30)))
        if (!motor.swimming && Math.abs(s.visualY - motor.pos.y) > 0.6) s.visualY = motor.pos.y
        g.position.set(motor.pos.x, s.visualY, motor.pos.z)
        g.rotation.x = 0
        g.rotation.z = 0
        // Flying: Superman when going forward, plus poses for up, down and sideways (flyPose.ts).
        const lv = tmp.fwd.copy(motor.actualVel).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -g.rotation.y)
        g.updateMatrixWorld(true)
        flyPose.update(dt, { flying: motor.flying, local: lv, yawRate })
        // Somersault about the hips, twist about the body's long axis.
        const air = swingRider.inFlight ? swingRider.air : s.air
        // Just let go of the swing: start from the seat's tilt and height and ease upright, so the
        // body doesn't pop from sitting to standing in one frame.
        const sinceRelease = swingRider.time - swingRider.releasedAt
        const ease = sinceRelease < 0.6 ? Math.exp(-sinceRelease / 0.12) : 0
        pivot.current?.rotation.set(air.dir * air.spin - swingRider.releaseTheta * ease, air.twistDir * air.twist, 0)
        g.position.y -= 0.45 * ease
        const flipping = air.dir !== 0 && (motor.bouncing || swingRider.inFlight)
        bouncePose.update(dt, { tuck: flipping && air.tucked ? 1 : 0, open: flipping && !air.tucked ? 1 : 0, wobble: s.wobbleT > 0 ? 1 : 0 })
        fx.update(dt)
        if (handBone) handBone.getWorldPosition(playerRequests.hand)
        else playerRequests.hand.set(motor.pos.x + Math.cos(g.rotation.y) * -0.25, motor.pos.y + 1.2, motor.pos.z + Math.sin(g.rotation.y) * 0.25)
      }
      animalView.update?.(dt, null)
    }

    // ---- The character's game feel: dust, splashes, trails, squash, sounds (characterJuice.ts) ----
    charJuice.update({ dt, motor, hm, human: juiceHuman, hv: juiceHv, yawRate: juiceYaw, sprint: active && (inp.sprint || playerRequests.autoSprint) }, squash.current, camera)

    // ---- Third-person camera ----
    // Sitting down on the swing: a side-on view of the whole arc; back to your own zoom after.
    if (swingRider.seated && !s.wasOnSwing) {
      s.camDistBeforeSwing = s.camDist
      s.camYaw = SWING_CAM_YAW
      s.camPitch = -0.16
      s.camDist = 7
    } else if (!onSwing && s.wasOnSwing) s.camDist = s.camDistBeforeSwing
    s.wasOnSwing = onSwing
    if (active) {
      const beast = animalState.id ? ANIMALS[animalState.id] : null
      let headY = beast ? (motor.swimming ? Math.max(motor.pos.y, motor.waterLevel - 0.2) : motor.pos.y) + beast.eye
        : motor.swimming ? motor.waterLevel + 0.35 : motor.pos.y + (motor.crouching ? 1.1 : 1.55) * character.scale
      // Bouncing: follow only part of the way up, so the trampoline stays in the picture.
      const bouncingOn = motor.bouncing ? TRAMPOLINES.find((t) => t.id === trampolineFx.id) : undefined
      if (bouncingOn) {
        const mt = matTop(hm, bouncingOn)
        headY = mt + 1.55 + (motor.pos.y - mt) * 0.45
      }
      const target = tmp.dir.set(motor.pos.x, headY, motor.pos.z)
      if (swingRider.seated) {
        const r = restPoint()
        target.set(r.x + SWING_LAUNCH.x * SWING_CAM_AIM, seatAt(hm, 0).y - SWING.seatHeight + 1.7, r.z + SWING_LAUNCH.z * SWING_CAM_AIM)
      }
      // Aiming: look over the right shoulder, far enough out and up that the body doesn't hide
      // the shot or what it's aimed at.
      if (aimingNow) target.addScaledVector(tmp.right, 0.95).y += 0.22
      // A game showing something off (a caught fish): the camera orbits round to the front, a
      // little to the side, and closes in (blended by angle, so it swings round, never through you).
      const showcase = playerRequests.showcase
      playerRequests.showcase = null
      if (showcase) s.showAt.copy(showcase)
      s.showBlend = THREE.MathUtils.clamp(s.showBlend + (showcase ? dt : -dt) / 0.9, 0, 1)
      const sb = s.showBlend * s.showBlend * (3 - 2 * s.showBlend)
      if (sb > 0) target.lerp(s.showAt, sb)
      // A game framing the action (the bobber): look partway toward it from higher up.
      const focus = playerRequests.focus
      playerRequests.focus = null
      if (focus) { s.focusAt.copy(focus.at); s.focusPitch = focus.pitch; s.focusDist = focus.dist }
      s.focusBlend = THREE.MathUtils.clamp(s.focusBlend + (focus ? dt : -dt) / 0.8, 0, 1)
      const fb = s.focusBlend * s.focusBlend * (3 - 2 * s.focusBlend) * (1 - sb)
      if (fb > 0) target.lerp(s.focusAt, fb * 0.45)
      if (s.snapCamera) s.camTarget.copy(target)
      else s.camTarget.lerp(target, 1 - Math.exp(-dt * 14))
      // Spherical offset behind the character.
      // (A scope's held-aim sway rides on top of where you point: ScopeView.)
      const frontYaw = s.facing + 0.6
      let dy = (frontYaw - (s.camYaw + playerCamera.orbit)) % (Math.PI * 2)
      if (dy > Math.PI) dy -= Math.PI * 2
      if (dy < -Math.PI) dy += Math.PI * 2
      const pitch = THREE.MathUtils.lerp(THREE.MathUtils.lerp(s.camPitch, Math.min(s.camPitch, s.focusPitch), fb), -0.3, sb) + scopeState.swayPitch
      const cp = Math.cos(pitch)
      const oy = s.camYaw + playerCamera.orbit + dy * sb + scopeState.swayYaw
      const off = new THREE.Vector3(Math.sin(oy) * cp, -Math.sin(pitch), Math.cos(oy) * cp)
      let dist = bouncingOn ? Math.max(s.camDist, 7) : swingRider.inFlight ? Math.max(s.camDist, 6) : aimingNow ? Math.min(s.camDist, 2.8) : s.camDist
      if (fb > 0) dist = THREE.MathUtils.lerp(dist, Math.max(dist, s.focusDist), fb)
      if (sb > 0) dist = THREE.MathUtils.lerp(dist, 2.1, sb)
      // Pull the camera in front of objects (walls, trunks, rocks) between it and the character.
      // The terrain is handled below by lifting the camera instead: pulling in against a
      // hillside leaves it at the character's feet looking up.
      const ray = new rapier.Ray(s.camTarget, off)
      const T = rapier.ShapeType
      // (Not while bouncing: the ray would hit the trampoline and drop the camera onto the mat.)
      const hit = bouncingOn ? null : physics.castRay(ray, dist + 0.3, true, undefined, undefined, motor.collider, undefined, (c) => c.shapeType() !== T.HeightField)
      if (hit) dist = Math.max(0.6, hit.timeOfImpact - 0.3)
      const want = s.camTarget.clone().addScaledVector(off, dist)
      // Stay above the ground under the camera and halfway back to the character (hill crests).
      const mid = s.camTarget.clone().lerp(want, 0.5)
      const ground = Math.max(sampleHeight(hm, want.x, want.z) + 0.6, sampleHeight(hm, mid.x, mid.z) + 0.4)
      if (want.y < ground) want.y = ground
      if (motor.waterLevel > -Infinity && Math.hypot(want.x - motor.pos.x, want.z - motor.pos.z) < 30) want.y = Math.max(want.y, motor.waterLevel + 0.25)
      if (s.snapCamera) s.camPos.copy(want)
      else s.camPos.lerp(want, 1 - Math.exp(-dt * 20))
      camera.position.copy(s.camPos)
      // A game's camera shake (a mallet bonk): jitter, then die away fast.
      if (playerRequests.shake > 0.002) {
        const k = playerRequests.shake
        camera.position.x += (Math.random() * 2 - 1) * k
        camera.position.y += (Math.random() * 2 - 1) * k
        camera.position.z += (Math.random() * 2 - 1) * k
        playerRequests.shake = k * Math.exp(-dt * 16)
      } else playerRequests.shake = 0
      camera.lookAt(s.camTarget)
      if (juiceHuman) charJuice.camera(camera)
      // As an animal: bank a little into turns and widen the view at a gallop (animals/juice.ts).
      // Only our own share of the FOV is taken off again, like the juice kit's punch.
      const am = animalMotion
      if (Math.abs(am.roll) > 0.0005 && !juiceSettings.reducedMotion) camera.rotateZ(am.roll * juiceSettings.strength)
      const fovAdd = juiceSettings.reducedMotion ? 0 : am.fov * juiceSettings.strength
      if (camera instanceof THREE.PerspectiveCamera && Math.abs(fovAdd - am.fovAdded) > 0.01) {
        camera.fov += fovAdd - am.fovAdded
        am.fovAdded = fovAdd
        camera.updateProjectionMatrix()
      }
      s.snapCamera = false
    }

    // ---- HUD, a few times a second ----
    s.hudTimer += dt
    if (s.hudTimer > 0.15) {
      s.hudTimer = 0
      // Herd animals near you on foot stop wandering off, so you can walk up and climb on.
      herdWait.on = active && !garage.driving && !motor.flying && !animalState.id
      herdWait.x = motor.pos.x
      herdWait.z = motor.pos.z
      const w = world()
      if (w.status !== status || w.flying !== motor.flying || w.bouncing !== motor.bouncing) useWorld.setState({ status, flying: motor.flying, bouncing: motor.bouncing })
      const key = inp.gamepad ? 'Y' : 'E'
      const jumpKey = inp.gamepad ? 'A' : 'Space'
      const human = active && !motor.flying && !animalState.id
      const near = human && !onSwing ? vehicleWithinReach(motor.pos.x, motor.pos.z, motor.pos.y) : null
      const stuck = human ? strandedNear(motor.pos.x, motor.pos.z) : null
      const prompt = swingRider.seated ? swingPrompt(swingRider.time)
        : stuck && (!near || isStranded(near)) ? `${key} · tow the ${stuck.spec.name.toLowerCase()} out`
        : near ? `${key} · drive the ${near.spec.name.toLowerCase()}`
        : motor.bouncing
          // The last trick for a moment, then the numbers (the keys are in the strip bottom left, ActivityPanel.tsx).
          ? (motor.time - s.trickAt < 1.5
            ? `${s.trickText} · ${s.bounceHeight.toFixed(1)} m`
            : `${s.bounceHeight.toFixed(1)} m high, best ${s.bestBounce.toFixed(1)} m${s.flips ? `, ${s.flips} flip${s.flips > 1 ? 's' : ''}` : ''}`)
          : (() => {
            const it = active && !motor.flying ? nearestInteractable(motor.pos.x, motor.pos.z) : null
            if (it) return `${key} · ${it.label}`
            const ride = human ? rideableNear(motor.pos.x, motor.pos.z) : null
            if (ride) return `${key} · ride the ${rideName(ride.kind)}`
            // In a game you stay on until it ends (R quits), so don't offer E.
            if (animalState.ride && !(activeRun() && activeRun()!.phase !== 'done')) return `${key} · get off`
            return trampolineDist < 5 && active && !motor.flying ? `${jumpKey} · jump on ${TRAMPOLINES[0].name}` : ''
          })()
      if (prompt !== w.prompt) useWorld.setState({ prompt })
    }
  })

  useEffect(() => {
    playerView.root = group.current
    return () => { playerView.root = null }
  }, [])

  return (
    <>
      <AnimalAvatar />
      <group ref={group}>
        <group ref={squash}>
          <group ref={pivot} position-y={FLIP_PIVOT}>
            <group position-y={-FLIP_PIVOT}>
              <primitive object={model} scale={character.scale} />
            </group>
          </group>
        </group>
        {debug && (
          <mesh position={[0, motor.centerY, 0]}>
            <capsuleGeometry args={[motor.body.radius, motor.body.halfHeight * 2, 4, 12]} />
            <meshBasicMaterial color="#ffcc33" wireframe />
          </mesh>
        )}
      </group>
      {debug && <skeletonHelper args={[model]} />}
      {debug && <DebugColliders />}
    </>
  )
}

/** The line under the character while on the swing: how the last pump went, how high, and "let go now" on Easy. */
function swingPrompt(now: number) {
  const r = swingRider
  const deg = Math.round((amplitude(r.state) * 180) / Math.PI)
  const streak = r.lastPump.grade === 'perfect' && r.pumpStreak >= 2 ? ` x${r.pumpStreak}` : ''
  const pump = now - r.lastPump.at < 0.9 && r.lastPump.grade ? `${PUMP_WORDS[r.lastPump.grade] ?? ''}${streak} · ` : ''
  const go = releaseGlow() ? (r.mode === 'kick' ? ' · kick now!' : ' · let go now!') : ''
  return `${pump}${deg}° high${go}`
}
