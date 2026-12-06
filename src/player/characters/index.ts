/**
 * Playable characters. Family members are built in headless Blender from MPFB 2 bodies
 * (scripts/blender/build_character.py, `npm run models:characters`) on a copy of the Quaternius
 * mannequin's skeleton: same bone names and orientations, their own bone lengths. So they all play
 * the mannequin's animations (public/models/mannequin.glb) through retargetClips().
 */
export interface CharacterDef {
  id: string
  name: string
  /** GLB with the mesh and skeleton. */
  url: string
  /** Visual scale of the model (the physics capsule stays the same). Built characters are life size: 1. */
  scale: number
  /** Tint the plain mannequin's materials (only for the mannequin itself). */
  tintMannequin?: boolean
  /** Has its own bone lengths (built in Blender): play the clips through retargetClips(). */
  ownSkeleton?: boolean
  /** Painted-texture character: matte, slightly self-lit (stylize()). */
  painted?: boolean
}

const base = import.meta.env.BASE_URL
export const MANNEQUIN_URL = `${base}models/mannequin.glb`

export const CHARACTERS: CharacterDef[] = [
  { id: 'explorer', name: 'Explorer', url: MANNEQUIN_URL, scale: 1, tintMannequin: true },
  { id: 'cora', name: 'Cora', url: `${base}models/characters/cora.glb`, scale: 1, ownSkeleton: true },
  { id: 'cora-a', name: 'Cora (3D scan)', url: `${base}models/characters/cora-a.glb`, scale: 1, ownSkeleton: true, painted: true },
  { id: 'roland', name: 'Roland', url: `${base}models/characters/roland.glb`, scale: 1, ownSkeleton: true, painted: true },
  { id: 'cora-k', name: 'Cora (cartoon)', url: `${base}models/characters/cora-k.glb`, scale: 1, ownSkeleton: true },
  { id: 'roland-k', name: 'Roland (cartoon)', url: `${base}models/characters/roland-k.glb`, scale: 1, ownSkeleton: true },
  { id: 'kid-a', name: 'Kid A', url: `${base}models/characters/kid-a.glb`, scale: 1, ownSkeleton: true },
  { id: 'kid-b', name: 'Kid B', url: `${base}models/characters/kid-b.glb`, scale: 1, ownSkeleton: true },
  { id: 'kid-c', name: 'Kid C', url: `${base}models/characters/kid-c.glb`, scale: 1, ownSkeleton: true },
  { id: 'kid-d', name: 'Kid D', url: `${base}models/characters/kid-d.glb`, scale: 1, ownSkeleton: true },
]

export const characterById = (id: string) => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]
