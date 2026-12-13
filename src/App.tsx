import { Suspense, useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { AdaptiveDpr, PerformanceMonitor } from '@react-three/drei'
import * as THREE from 'three'
import { loadHeightmap, sampleHeight, type Heightmap } from './terrain/heightmap'
import { useWorld } from './world/store'
import { Terrain } from './scene/Terrain'
import { Forest } from './scene/Forest'
import { Understory } from './scene/Understory'
import { treeSpots } from './scene/Trees'
import { Animals } from './scene/Animals'
import { Wildlife } from './wildlife/Wildlife'
import { Mist } from './scene/Mist'
import { Props } from './scene/Props'
import { FarmDetails } from './scene/FarmDetails'
import { Fireflies } from './scene/Fireflies'
import { Water } from './scene/Water'
import { ChickenCoop } from './scene/ChickenCoop'
import { Chickens } from './scene/Chickens'
import { Fences } from './scene/Fences'
import { CreekDetails } from './scene/CreekDetails'
import { WoodsFloor } from './scene/WoodsFloor'
import { FallingLeaves } from './scene/FallingLeaves'
import { AmbientParticles } from './scene/AmbientParticles'
import { Ambience } from './audio/Ambience'
import { Soundtrack } from './audio/Soundtrack'
import { Bluffs, bluffRocks } from './scene/Bluffs'
import { BluffLedges } from './scene/BluffLedges'
import { Buildings } from './scene/Buildings'
import { Trampolines } from './scene/Trampoline'
import { RangeScene } from './games/range/RangeScene'
import { GardenScene } from './games/whack/GardenScene'
import { FleaScene } from './games/fleamarket/FleaScene'
import { Dens } from './games/animals/Dens'
import { EggScene } from './games/eggs/EggScene'
import { RockPond } from './scene/RockPond'
import { Games } from './games/Games'
import { Drone } from './games/drone/Drone'
import { Swing } from './games/swing/Swing'
import { MoleView } from './games/mole/MoleView'
import { Fields } from './scene/Fields'
import { Grass } from './scene/Grass'
import { Entrance } from './scene/Entrance'
import { Atmosphere } from './scene/Atmosphere'
import { Physics } from '@react-three/rapier'
import { CameraRig } from './controls/CameraRig'
import { InputPump } from './controls/frameInput'
import { Player } from './player/Player'
import { NetSync } from './net/NetSync'
import { RemotePlayers } from './net/RemotePlayers'
import { Vehicles } from './vehicles/Vehicles'
import { VehicleEffects } from './vehicles/VehicleEffects'
import { player } from './player/motor'
import { garage } from './vehicles/garage'
import { prepareWater } from './world/water'
import { stretchBluffs } from './world/bluffStretch'
import { levelBuildingPads } from './world/pads'
import { Hud, hudReadout } from './ui/Hud'
import { NavProbe } from './ui/hud/nav'
import { TestHooks, TEST_MODE, PERF_MODE, OFF } from './debug/testHooks'
import { PerfOverlay } from './debug/PerfOverlay'
import { ShadowCache, DynamicShadows } from './render/ShadowCache'
import { StaticBatch } from './render/StaticBatch'
import { PerfHooks, PERF_MODE as PERF_GPU } from './debug/perfHooks'
import { STRESS } from './debug/stress'
import { installColorGrade } from './scene/colorGrade'

installColorGrade()
import { LoadingScreen, LoadProbe } from './ui/LoadingScreen'

/** Writes position/altitude into the HUD a few times a second, without React re-renders. */
function Readout({ hm }: { hm: Heightmap }) {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const acc = useRef(0)
  useFrame((_, dt) => {
    acc.current += dt
    if (acc.current < 0.2) return
    acc.current = 0
    // Handy when checking performance from the browser console, and tools/perf.mjs waits for it,
    // so set it even when the HUD has no readout to write to.
    ;(window as unknown as { renderInfo: unknown }).renderInfo = { ...gl.info.render, fps: Math.round(1 / dt) }
    if (!hudReadout.el) return
    const m = player.motor
    const onFoot = useWorld.getState().mode === 'walk' ? m : null
    const { x, y, z } = onFoot ? onFoot.pos : camera.position
    const ground = sampleHeight(hm, x, z)
    const elev = ground + hm.meta.baseHeight
    const car = garage.driving
    const speed = car ? ` · ${Math.abs(car.speed).toFixed(1)} m/s` : onFoot ? ` · ${Math.hypot(onFoot.actualVel.x, onFoot.actualVel.z).toFixed(1)} m/s` : ''
    hudReadout.el.textContent =
      `${Math.round(y - ground)} m above ground · ground ${Math.round(elev)} m (${Math.round(elev * 3.281)} ft) · ` +
      `${Math.round(x)} E, ${Math.round(-z)} N${speed}`
  })
  return null
}

function World({ hm }: { hm: Heightmap }) {
  return (
    <>
      <Atmosphere />
      <Terrain hm={hm} />
      <Bluffs hm={hm} />
      <BluffLedges />
      <Water hm={hm} />
      <StaticBatch>
        <Fences hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <CreekDetails hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <Fields hm={hm} />
      </StaticBatch>
      {!OFF.has('grass') && <Grass hm={hm} />}
      <Forest hm={hm} />
      <Understory hm={hm} />
      <StaticBatch>
        <WoodsFloor hm={hm} />
      </StaticBatch>
      <AmbientParticles hm={hm} />
      <Ambience hm={hm} />
      <Soundtrack hm={hm} />
      {/* Always moving: keep them out of the shadow cache instead of letting them flip in and out. */}
      <DynamicShadows>
        <FallingLeaves hm={hm} />
        {!OFF.has('animals') && <Animals hm={hm} />}
        {!OFF.has('wildlife') && <Wildlife hm={hm} />}
        {!OFF.has('chickens') && <Chickens hm={hm} />}
      </DynamicShadows>
      <StaticBatch>
        <Props hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <Entrance hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <FarmDetails hm={hm} />
      </StaticBatch>
      <Mist hm={hm} />
      <Fireflies hm={hm} />
      <StaticBatch>
        <Buildings hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <ChickenCoop hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <Trampolines hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <RangeScene hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <GardenScene hm={hm} />
        <FleaScene hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <EggScene hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <Dens hm={hm} />
      </StaticBatch>
      <StaticBatch>
        <RockPond hm={hm} />
      </StaticBatch>
      <InputPump />
      <Physics gravity={[0, -9.81, 0]} paused={!STRESS.physics}>
        <Player hm={hm} />
        <StaticBatch>
          <Vehicles hm={hm} />
        </StaticBatch>
        <StaticBatch>
          <Games hm={hm} />
        </StaticBatch>
        <Drone hm={hm} />
        <Swing hm={hm} />
        <MoleView hm={hm} />
        {/* The shared farm (src/net, docs/multiplayer.md): after Vehicles, so the parked list exists. */}
        <NetSync />
        <RemotePlayers />
      </Physics>
      <VehicleEffects hm={hm} />
      <ShadowCache />
      <CameraRig hm={hm} />
      <Readout hm={hm} />
      <NavProbe />
      <TestHooks hm={hm} />
      <PerfOverlay />
      <PerfHooks />
    </>
  )
}

/** The pause menu stops the loop; on resume, drop the paused time so nothing jumps a long step. */
function ResumeClock() {
  const clock = useThree((s) => s.clock)
  useEffect(() => useWorld.subscribe((s, prev) => {
    if (prev.paused && !s.paused) clock.getDelta()
  }), [clock])
  return null
}

export default function App() {
  const hm = useWorld((s) => s.heightmap)
  const paused = useWorld((s) => s.paused)
  const setHeightmap = useWorld((s) => s.setHeightmap)
  const [error, setError] = useState<string | null>(null)
  // Test mode (?test) pins the pixel ratio and pauses the loop so screenshots repeat exactly.
  const [dpr, setDpr] = useState(TEST_MODE ? 1 : 1.5)

  useEffect(() => {
    loadHeightmap().then((hm) => {
      // Scatter trees and bluff rocks on the survey terrain first (both are cached), so carving
      // the pond bowls doesn't re-roll the forest. Then carve, before anything else reads heights.
      // The climbing bluff (north woods) gets ready to be raised for a climb (src/world/bluffStretch.ts); it stays real until one starts.
      treeSpots(hm)
      bluffRocks(hm)
      stretchBluffs(hm)
      prepareWater(hm)
      levelBuildingPads(hm)
      setHeightmap(hm)
    }, (e) => setError(String(e)))
  }, [setHeightmap])

  const loading = TEST_MODE ? null : <LoadingScreen error={error} />
  if (error || !hm) return loading ?? <div className="loading">{error ? `Couldn't load the terrain: ${error}` : 'Loading the farm…'}</div>

  return (
    <>
      <Canvas
        shadows
        dpr={dpr}
        frameloop={TEST_MODE || PERF_GPU || paused ? 'never' : 'always'}
        camera={{ fov: 60, near: 0.5, far: 4000 }}
        gl={{ antialias: true, toneMapping: THREE.CustomToneMapping, toneMappingExposure: 0.95 }}
      >
        {!TEST_MODE && !PERF_MODE && <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.5)} />}
        {!TEST_MODE && !PERF_MODE && <AdaptiveDpr pixelated={false} />}
        <Suspense fallback={null}>
          <World hm={hm} />
        </Suspense>
        {!TEST_MODE && <LoadProbe />}
        <ResumeClock />
      </Canvas>
      <Hud />
      {loading}
    </>
  )
}
