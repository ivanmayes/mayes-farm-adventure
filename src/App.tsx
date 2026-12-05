import { Suspense, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { AdaptiveDpr, PerformanceMonitor } from '@react-three/drei'
import * as THREE from 'three'
import { loadHeightmap, sampleHeight, type Heightmap } from './terrain/heightmap'
import { useWorld } from './world/store'
import { Terrain } from './scene/Terrain'
import { Forest } from './scene/Forest'
import { Understory } from './scene/Understory'
import { Water } from './scene/Water'
import { Paths } from './scene/Paths'
import { Bluffs } from './scene/Bluffs'
import { Buildings } from './scene/Buildings'
import { Fields } from './scene/Fields'
import { Atmosphere } from './scene/Atmosphere'
import { CameraRig } from './controls/CameraRig'
import { Hud, hudReadout } from './ui/Hud'
import { TestHooks, TEST_MODE } from './debug/testHooks'

/** Writes position/altitude into the HUD a few times a second, without React re-renders. */
function Readout({ hm }: { hm: Heightmap }) {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const acc = useRef(0)
  useFrame((_, dt) => {
    acc.current += dt
    if (acc.current < 0.2 || !hudReadout.el) return
    acc.current = 0
    // Handy when checking performance from the browser console.
    ;(window as unknown as { renderInfo: unknown }).renderInfo = { ...gl.info.render, fps: Math.round(1 / dt) }
    const { x, y, z } = camera.position
    const ground = sampleHeight(hm, x, z)
    const elev = ground + hm.meta.baseHeight
    hudReadout.el.textContent =
      `${Math.round(y - ground)} m above ground · ground ${Math.round(elev)} m (${Math.round(elev * 3.281)} ft) · ` +
      `${Math.round(x)} E, ${Math.round(-z)} N`
  })
  return null
}

function World({ hm }: { hm: Heightmap }) {
  return (
    <>
      <Atmosphere />
      <Terrain hm={hm} />
      <Bluffs hm={hm} />
      <Water hm={hm} />
      <Paths hm={hm} />
      <Fields hm={hm} />
      <Forest hm={hm} />
      <Understory hm={hm} />
      <Buildings hm={hm} />
      <CameraRig hm={hm} />
      <Readout hm={hm} />
      <TestHooks hm={hm} />
    </>
  )
}

export default function App() {
  const hm = useWorld((s) => s.heightmap)
  const setHeightmap = useWorld((s) => s.setHeightmap)
  const [error, setError] = useState<string | null>(null)
  // Test mode (?test) pins the pixel ratio and pauses the loop so screenshots repeat exactly.
  const [dpr, setDpr] = useState(TEST_MODE ? 1 : 1.5)

  useEffect(() => {
    loadHeightmap().then(setHeightmap, (e) => setError(String(e)))
  }, [setHeightmap])

  if (error) return <div className="loading">Couldn't load the terrain: {error}</div>
  if (!hm) return <div className="loading">Loading the farm…</div>

  return (
    <>
      <Canvas
        shadows
        dpr={dpr}
        frameloop={TEST_MODE ? 'never' : 'always'}
        camera={{ fov: 60, near: 0.5, far: 4000 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.95 }}
      >
        {!TEST_MODE && <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.5)} />}
        {!TEST_MODE && <AdaptiveDpr pixelated={false} />}
        <Suspense fallback={null}>
          <World hm={hm} />
        </Suspense>
      </Canvas>
      <Hud />
    </>
  )
}
