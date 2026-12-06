import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import { Suspense, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { CHARACTERS, MANNEQUIN_URL, type CharacterDef } from '../player/characters'
import { stylize, toonify } from '../player/characters/stylize'
import { clipsFor } from '../player/characters/retarget'
import { createHairSpring, createSkirtSway } from '../player/characters/hairSpring'
import { createBlink } from '../player/characters/blink'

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
  const hair = useMemo(() => createHairSpring(model), [model])
  const blink = useMemo(() => createBlink(model), [model])
  const skirt = useMemo(() => createSkirtSway(model), [model])
  const q = new URLSearchParams(location.search)
  const shake = Number(q.get('shake') ?? 0)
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
    if (t === null) hair.update(dt)
    if (t === null) skirt.update(dt)
    // &blink=1 holds the eyes shut
    blink.hold(q.has('blink'))
    blink.update(dt)
  })
  return <primitive object={model} position={[x, 0, 0]} scale={def.scale} />
}

export function CharacterViewer() {
  const q = new URLSearchParams(location.search)
  const cam = q.get('cam')?.split(',').map(Number) ?? [0, 1.3, 3.6]
  const look = q.get('look')?.split(',').map(Number) ?? [0, 0.95, 0]
  const clip = q.get('clip') ?? 'Idle_Loop'
  const t = q.has('t') ? Number(q.get('t')) : null
  const only = q.get('only')
  const list = only ? CHARACTERS.filter((c) => c.id === only) : CHARACTERS
  return (
    <Canvas shadows camera={{ position: cam as [number, number, number], fov: 40 }} gl={{ toneMapping: THREE.ACESFilmicToneMapping, preserveDrawingBuffer: true }}>
      <color attach="background" args={['#c9d6dc']} />
      <hemisphereLight args={['#dfe9f2', '#5a5040', 1.3]} />
      <directionalLight position={[3, 6, 5]} intensity={2.4} castShadow shadow-bias={-0.0004} shadow-normalBias={0.02} shadow-mapSize={[2048, 2048]} />
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial color="#7f8a45" />
      </mesh>
      <Suspense fallback={null}>
        {list.map((def, i) => (
          <Character key={def.id} def={def} x={(i - (list.length - 1) / 2) * 1.1} clip={clip} t={t} />
        ))}
      </Suspense>
      <OrbitControls target={look as [number, number, number]} />
    </Canvas>
  )
}
