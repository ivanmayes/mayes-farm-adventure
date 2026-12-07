/**
 * What games can ask of the player character without touching Player.tsx:
 * play a one-shot clip (a swing, a cheer), or freeze movement for a moment.
 *   playClip('Melee_Hook')      playClip('Yes')
 * Clip names: see scripts/build-mannequin.ts.
 *
 * The player also publishes where its right hand is each frame (`hand`), for
 * things held in it (the fishing rod), and a game can turn the player to face
 * a heading for one frame with `face` (radians, 0 = +z, like motion facing).
 */
import * as THREE from 'three'
import type { VehicleSim } from '../vehicles/sim'

export const playerRequests = {
  clip: '' as string,
  /** Seconds the player can't move (sitting on the swing, a cutscene beat). */
  freeze: 0,
  /** Right hand, world space (written by Player.tsx). */
  hand: new THREE.Vector3(),
  /** Turn to this heading this frame (Player clears it), or null. */
  face: null as number | null,
  /** Race rules while set: no flying (F, pad Y, double jump), and sprint without holding Shift. */
  noFly: false,
  autoSprint: false,
  /** Stand still (a shooting line): no walking, jumping or flying, but you can still turn, aim and fire. */
  planted: false,
  /** Put the player in this vehicle (out of any other) on the next frame; Player clears it. */
  enter: null as VehicleSim | null,
  /** Get out of whatever vehicle you're in on the next frame (a race's ride going home); Player clears it. */
  exit: false,
  /** Show this point off: the camera swings round in front of the player and looks at it, this frame (Player clears it). A caught fish. */
  showcase: null as THREE.Vector3 | null,
  /** Turn the third-person camera to this view once (Player clears it): yaw as the camera's, pitch in radians. */
  view: null as { yaw: number; pitch: number } | null,
  /** Frame the action this frame (Player clears it): the camera stays behind you but looks
   *  partway toward `at`, tilts down to `pitch` (radians, negative = looking down) and sits `dist` back. The bobber. */
  focus: null as { at: THREE.Vector3; pitch: number; dist: number } | null,
  /** Hold this looping clip this frame instead of idling (Player clears it): holding a caught fish up. */
  pose: '' as string,
  /** Camera shake, metres; Player.tsx jitters the camera by it and lets it die away. A mallet bonk. */
  shake: 0,
}

export function playClip(name: string) {
  playerRequests.clip = name
}

export function freezePlayer(seconds: number) {
  playerRequests.freeze = Math.max(playerRequests.freeze, seconds)
}
