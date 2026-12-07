import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Sky } from '@react-three/drei'
import * as THREE from 'three'
import { SEASONS, lightingAt, useTime } from '../world/time'

/**
 * Sky, haze and lights. The shadow camera follows the viewer so nearby trees
 * and buildings always get crisp shadows without a huge shadow map.
 */
const SHADOW_MAP = 4096
const SHADOW_HALF = 220
/** World metres per shadow-map texel. */
const SHADOW_TEXEL = (SHADOW_HALF * 2) / SHADOW_MAP

export function Atmosphere() {
  const hour = useTime((s) => s.hour)
  const L = useMemo(() => lightingAt(hour), [hour])
  const sun = useRef<THREE.DirectionalLight>(null)
  const camera = useThree((s) => s.camera)
  const target = useMemo(() => new THREE.Object3D(), [])
  const snap = useMemo(() => ({ p: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) }), [])

  useFrame(() => {
    const light = sun.current
    if (!light) return
    // Follow the camera smoothly, but snapped to whole shadow-map texels in the light's own
    // view, so shadow edges hold still as you move (no shimmer, and no jump every few metres).
    const p = snap.p.set(camera.position.x, camera.position.y - 40, camera.position.z)
    const z = snap.z.copy(L.dir).normalize()
    const x = snap.x.crossVectors(snap.up, z)
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0)
    x.normalize()
    const y = snap.y.crossVectors(z, x)
    const u = p.dot(x), v = p.dot(y)
    p.addScaledVector(x, Math.round(u / SHADOW_TEXEL) * SHADOW_TEXEL - u).addScaledVector(y, Math.round(v / SHADOW_TEXEL) * SHADOW_TEXEL - v)
    target.position.copy(p)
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
        shadow-mapSize={[SHADOW_MAP, SHADOW_MAP]}
        shadow-camera-left={-SHADOW_HALF}
        shadow-camera-right={SHADOW_HALF}
        shadow-camera-top={SHADOW_HALF}
        shadow-camera-bottom={-SHADOW_HALF}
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
