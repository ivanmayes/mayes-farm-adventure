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

export const playerRequests = {
  clip: '' as string,
  /** Seconds the player can't move (sitting on the swing, a cutscene beat). */
  freeze: 0,
  /** Right hand, world space (written by Player.tsx). */
  hand: new THREE.Vector3(),
  /** Turn to this heading this frame (Player clears it), or null. */
  face: null as number | null,
  /** Show this point off: the camera swings round in front of the player and looks at it, this frame (Player clears it). A caught fish. */
  showcase: null as THREE.Vector3 | null,
}

export function playClip(name: string) {
  playerRequests.clip = name
}

export function freezePlayer(seconds: number) {
  playerRequests.freeze = Math.max(playerRequests.freeze, seconds)
}
