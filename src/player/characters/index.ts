/**
 * Playable characters. Every one is skinned to the same Quaternius mannequin rig, so they all
 * use the mannequin's animations (public/models/mannequin.glb). Add a family member by adding a
 * spec in specs.ts, running `npm run models:characters`, and listing them here.
 */
export interface CharacterDef {
  id: string
  name: string
  /** GLB with the mesh and skeleton. */
  url: string
  /** Visual scale of the model (the physics capsule stays the same). */
  scale: number
  /** Tint the plain mannequin's materials (only for the mannequin itself). */
  tintMannequin?: boolean
}

const base = import.meta.env.BASE_URL
export const MANNEQUIN_URL = `${base}models/mannequin.glb`

export const CHARACTERS: CharacterDef[] = [
  { id: 'explorer', name: 'Explorer', url: MANNEQUIN_URL, scale: 1, tintMannequin: true },
  { id: 'cora', name: 'Cora', url: `${base}models/characters/cora.glb`, scale: 0.78 },
]

export const characterById = (id: string) => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]
