import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Heightmap } from '../terrain/heightmap'
import { coverGrid } from '../scene/WoodsFloor'
import { getWater } from '../world/water'
import { lightingAt, useTime } from '../world/time'
import { activeRun } from '../games/activities'
import { usePause, useTitle, useHud } from '../ui/hud/hudStore'
import { useRecords } from '../ui/RecordsRoom'
import { registerGameState } from '../debug/testHooks'
import { audioCtx, mixState, setMenu, updateDucks } from './mixer'
import { musicDirector, musicState, playMusic, type Area } from './music'
import { loadSamples } from './samples'
import { farmCalls } from './farmCalls'

/** The farmstead: house, barns, workshop, yard games. */
const HOME = { x: -130, z: -555, r: 160 }

/**
 * Runs the music director (music.ts) and the farm animals' calls (farmCalls.ts) a few
 * times a second from where the camera is, and tells the mixer when a menu is open.
 */
export function Soundtrack({ hm }: { hm: Heightmap }) {
  const cover = useMemo(() => coverGrid(hm), [hm])
  const acc = useRef(0)
  const clock = useRef(0)

  useEffect(() => {
    // Samples decode in the background once the audio exists (first click or key).
    const wake = () => { if (audioCtx()) loadSamples() }
    wake()
    window.addEventListener('pointerdown', wake, { once: true })
    window.addEventListener('keydown', wake, { once: true })
    const off = registerGameState('sound', () => ({ music: { ...musicState }, mix: { ...mixState, duck: { ...mixState.duck } } }))
    return () => {
      off?.()
      window.removeEventListener('pointerdown', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [])

  const areaOf = (x: number, z: number): Area => {
    if (lightingAt(useTime.getState().hour).night > 0.6) return 'night'
    if (Math.hypot(x - HOME.x, z - HOME.z) < HOME.r) return 'home'
    const w = getWater()
    for (const p of w.ponds) if (Math.hypot(x - p.center[0], z - p.center[1]) < Math.max(p.radius[0], p.radius[1]) + 35) return 'water'
    for (const c of w.creeks) for (let i = 0; i < c.points.length; i += 3) {
      if (Math.hypot(c.points[i][0] - x, c.points[i][1] - z) < 25) return 'water'
    }
    return cover(x, z) >= 2 ? 'woods' : 'fields'
  }

  useFrame(({ camera }, dt) => {
    clock.current += Math.min(dt, 0.25)
    acc.current += dt
    if (acc.current < 0.4) return
    const step = acc.current
    acc.current = 0
    const { x, z } = camera.position
    // Menus hold the music and outdoors down.
    setMenu(usePause.getState().open || useHud.getState().mapOpen)
    updateDucks()
    const run = activeRun()
    const change = musicDirector({
      now: clock.current,
      area: areaOf(x, z),
      game: run ? { place: run.spec.place, id: run.spec.id, phase: run.phase } : null,
      title: useTitle.getState().open,
      records: useRecords.getState().open,
    })
    if (change) playMusic(change, () => clock.current)
    farmCalls(camera, clock.current, step, useTime.getState().hour)
  })

  return null
}
