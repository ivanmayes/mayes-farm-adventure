/**
 * Stress settings for benchmarking how far the scene can be pushed (tools/perf.mjs --sweep).
 * Read from the URL once; every value defaults to the normal game.
 *
 *   ?trees=2        forest density multiplier (extra trees placed beside the real ones)
 *   ?understory=3   grass/fern/bush density multiplier
 *   ?near=90        full-detail tree radius, m (game: 45)
 *   ?mid=320        reduced-model tree radius, m, before far cards take over (game: 160)
 *   ?shadow=8192    sun shadow map size (game: 4096); ?shadow=0 turns sun shadows off
 *   ?physics=off    pause the physics world (to measure its cost)
 */
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams()
const num = (k: string) => (q.has(k) ? Number(q.get(k)) : undefined)

export const STRESS = {
  trees: num('trees') ?? 1,
  understory: num('understory') ?? 1,
  near: num('near'),
  mid: num('mid'),
  shadow: num('shadow'),
  physics: q.get('physics') !== 'off',
}
