/**
 * What the race HUD (src/ui/RaceHud.tsx) shows: the gate pips, how far round you and your
 * ghost are, the split flash at each gate and the medal at the finish. race.ts writes it.
 */
import { create } from 'zustand'
import type { Medal } from './medals'

export interface RaceFlash {
  /** "Gate 5 of 16", "Last lap!", "Finish!" */
  label: string
  /** The split against your best ("-1.4"), or the clock when there's no best yet. */
  value: string
  tone: 'ahead' | 'behind' | 'even'
  at: number
}

export interface RaceHud {
  on: boolean
  /** Gates on one lap, and how many laps. */
  perLap: number
  laps: number
  lap: number
  /** Gates passed on this lap. */
  next: number
  /** How far round, 0..1: you, and your best run's ghost (null: no ghost yet). */
  you: number
  ghost: number | null
  flash: RaceFlash | null
  medal: { kind: Medal | null; time: string; dad: boolean; best: boolean; at: number } | null
}

export const useRaceHud = create<RaceHud>(() => ({
  on: false, perLap: 0, laps: 1, lap: 0, next: 0, you: 0, ghost: null, flash: null, medal: null,
}))
