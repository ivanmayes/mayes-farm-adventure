/**
 * Who is in the shared farm, for the HUD and the character picker (zustand, set on network
 * messages only, never per frame).
 */
import { useMemo } from 'react'
import { create } from 'zustand'
import type { Lobby, PlayerId, PlayerInfo } from './protocol'

export interface NetState {
  /** Connected to a room (false when playing alone). */
  connected: boolean
  me: PlayerId
  players: Record<PlayerId, PlayerInfo>
  /** Vehicle index -> driver. */
  seats: Record<number, PlayerId>
  /** Vehicle index -> passenger. */
  riders: Record<number, PlayerId>
  lobbies: Record<string, Lobby>
}

export const useNet = create<NetState>(() => ({ connected: false, me: '', players: {}, seats: {}, riders: {}, lobbies: {} }))

/** Other people in the farm. */
export const others = (s: NetState = useNet.getState()) => Object.values(s.players).filter((p) => p.id !== s.me)

/** Characters other people are playing. */
export function takenCharacters(s: NetState = useNet.getState()) {
  return new Set(others(s).map((p) => p.character).filter(Boolean))
}

/** The id of whoever plays a character, or null. */
export function whoPlays(character: string, s: NetState = useNet.getState()) {
  return others(s).find((p) => p.character === character)?.id ?? null
}

/** React: the characters other people are playing (re-renders only when that list changes). */
export function useTakenCharacters(): ReadonlySet<string> {
  const key = useNet((s) => others(s).map((p) => p.character).filter(Boolean).sort().join(','))
  return useMemo(() => new Set(key ? key.split(',') : []), [key])
}
