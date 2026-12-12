import { create } from 'zustand'
import { isUnlocked } from '../../games/unlocks'
import { characterById } from './index'
import { HAS_OUTFITS, type Outfit } from './outfit'
import { BOTTOMS, CAN_DRESS, TOPS, bottomById, topById, type Look } from './attire'
import { HEADWEAR, headwearById, type Headwear } from './headwear'
import { COSTUMES, costumeById, type Costume } from './costumes'

/**
 * Everything a kid can put on, and who has what on:
 *   neck      a scarf or a cape, with a ribbon trail when they run fast (wearable.ts)
 *   top       a shirt (attire.ts)
 *   bottom    pants or shorts (attire.ts)
 *   head      a bow, headband, hat or helmet (headwear.ts)
 *   costume   a whole silly look that takes over top, bottom and head while it's on (costumes.ts)
 * The score boards decide who has earned which (src/games/unlocks.ts, by the character's name).
 *
 *   farm.cosmetics.v1 = { "<character>": "scarf-red", "<character>:top": "top-newyork", "<character>:bottom": ...,
 *                         "<character>:head": ..., "<character>:outfit": "suit-space" }   ("" = nothing)
 */
const NECK_IDS = ['scarf-red', 'scarf-blue', 'scarf-gold', 'cape-red', 'cape-blue', 'cape-green', 'cape-gold'] as const
export const COSMETIC_IDS: readonly string[] = [
  ...NECK_IDS,
  ...COSTUMES.map((c) => c.id),
  ...TOPS.map((t) => t.id),
  ...BOTTOMS.map((t) => t.id),
  ...HEADWEAR.map((t) => t.id),
]
export type CosmeticId = string
export type Slot = 'item' | 'outfit' | 'top' | 'bottom' | 'head'
const slotKey = (character: string, slot: Slot) => (slot === 'item' ? character : `${character}:${slot}`)

export interface Wearable {
  id: (typeof NECK_IDS)[number]
  name: string
  kind: 'scarf' | 'cape'
  color: string
  /** Second colour: the cape's lining, the scarf's stripe. */
  accent: string
  trail: string
  shiny?: boolean
}

export const WEARABLES: Wearable[] = [
  { id: 'scarf-red', name: 'Red scarf', kind: 'scarf', color: '#d8322e', accent: '#f6e9d2', trail: '#ff7a5c' },
  { id: 'scarf-blue', name: 'Blue scarf', kind: 'scarf', color: '#2f6fd6', accent: '#e8f1ff', trail: '#7fc0ff' },
  { id: 'scarf-gold', name: 'Gold scarf', kind: 'scarf', color: '#e9b320', accent: '#fff3b8', trail: '#ffe066', shiny: true },
  { id: 'cape-red', name: 'Red cape', kind: 'cape', color: '#c9262c', accent: '#7d1420', trail: '#ff6b5e' },
  { id: 'cape-blue', name: 'Blue cape', kind: 'cape', color: '#2a5fcf', accent: '#17357f', trail: '#6fb4ff' },
  { id: 'cape-green', name: 'Green cape', kind: 'cape', color: '#2f9a4c', accent: '#17592b', trail: '#8dffa0' },
  { id: 'cape-gold', name: 'Gold cape', kind: 'cape', color: '#eab72a', accent: '#a86a10', trail: '#fff08a', shiny: true },
]
export const wearableById = (id: string | null | undefined) => WEARABLES.find((w) => w.id === id) ?? null

/** What each kid starts out wearing (both are free for everyone). */
const SIGNATURE: Record<string, string> = { cora: 'scarf-red', roland: 'cape-blue', amirah: 'scarf-red' }

const KEY = 'farm.cosmetics.v1'
function read(): Record<string, string> {
  try {
    const v = JSON.parse((typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

export const useCosmetics = create<{ worn: Record<string, string>; wear: (character: string, id: CosmeticId | '', slot?: Slot) => void }>((set, get) => ({
  worn: read(),
  wear(character, id, slot = 'item') {
    const worn = { ...get().worn, [slotKey(character, slot)]: id }
    set({ worn })
    try {
      localStorage.setItem(KEY, JSON.stringify(worn))
    } catch {
      /* storage blocked: the choice lasts this visit */
    }
  },
}))

/** Has this character earned it? (#wear=all in the address unlocks everything, for trying things on.) */
export const canWear = (character: string, id: string) =>
  (typeof location !== 'undefined' && location.hash.includes('wear=all')) || isUnlocked(characterById(character).name, id)

/** The scarf or cape this character has on, or null. Falls back to nothing if it is no longer unlocked. */
export function wornBy(character: string, worn: Record<string, string>): Wearable | null {
  const id = character in worn ? worn[character] : (SIGNATURE[character] ?? '')
  const w = wearableById(id)
  return w && canWear(character, w.id) ? w : null
}

/** The costume this character has on (a silly suit or a colour set), or null. */
export function costumeOf(character: string, worn: Record<string, string>): Costume | null {
  const c = costumeById(worn[`${character}:outfit`])
  if (!c || !canWear(character, c.id)) return null
  return (c.colours ? HAS_OUTFITS : CAN_DRESS).has(character) ? c : null
}

/** The colour set this character has on, or null (the older kind of outfit; costumeOf covers both). */
export function outfitOf(character: string, worn: Record<string, string>): Outfit | null {
  return costumeOf(character, worn)?.colours ?? null
}

/** Everything a character has on right now, costume applied. */
export interface Wearing {
  neck: Wearable | null
  costume: Costume | null
  colours: Outfit | null
  look: Look
  head: Headwear | null
}
export function wearingOf(character: string, worn: Record<string, string>): Wearing {
  const costume = costumeOf(character, worn)
  const pick = <T extends { id: string }>(slot: Slot, find: (id: string | undefined) => T | null) => {
    const x = find(worn[slotKey(character, slot)])
    return x && canWear(character, x.id) ? x : null
  }
  const dress = CAN_DRESS.has(character)
  const top = dress ? pick('top', topById) : null
  const bottom = dress ? pick('bottom', bottomById) : null
  const head = pick('head', headwearById)
  return {
    neck: wornBy(character, worn),
    costume,
    colours: costume?.colours ?? null,
    look: costume?.look ?? (costume?.colours ? { top: null, bottom: null } : { top, bottom }),
    head: costume?.look ? headwearById(costume.head) : head,
  }
}
/** A short text of what is on, so a component can tell when to redress. */
export const wearingKey = (w: Wearing) => [w.neck?.id, w.costume?.id, w.look.top?.id, w.look.bottom?.id, w.head?.id].join('|')
