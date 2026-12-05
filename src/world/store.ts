import { create } from 'zustand'
import type { Heightmap } from '../terrain/heightmap'

/**
 * walk: you control the character (on foot, swimming or flying).
 * free: the phase 1 spectator camera, flies through everything.
 * tour: automatic flight over the farm.
 */
export type CameraMode = 'walk' | 'free' | 'tour'

/** What the character is doing, shown in the HUD. */
export type PlayerStatus = 'idle' | 'walking' | 'jogging' | 'sprinting' | 'crouching' | 'jumping' | 'falling' | 'wading' | 'swimming' | 'flying' | 'emote'

interface WorldState {
  heightmap: Heightmap | null
  setHeightmap: (hm: Heightmap) => void

  mode: CameraMode
  setMode: (m: CameraMode) => void

  /** Base flying speed in m/s for the free camera (scroll wheel changes it). */
  speed: number
  setSpeed: (s: number) => void

  /** Bumped to ask the camera / character to go back to the start. */
  resetToken: number
  reset: () => void

  /** Touch input, written by the on-screen joystick. x: strafe, y: forward. */
  touchMove: { x: number; y: number }
  touchLift: number

  /** Character state for the HUD (written a few times a second, not every frame). */
  status: PlayerStatus
  flying: boolean
  /** Show skeleton, capsule and nearby colliders. */
  debug: boolean
  toggleDebug: () => void
  gamepad: string
}

export const useWorld = create<WorldState>((set) => ({
  heightmap: null,
  setHeightmap: (heightmap) => set({ heightmap }),
  mode: 'walk',
  setMode: (mode) => set({ mode }),
  speed: 20,
  setSpeed: (speed) => set({ speed: Math.min(Math.max(speed, 2), 200) }),
  resetToken: 0,
  reset: () => set((s) => ({ resetToken: s.resetToken + 1, mode: 'walk' })),
  touchMove: { x: 0, y: 0 },
  touchLift: 0,
  status: 'idle',
  flying: false,
  debug: false,
  toggleDebug: () => set((s) => ({ debug: !s.debug })),
  gamepad: '',
}))

/** Non-reactive access for per-frame code. */
export const world = () => useWorld.getState()
