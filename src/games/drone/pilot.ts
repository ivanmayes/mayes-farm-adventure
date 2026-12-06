/**
 * Who is flying the drone. While `pilot.active`, the character stands still at
 * the pad (Player.tsx), and Drone.tsx steps the drone and owns the camera.
 * `pilot.sim` is the live drone, made by Drone.tsx (or a Node check).
 */
import type { DroneSim } from './sim'

export type DroneCamera = 'chase' | 'fpv'

export const pilot = {
  active: false,
  sim: null as DroneSim | null,
  camera: 'chase' as DroneCamera,
}

export function startPiloting() {
  pilot.active = true
}

export function stopPiloting() {
  pilot.active = false
}
