import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Sky } from '@react-three/drei'
import * as THREE from 'three'

/** Late-morning sun from the south-east (Ozarks in December sits low). */
const SUN_DIR = new THREE.Vector3(0.45, 0.55, 0.7).normalize()
const FOG = '#c9d6dc'

/**
 * Sky, haze and lights. The shadow camera follows the viewer so nearby trees
 * and buildings always get crisp shadows without a huge shadow map.
 */
export function Atmosphere() {
  const sun = useRef<THREE.DirectionalLight>(null)
  const camera = useThree((s) => s.camera)
  const target = useMemo(() => new THREE.Object3D(), [])

  useFrame(() => {
    const light = sun.current
    if (!light) return
    // Snap to a 10 m grid so shadows don't shimmer while flying.
    const cx = Math.round(camera.position.x / 10) * 10
    const cz = Math.round(camera.position.z / 10) * 10
    target.position.set(cx, camera.position.y - 40, cz)
    light.position.copy(target.position).addScaledVector(SUN_DIR, 400)
    target.updateMatrixWorld()
  })

  return (
    <>
      <Sky distance={3500} sunPosition={SUN_DIR.clone().multiplyScalar(1000).toArray()} turbidity={5} rayleigh={1.2} mieCoefficient={0.004} mieDirectionalG={0.8} />
      <fog attach="fog" args={[FOG, 700, 4200]} />
      <hemisphereLight args={['#dfe9f3', '#5b5a3a', 0.9]} />
      <ambientLight intensity={0.15} />
      <primitive object={target} />
      <directionalLight
        ref={sun}
        target={target}
        intensity={2.4}
        color="#fff3e0"
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-camera-left={-220}
        shadow-camera-right={220}
        shadow-camera-top={220}
        shadow-camera-bottom={-220}
        shadow-camera-near={10}
        shadow-camera-far={1000}
        shadow-bias={-0.0004}
        shadow-normalBias={0.6}
      />
    </>
  )
}
