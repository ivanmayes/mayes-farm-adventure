import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Sky as SkyImpl } from 'three-stdlib'
import * as THREE from 'three'
import { SEASONS, useTime } from '../world/time'
import { W, cycleWeather, sky, tickSky } from '../world/sky'
import { SkyDome } from './SkyDome'
import { Precipitation } from './Precipitation'

/**
 * Sky, haze and lights. The shadow camera follows the viewer so nearby trees
 * and buildings always get crisp shadows without a huge shadow map.
 *
 * Everything is set per frame from sky() (world/sky.ts: clock + weather), never through React
 * state, so the running clock costs no re-renders.
 */
const SHADOW_MAP = 4096
const SHADOW_HALF = 220
/** World metres per shadow-map texel. */
const SHADOW_TEXEL = (SHADOW_HALF * 2) / SHADOW_MAP
/**
 * The shadow camera moves in steps of this many texels (about 7 m). Every move redraws the
 * cached static shadows (render/shadowMapCache.ts), so it moves rarely; whole texels keep the
 * edges from shimmering when it does.
 */
const SNAP_TEXELS = 64
/** Steps along the light's own axis (m): only the depth range moves, no texel shift. */
const DEPTH_STEP = 10
/** The shadow light turns in steps this big (radians), so shadows don't crawl and cached shadow maps stay valid between steps. */
const SUN_STEP = THREE.MathUtils.degToRad(0.35)

export function Atmosphere() {
  const sun = useRef<THREE.DirectionalLight>(null)
  const hemi = useRef<THREE.HemisphereLight>(null)
  const ambient = useRef<THREE.AmbientLight>(null)
  const camera = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  const target = useMemo(() => new THREE.Object3D(), [])
  const snap = useMemo(() => ({ p: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) }), [])
  const skyMesh = useMemo(() => {
    const s = new SkyImpl()
    s.scale.setScalar(3500)
    const u = (s.material as THREE.ShaderMaterial).uniforms
    u.mieCoefficient.value = 0.004
    u.mieDirectionalG.value = 0.8
    return s
  }, [])
  const fog = useMemo(() => new THREE.Fog('#c9d6dc', 700, 4200), [])
  const bg = useMemo(() => new THREE.Color(), [])
  /** The shadow light's direction, moved in SUN_STEP steps. */
  const lightDir = useMemo(() => new THREE.Vector3(0, 1, 0), [])

  useEffect(() => {
    scene.fog = fog
    return () => { if (scene.fog === fog) scene.fog = null }
  }, [scene, fog])
  useEffect(() => () => { skyMesh.geometry.dispose(); (skyMesh.material as THREE.Material).dispose() }, [skyMesh])

  useFrame((_, dt) => {
    tickSky(dt)
    const L = sky()
    // Sky shader: hazier and flatter as cloud comes over.
    const su = (skyMesh.material as THREE.ShaderMaterial).uniforms
    su.sunPosition.value.copy(L.skyDir).multiplyScalar(1000)
    su.turbidity.value = 5 + 6 * W.overcast
    su.rayleigh.value = 1.2 * (1 - 0.6 * W.overcast)
    fog.color.copy(L.fog)
    fog.near = L.fogNear
    fog.far = L.fogFar
    scene.background = L.night > 0.3 ? bg.copy(L.fog) : null
    if (hemi.current) {
      hemi.current.color.copy(L.skyColor)
      hemi.current.groundColor.copy(L.groundColor)
      hemi.current.intensity = L.hemiIntensity
    }
    if (ambient.current) ambient.current.intensity = 0.15 * (1 - L.night * 0.5)

    const light = sun.current
    if (!light) return
    light.intensity = L.sunIntensity
    light.color.copy(L.sunColor)
    if (lightDir.angleTo(L.dir) > SUN_STEP) lightDir.copy(L.dir)
    // Follow the camera in steps of whole shadow-map texels in the light's own view, so shadow
    // edges hold still as you move and the cached static shadows stay valid between steps.
    const p = snap.p.set(camera.position.x, camera.position.y - 40, camera.position.z)
    const z = snap.z.copy(lightDir).normalize()
    const x = snap.x.crossVectors(snap.up, z)
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0)
    x.normalize()
    const y = snap.y.crossVectors(z, x)
    const u = p.dot(x), v = p.dot(y), w = p.dot(z)
    const step = SHADOW_TEXEL * SNAP_TEXELS
    p.addScaledVector(x, Math.round(u / step) * step - u)
      .addScaledVector(y, Math.round(v / step) * step - v)
      .addScaledVector(z, Math.round(w / DEPTH_STEP) * DEPTH_STEP - w)
    target.position.copy(p)
    light.position.copy(target.position).addScaledVector(lightDir, 400)
    target.updateMatrixWorld()
  }, -50)

  return (
    <>
      <primitive object={skyMesh} />
      <SkyDome />
      <Precipitation />
      <hemisphereLight ref={hemi} />
      <ambientLight ref={ambient} intensity={0.15} />
      <TimeKeys />
      <primitive object={target} />
      <directionalLight
        ref={sun}
        target={target}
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

/** [ and ] move the clock half an hour back or forward; Y steps to the next season; U to the next weather. */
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
      if (e.code === 'KeyU' && !e.repeat) cycleWeather()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
  return null
}
