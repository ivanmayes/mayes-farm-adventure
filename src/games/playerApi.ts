/**
 * What games can ask of the player character without touching Player.tsx:
 * play a one-shot clip (a swing, a cheer), or freeze movement for a moment.
 *   playClip('Melee_Hook')      playClip('Yes')
 * Clip names: see scripts/build-mannequin.ts.
 */
export const playerRequests = {
  clip: '' as string,
  /** Seconds the player can't move (sitting on the swing, a cutscene beat). */
  freeze: 0,
}

export function playClip(name: string) {
  playerRequests.clip = name
}

export function freezePlayer(seconds: number) {
  playerRequests.freeze = Math.max(playerRequests.freeze, seconds)
}
