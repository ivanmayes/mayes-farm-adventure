/**
 * What the climbing HUD (src/ui/ClimbHud.tsx) shows. `useClimbHud` changes only when a climb starts or
 * ends (the route's height and rest ledges); `climbLive` is written every frame by the 3D side
 * (ClimbHelp.tsx: where the climber is on screen, grip, height) and read by the HUD's own animation loop,
 * so nothing re-renders 60 times a second.
 */
import { create } from 'zustand'

export const useClimbHud = create<{ on: boolean; height: number; rests: number[]; name: string }>(() => ({ on: false, height: 0, rests: [], name: '' }))

export const climbLive = {
  /** Screen position (CSS px) for the grip ring: beside the climber's shoulder. */
  x: 0, y: 0, visible: false,
  /** 0..100. */
  grip: 100,
  resting: false,
  chalk: 0,
  /** Metres up the route (the higher hand). */
  at: 0,
}
