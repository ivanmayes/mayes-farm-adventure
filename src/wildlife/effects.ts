/**
 * Little bits of life around the animals, drawn with the shared games effects
 * (src/games/fx.ts): dust and grass clods kicked up by bolting deer and elk, a puff of feathers
 * when birds flush, rings on the water where a heron wades or a frog plops in.
 * Only near the player (the shared pool is small).
 */
import { fx, juice } from '../games/fx'
import { sampleHeight, type Heightmap } from '../terrain/heightmap'
import { waterLevelAt } from '../world/water'
import type { Agent } from './brain'

/** Effects only this close to the player, metres. */
const RANGE = 55
/** A running animal kicks dust this often, seconds. */
const DUST_EVERY = 0.22

const next = new WeakMap<Agent, number>()

/** Call once a frame after the brains have run (near animals think every frame, so events last one frame). */
export function animalFx(agents: readonly Agent[], px: number, pz: number, now: number, hm: Heightmap, tintOf: (a: Agent) => string) {
  for (const a of agents) {
    if (!a.present) continue
    const dx = a.x - px, dz = a.z - pz
    if (dx * dx + dz * dz > RANGE * RANGE) continue
    const sp = a.sp
    const ground = sampleHeight(hm, a.x, a.z)
    const water = waterLevelAt(a.x, a.z)
    const wet = water > ground - 0.05

    // A frog plopping into the pond.
    if (a.event === 'flee' && sp.special === 'plop') { fx.splash(a.x, Math.max(water, ground), a.z, 0.35); continue }
    // Flushed birds: a puff of feathers in their colour.
    if (a.event === 'flee' && sp.body === 'bird') { juice.sparkles(a.x, ground + a.lift + 0.3, a.z, 6, tintOf(a), 1.2); continue }
    if (a.hidden || a.lift > 0.5) continue

    const t = next.get(a) ?? 0
    if (now < t) continue
    if (wet && a.speed > 0.2) {
      // Wading (herons, anything crossing a ford): rings spread round its legs.
      fx.ripple(a.x, water, a.z, 0.35 + sp.length * 0.2)
      next.set(a, now + 0.6)
    } else if (a.verb === 'run' && sp.length >= 1 && (a.speed > 3 || a.event === 'flee')) {
      // Bolting deer and elk throw up dust behind them; the first bound is the biggest.
      const back = sp.length * 0.4
      const bx = a.x - Math.sin(a.heading) * back, bz = a.z - Math.cos(a.heading) * back
      const by = sampleHeight(hm, bx, bz) + 0.1
      fx.puff(bx, by, bz, a.event === 'flee' ? 0.8 : 0.45)
      // Torn-up turf flies off the first bound.
      if (a.event === 'flee') juice.clods(bx, by, bz, 7, '#5d6b32', 2.2)
      next.set(a, now + DUST_EVERY)
    }
  }
}
