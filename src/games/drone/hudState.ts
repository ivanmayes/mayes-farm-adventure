/** What the drone's cockpit HUD shows (DroneHud.tsx), written by Drone.tsx every frame while piloting. */
export const droneHud = {
  active: false,
  /** m/s */
  speed: 0,
  /** Metres above the ground. */
  height: 0,
  /** Boost battery 0..1. */
  battery: 1,
  /** Seconds of orb boost left. */
  turbo: 0,
  boosting: false,
  /** A Perfect streak's Turbo: boost is free (the bar goes gold). */
  gold: false,
  /** Clean rings in a row. */
  streak: 0,
  /** The next ring (or the pad) is off screen: which way (radians, 0 = right, PI/2 = up) and how far. */
  arrow: null as { angle: number; dist: number } | null,
}
