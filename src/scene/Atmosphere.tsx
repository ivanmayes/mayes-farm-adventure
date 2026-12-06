import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Sky } from '@react-three/drei'
import * as THREE from 'three'
import { SEASONS, lightingAt, useTime } from '../world/time'

/**
 * Sky, haze and lights. The shadow camera follows the viewer so nearby trees
 * and buildings always get crisp shadows without a huge shadow map.
 */
export function Atmosphere() {
  const hour = useTime((s) => s.hour)
  const L = useMemo(() => lightingAt(hour), [hour])
  const sun = useRef<THREE.DirectionalLight>(null)
  const camera = useThree((s) => s.camera)
  const target = useMemo(() => new THREE.Object3D(), [])

  useFrame(() => {
    const light = sun.current
    if (!light) return
    // Snap to a 10 m grid so shadows don't shimmer while flying.
    const cx = Math.round(camera.position.x / 10) * 10
    const cz = Math.round(camera.position.z / 10) * 10
    // y snaps too: any change to the light moves the shadow camera and rebuilds the shadow cache.
    target.position.set(cx, Math.round(camera.position.y / 10) * 10 - 40, cz)
    light.position.copy(target.position).addScaledVector(L.dir, 400)
    target.updateMatrixWorld()
  })

  return (
    <>
      <Sky distance={3500} sunPosition={L.skyDir.clone().multiplyScalar(1000).toArray()} turbidity={5} rayleigh={1.2} mieCoefficient={0.004} mieDirectionalG={0.8} />
      {L.night > 0.3 && <color attach="background" args={[L.fog]} />}
      <fog attach="fog" args={[L.fog, 700 - 400 * L.night, 4200 - 2400 * L.night]} />
      <hemisphereLight args={[L.skyColor, L.groundColor, L.hemiIntensity]} />
      <ambientLight intensity={0.15 * (1 - L.night * 0.5)} />
      <TimeKeys />
      <primitive object={target} />
      <directionalLight
        ref={sun}
        target={target}
        intensity={L.sunIntensity}
        color={L.sunColor}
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

/** [ and ] move the clock half an hour back or forward; Y steps to the next season. */
function TimeKeys() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const { hour, setHour } = useTime.getState()
      if (e.code === 'BracketLeft') setHour(hour - 0.5)
      if (e.code === 'BracketRight') setHour(hour + 0.5)
      if (e.code === 'KeyY' && !e.repeat) {
        const { season, setSeason } = useTime.getState()
        setSeason(SEASONS[(SEASONS.indexOf(season) + 1) % SEASONS.length])
      }
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
  return null
}
