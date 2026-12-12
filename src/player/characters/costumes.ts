import type { Bottom, Look, Top } from './attire'
import { OUTFITS, type Outfit } from './outfit'

/**
 * Costumes: a whole look in one pick, the silly prizes for the hard achievements. A costume dresses the body
 * (attire.ts), usually puts something on the head (headwear.ts), and takes the place of the shirt, pants and
 * hat you had picked while it is on. The four colour sets from before (outfit.ts) are costumes too.
 */
export interface Costume {
  id: string
  name: string
  /** Dot colours for the dressing room. */
  swatch: [string, string]
  look?: Look
  head?: string
  /** One of the older colour sets: the kid's own clothes, recoloured. */
  colours?: Outfit
}

const top = (t: Omit<Top, 'id' | 'name'>): Top => ({ id: '', name: '', ...t })
const bottom = (b: Omit<Bottom, 'id' | 'name'>): Bottom => ({ id: '', name: '', ...b })

export const COSTUMES: Costume[] = [
  {
    id: 'suit-space', name: 'Spacesuit', swatch: ['#f4f6fa', '#ff7a2e'], head: 'head-space',
    look: {
      top: top({ a: '#f4f6fa', b: '#ff7a2e', pattern: 'suit', sleeve: 1, hem: 0.06, decal: { emoji: '🚀', color: '#ff7a2e', width: 0.34 } }),
      bottom: bottom({ a: '#f4f6fa', b: '#ff7a2e', pattern: 'suit', length: 1 }),
      shoes: '#9aa3ad', gloves: '#ff7a2e',
    },
  },
  {
    id: 'suit-cow', name: 'Cow suit', swatch: ['#f7f3ee', '#1d1b1b'], head: 'head-cow',
    look: {
      top: top({ a: '#f7f3ee', b: '#1d1b1b', pattern: 'cow', sleeve: 1, hem: 0.06 }),
      bottom: bottom({ a: '#f7f3ee', b: '#1d1b1b', pattern: 'cow', length: 1 }),
      shoes: '#1d1b1b', gloves: '#1d1b1b',
    },
  },
  {
    id: 'suit-knight', name: 'Knight armour', swatch: ['#9aa3ad', '#c9262c'], head: 'head-knight',
    look: {
      top: top({ a: '#aab3bd', b: '#59616b', pattern: 'armor', sleeve: 1, hem: 0.08, decal: { shape: 'star', color: '#c9262c', width: 0.3 } }),
      bottom: bottom({ a: '#8f98a3', b: '#4b525b', pattern: 'armor', length: 1 }),
      shoes: '#4b525b', gloves: '#8f98a3',
    },
  },
  {
    id: 'suit-chicken', name: 'Chicken suit', swatch: ['#fbf7ea', '#f6a21e'], head: 'head-chicken',
    look: {
      top: top({ a: '#fbf7ea', b: '#efe7cf', pattern: 'dots', sleeve: 1, hem: 0.1 }),
      bottom: bottom({ a: '#f6a21e', b: '#ffd25a', pattern: 'hstripes', length: 1 }),
      shoes: '#f6a21e', gloves: '#fbf7ea',
    },
  },
  {
    id: 'suit-hero', name: 'Superhero suit', swatch: ['#2447b8', '#e23b3b'], head: 'head-mask',
    look: {
      top: top({ a: '#2447b8', b: '#e23b3b', pattern: 'solid', sleeve: 1, hem: 0.04, decal: { shape: 'bolt', color: '#ffd92e', width: 0.42 } }),
      bottom: bottom({ a: '#2447b8', b: '#e23b3b', pattern: 'solid', length: 1, cuff: true }),
      shoes: '#e23b3b', gloves: '#e23b3b',
    },
  },
  ...OUTFITS.map((o): Costume => ({ id: o.id, name: o.name, swatch: [o.shirt, o.pants], colours: o })),
]
export const costumeById = (id: string | null | undefined) => COSTUMES.find((c) => c.id === id) ?? null
