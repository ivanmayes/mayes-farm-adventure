import { create } from 'zustand'
import { isUnlocked } from '../../games/unlocks'
import { characterById } from './index'
import { HAS_OUTFITS, outfitById, type Outfit } from './outfit'

/**
 * Things a kid can wear on top of their character: a scarf or a cape (one at a time), each with a ribbon
 * trail in its colour when they run fast. The score boards decide who has earned which
 * (src/games/unlocks.ts, by the character's name); this file is what they are and who wears what.
 *
 *   farm.cosmetics.v1 = { "<character id>": "scarf-red" | "", "<character id>:outfit": "outfit-night" | "" }
 */
export const COSMETIC_IDS = [
  'scarf-red', 'scarf-blue', 'scarf-gold',
  'cape-red', 'cape-blue', 'cape-green', 'cape-gold',
  'outfit-sunset', 'outfit-forest', 'outfit-night', 'outfit-rainbow',
] as const
export type CosmeticId = (typeof COSMETIC_IDS)[number]

export interface Wearable {
  id: CosmeticId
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
const SIGNATURE: Record<string, CosmeticId> = { cora: 'scarf-red', roland: 'cape-blue', amirah: 'scarf-red' }

const KEY = 'farm.cosmetics.v1'
function read(): Record<string, string> {
  try {
    const v = JSON.parse((typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

export const useCosmetics = create<{ worn: Record<string, string>; wear: (character: string, id: CosmeticId | '', slot?: 'item' | 'outfit') => void }>((set, get) => ({
  worn: read(),
  wear(character, id, slot = 'item') {
    const worn = { ...get().worn, [slot === 'outfit' ? `${character}:outfit` : character]: id }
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

/** The outfit colours this character has on, or null for their own clothes. */
export function outfitOf(character: string, worn: Record<string, string>): Outfit | null {
  const o = outfitById(worn[`${character}:outfit`])
  return o && HAS_OUTFITS.has(character) && canWear(character, o.id) ? o : null
}
