/**
 * Medal times per course and ride. The base is the check bot's clean Normal run
 * (npm run check:race prints them); gold is the bot plus 12%, silver gold x 1.2,
 * bronze gold x 1.45, so a kid who keeps going gets bronze and the bot's line wins gold.
 */
import type { CourseId, RideId } from './courses'

/** Bot seconds, from `npm run check:race -- bot` (2026-12-06). */
export const MEDAL_BASE: Record<CourseId, Partial<Record<RideId, number>>> = {
  dash: { foot: 42, atv: 29.2, pickup: 27.5, tractor: 34.5 },
  creek: { foot: 90.9, atv: 52.9, pickup: 48.5, tractor: 68.4 },
  rally: { foot: 184.1, atv: 114.7, pickup: 123, tractor: 149.3 },
  tour: { foot: 288.3, atv: 160.6, pickup: 129.5, tractor: 221.1 },
}

export type Medal = 'gold' | 'silver' | 'bronze'
export function medalTimes(course: CourseId, ride: RideId) {
  const base = MEDAL_BASE[course][ride] ?? 0
  const gold = base * 1.12
  return { gold, silver: gold * 1.2, bronze: gold * 1.45 }
}
export function medalFor(course: CourseId, ride: RideId, time: number): Medal | null {
  if (!MEDAL_BASE[course][ride]) return null
  const m = medalTimes(course, ride)
  return time <= m.gold ? 'gold' : time <= m.silver ? 'silver' : time <= m.bronze ? 'bronze' : null
}
