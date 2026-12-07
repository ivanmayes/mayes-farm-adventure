import * as THREE from 'three'
import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import type { Heightmap } from '../terrain/heightmap'
import { sampleHeight, slopeDegrees } from '../terrain/heightmap'
import { world } from '../world/store'
import { driveClockFromSteps, runDueTimers } from './clock'

/**
 * Test hooks so Claude and Playwright can check the game without guessing from pixels.
 *
 * Open the game with `?test` in the URL to turn them on. In test mode the render
 * loop is paused and only moves when a test calls `advanceTime`, so every run
 * sees the same frames.
 *
 *   window.render_game_to_text()  JSON snapshot of the game state
 *   window.advanceTime(ms)        step the game forward by ms, at 60 steps a second,
 *                                 drawing only the last step
 *   window.__GAME__.ready         true once the world is loaded and one frame is drawn
 *
 * Timed input and UI (double taps, callouts, the results card) run on the same
 * stepped clock (debug/clock.ts). tests/dogfood/ plays the mini games through these.
 *
 * Other systems add their own state to the snapshot with `registerGameState`,
 * for example the player controller:
 *
 *   registerGameState('player', () => ({ position, grounded, swimming }))
 */

export const TEST_MODE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('test')

/** `?perf` (tools/perf.mjs): a steady pixel ratio and no adaptive quality, so frame times compare fairly. */
export const PERF_MODE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('perf')

/** `?off=grass,animals`: leave scene parts out, to measure what each one costs. */
export const OFF = new Set(typeof location === 'undefined' ? [] : (new URLSearchParams(location.search).get('off') ?? '').split(','))

type StateFn = () => unknown
const extraState = new Map<string, StateFn>()

/** Adds a section to render_game_to_text(). Returns a function that removes it. */
export function registerGameState(key: string, fn: StateFn): () => void {
  extraState.set(key, fn)
  return () => {
    if (extraState.get(key) === fn) extraState.delete(key)
  }
}

const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places

declare global {
  interface Window {
    __GAME__?: { ready: boolean; frames: number }
    render_game_to_text?: () => string
    advanceTime?: (ms: number, draw?: boolean) => number
  }
}

export function TestHooks({ hm }: { hm: Heightmap }) {
  const get = useThree((s) => s.get)

  useEffect(() => {
    if (!TEST_MODE) return
    const game = { ready: false, frames: 0 }
    window.__GAME__ = game

    const step = 1 / 60
    // Double taps, callouts and self-closing cards follow game time, not real time (debug/clock.ts).
    driveClockFromSteps(() => (game.frames * 1000) / 60)
    window.advanceTime = (ms: number, draw = true) => {
      const s = get()
      const steps = Math.max(1, Math.round(ms / 1000 / step))
      // Game logic runs every step, but only the last step is drawn: software
      // WebGL in headless Chromium takes a second or more per frame.
      const render = s.gl.render
      s.gl.render = () => {}
      try {
        for (let i = 0; i < steps; i++) {
          if (i === steps - 1 && draw) s.gl.render = render
          s.advance(s.clock.elapsedTime + step)
          game.frames++
          runDueTimers()
        }
      } finally {
        s.gl.render = render
      }
      return game.frames
    }

    // Draw one frame from another viewpoint (screenshots of a detail, e.g. a climber's hands).
    ;(window as unknown as { renderFrom: (p: number[], t: number[], fov?: number) => void }).renderFrom = (p, t, fov = 40) => {
      const s = get()
      const cam = (s.camera as THREE.PerspectiveCamera).clone()
      cam.fov = fov
      cam.position.set(p[0], p[1], p[2])
      cam.lookAt(t[0], t[1], t[2])
      cam.updateProjectionMatrix()
      s.gl.render(s.scene, cam)
    }

    window.render_game_to_text = () => {
      const { camera, clock } = get()
      const { x, y, z } = camera.position
      const ground = sampleHeight(hm, x, z)
      const w = world()
      const extra: Record<string, unknown> = {}
      for (const [key, fn] of extraState) extra[key] = fn()
      return JSON.stringify({
        time: round(clock.elapsedTime, 3),
        frames: game.frames,
        mode: w.mode,
        speed: round(w.speed),
        camera: {
          position: [round(x), round(y), round(z)],
          aboveGround: round(y - ground),
          groundElevation: round(ground + hm.meta.baseHeight),
          slopeDegrees: round(slopeDegrees(hm, x, z), 1),
        },
        ...extra,
      })
    }

    // Draw the first frame, then tell tests the world is ready.
    window.advanceTime(1000 / 60)
    get().gl.domElement.dataset.ready = '1'
    game.ready = true

    return () => {
      delete window.__GAME__
      delete window.render_game_to_text
      delete window.advanceTime
    }
  }, [get, hm])

  return null
}
