import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import { Suspense, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { CHARACTERS, MANNEQUIN_URL, type CharacterDef } from '../player/characters'
import { stylize, toonify } from '../player/characters/stylize'
import { clipsFor } from '../player/characters/retarget'
import { createCharacterFx } from '../player/characters/fx'
import { wearableById } from '../player/characters/cosmetics'
import { bottomById, topById } from '../player/characters/attire'
import { costumeById } from '../player/characters/costumes'
import { dress } from '../player/characters/dress'
import { headwearById } from '../player/characters/headwear'
import { windClock } from '../player/characters/wind'

/**
 * All playable characters side by side, playing one mannequin clip. Open with ?characters.
 *   &clip=Walk_Loop   which animation (default Idle_Loop)
 *   &t=0.4            freeze at this time in seconds (for screenshots)
 *   &cam=x,y,z&look=x,y,z
 */
function Character({ def, x, clip, t }: { def: CharacterDef; x: number; clip: string; t: number | null }) {
  const { scene } = useGLTF(def.url)
  const mannequin = useGLTF(MANNEQUIN_URL)
  const model = useMemo(() => {
    const m = cloneSkinned(scene)
    if (def.painted) stylize(m)
    if (def.toon && !new URLSearchParams(location.search).has('notoon')) toonify(m)
    return m
  }, [scene, def.painted, def.toon])
  const animations = useMemo(() => clipsFor(def.ownSkeleton, mannequin, model), [def.ownSkeleton, mannequin, model])
  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model])
  const fx = useMemo(() => createCharacterFx(model, def.id), [model, def.id])
  const q = new URLSearchParams(location.search)
  const shake = Number(q.get('shake') ?? 0)
  // &wear=cape-blue puts a scarf or cape on everyone; &run=6 slides them forward at that speed (m/s), looping
  const wear = q.get('wear')
  const run = Number(q.get('run') ?? 0)
  const hat = q.get('head')
  // &outfit=suit-space (a costume) or outfit-night (a colour set); &top=top-newyork&pants=pants-ripped dresses them
  const outfit = q.get('outfit')
  const top = q.get('top'), pants = q.get('pants')
  useEffect(() => {
    const costume = costumeById(outfit)
    dress(model, def.id, fx, {
      neck: wearableById(wear), costume, colours: costume?.colours ?? null,
      look: costume?.look ?? { top: topById(top) ?? null, bottom: bottomById(pants) ?? null },
      head: headwearById(costume?.look ? costume.head : hat),
    })
    return () => fx.dispose()
  }, [fx, model, def.id, wear, hat, outfit, top, pants])
  useEffect(() => {
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true
        o.frustumCulled = false
      }
    })
    const a = animations.find((c) => c.name === clip)
    if (a) mixer.clipAction(a).play()
    mixer.setTime(t ?? 0)
    const bones: THREE.Bone[] = []
    model.traverse((o) => (o as THREE.Bone).isBone && bones.push(o as THREE.Bone))
    model.updateMatrixWorld(true)
    const head = model.getObjectByName('Head')!.getWorldPosition(new THREE.Vector3())
    console.info('[viewer]', def.id, 'head y', head.y.toFixed(3))
  }, [model, mixer, animations, clip, t, def.id])
  useFrame((_, dt) => {
    if (t === null) mixer.update(dt)
    // &shake=1 slides the character side to side, to watch the hair swing
    if (shake) model.position.x = Math.sin(performance.now() / 250) * 0.25 * shake
    if (run) model.position.z = runZ.value
    // &blink=1 holds the eyes shut
    fx.blink.hold(q.has('blink'))
    if (t === null) fx.update(dt)
    else fx.blink.update(dt)
  })
  return <primitive object={model} position={[x, 0, 0]} scale={def.scale} />
}

const runZ = { value: 0 }
/** Advances the wind, and with &run=<m/s> carries everyone forward with the camera alongside. */
function WindClock({ run, cam, look }: { run: number; cam: number[]; look: number[] }) {
  useFrame(({ camera }, dt) => {
    windClock.value += Math.min(dt, 0.1)
    if (!run) return
    runZ.value += run * Math.min(dt, 1 / 30)
    camera.position.set(cam[0], cam[1], cam[2] + runZ.value)
    camera.lookAt(look[0], look[1], look[2] + runZ.value)
  })
  return null
}

export function CharacterViewer() {
  const q = new URLSearchParams(location.search)
  const cam = q.get('cam')?.split(',').map(Number) ?? [0, 1.3, 3.6]
  const look = q.get('look')?.split(',').map(Number) ?? [0, 0.95, 0]
  const clip = q.get('clip') ?? 'Idle_Loop'
  const t = q.has('t') ? Number(q.get('t')) : null
  const only = q.get('only')
  const run = Number(q.get('run') ?? 0)
  const list = only ? CHARACTERS.filter((c) => c.id === only) : CHARACTERS
  return (
    <Canvas shadows camera={{ position: cam as [number, number, number], fov: 40 }} gl={{ toneMapping: THREE.ACESFilmicToneMapping, preserveDrawingBuffer: true }}>
      <color attach="background" args={['#c9d6dc']} />
      <hemisphereLight args={['#dfe9f2', '#5a5040', 1.3]} />
      <directionalLight position={[3, 6, 5]} intensity={2.4} castShadow shadow-bias={-0.0004} shadow-normalBias={0.02} shadow-mapSize={[2048, 2048]} />
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[4000, 4000]} />
        <meshStandardMaterial color="#7f8a45" />
      </mesh>
      <WindClock run={run} cam={cam} look={look} />
      <Suspense fallback={null}>
        {list.map((def, i) => (
          <Character key={def.id} def={def} x={(i - (list.length - 1) / 2) * 1.1} clip={clip} t={t} />
        ))}
      </Suspense>
      {!run && <OrbitControls target={look as [number, number, number]} />}
    </Canvas>
  )
}
