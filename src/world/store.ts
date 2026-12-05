import { create } from 'zustand'
import type { Heightmap } from '../terrain/heightmap'

export type CameraMode = 'fly' | 'tour'

interface WorldState {
  heightmap: Heightmap | null
  setHeightmap: (hm: Heightmap) => void

  mode: CameraMode
  setMode: (m: CameraMode) => void

  /** Base flying speed in m/s (scroll wheel changes it). */
  speed: number
  setSpeed: (s: number) => void

  /** Bumped to ask the camera to jump back to the start view. */
  resetToken: number
  reset: () => void

  /** Touch input, written by the on-screen joystick. x: strafe, y: forward. */
  touchMove: { x: number; y: number }
  touchLift: number
}

export const useWorld = create<WorldState>((set) => ({
  heightmap: null,
  setHeightmap: (heightmap) => set({ heightmap }),
  mode: 'tour',
  setMode: (mode) => set({ mode }),
  speed: 20,
  setSpeed: (speed) => set({ speed: Math.min(Math.max(speed, 2), 200) }),
  resetToken: 0,
  reset: () => set((s) => ({ resetToken: s.resetToken + 1, mode: 'fly' })),
  touchMove: { x: 0, y: 0 },
  touchLift: 0,
}))

/** Non-reactive access for per-frame code. */
export const world = () => useWorld.getState()
