import { Suspense, useEffect, useMemo, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Html, OrbitControls, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'

/**
 * Every wildlife model in a row, scaled to the same length and facing +z (the
 * arrow), playing one verb. Open with ?critters (add &verb=walk). Use it to check
 * a new download's turn (yaw) and clip choices in public/models/wildlife/manifest.json.
 */
const base = `${import.meta.env.BASE_URL}models/wildlife/`
interface Entry { file: string; verbs: Record<string, string>; yaw?: number }

function Row({ ids, models, verb }: { ids: string[]; models: Record<string, Entry>; verb: string }) {
  const gltfs = useGLTF(ids.map((id) => base + models[id].file))
  const items = useMemo(() => ids.map((id, i) => {
    const g = gltfs[i]
    const obj = cloneSkinned(g.scene)
    obj.rotation.y = models[id].yaw ?? 0
    const holder = new THREE.Group()
    holder.add(obj)
    holder.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(holder, true)
    const size = box.getSize(new THREE.Vector3())
    const k = 2 / Math.max(size.x, size.z)
    holder.scale.setScalar(k)
    holder.position.set(((i % 6) - 2.5) * 3.2, -box.min.y * k, Math.floor(i / 6) * 4 - 4)
    const mixer = new THREE.AnimationMixer(obj)
    const clip = g.animations.find((c) => c.name === (models[id].verbs[verb] ?? models[id].verbs.idle))
    if (clip) mixer.clipAction(clip).play()
    return { id, holder, mixer, clip: clip?.name ?? '-', x: holder.position.x, z: holder.position.z }
  }), [gltfs, ids, models, verb])
  useFrame((_, dt) => items.forEach((it) => it.mixer.update(dt)))
  return (
    <>
      {items.map((it) => (
        <group key={it.id}>
          <primitive object={it.holder} />
          <arrowHelper args={[new THREE.Vector3(0, 0, 1), new THREE.Vector3(it.x, 0.05, it.z + 1.1), 1, 0xff3030, 0.3, 0.2]} />
          <Html position={[it.x, 0, it.z + 2.3]} center style={{ font: '12px sans-serif', whiteSpace: 'nowrap' }}>{it.id}<br />{it.clip}</Html>
        </group>
      ))}
    </>
  )
}

export function WildlifeViewer() {
  const [models, setModels] = useState<Record<string, Entry> | null>(null)
  useEffect(() => { fetch(`${base}manifest.json`).then((r) => r.json()).then((m) => setModels(m.models)) }, [])
  const verb = new URLSearchParams(location.search).get('verb') ?? 'idle'
  const ids = models ? Object.keys(models).sort() : []
  return (
    <Canvas camera={{ position: [0, 11, 14], fov: 55 }} gl={{ toneMapping: THREE.ACESFilmicToneMapping }}>
      <color attach="background" args={['#c9d6dc']} />
      <hemisphereLight args={['#dfe9f2', '#5a5040', 1.4]} />
      <directionalLight position={[10, 20, 15]} intensity={2} />
      <mesh rotation-x={-Math.PI / 2}><planeGeometry args={[100, 40]} /><meshStandardMaterial color="#7f8a45" /></mesh>
      <Suspense fallback={null}>{models && <Row ids={ids} models={models} verb={verb} />}</Suspense>
      <OrbitControls target={[0, 0, 0]} />
    </Canvas>
  )
}
