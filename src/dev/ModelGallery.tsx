import { Canvas } from '@react-three/fiber'
import { OrbitControls, useGLTF } from '@react-three/drei'
import { Suspense, useMemo } from 'react'
import * as THREE from 'three'

const URL = `${import.meta.env.BASE_URL}models/env/nature.glb`

/** Every model in nature.glb: near level in front, mid level (_LOD1) behind. Open with ?gallery. */
function Models() {
  const { scene } = useGLTF(URL)
  const rows = useMemo(() => {
    const base = scene.children.filter((o) => !o.name.endsWith('_LOD1'))
    return base.map((o, i) => {
      const lod1 = scene.getObjectByName(`${o.name}_LOD1`)
      return { name: o.name, near: o.clone(), mid: lod1?.clone(), x: (i - base.length / 2) * 6 }
    })
  }, [scene])
  return (
    <>
      {rows.map((r) => (
        <group key={r.name} position={[r.x, 0, 0]}>
          <primitive object={r.near} />
          {r.mid && <primitive object={r.mid} position={[0, 0, -8]} />}
        </group>
      ))}
    </>
  )
}

export function ModelGallery() {
  const q = new URLSearchParams(location.search)
  const cam = q.get('cam')?.split(',').map(Number) ?? [0, 8, 26]
  const look = q.get('look')?.split(',').map(Number) ?? [0, 3, -4]
  return (
    <Canvas shadows camera={{ position: cam as [number, number, number], fov: 50 }} gl={{ toneMapping: THREE.ACESFilmicToneMapping }}>
      <color attach="background" args={['#c9d6dc']} />
      <hemisphereLight args={['#dfe9f2', '#5a5040', 1.2]} />
      <directionalLight position={[30, 50, 20]} intensity={2.2} />
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#7f8a45" />
      </mesh>
      <Suspense fallback={null}>
        <Models />
      </Suspense>
      <OrbitControls target={look as [number, number, number]} />
    </Canvas>
  )
}
