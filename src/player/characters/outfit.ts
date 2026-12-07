import * as THREE from 'three'
import { OUTFIT_TIME } from './stylize'

/**
 * Outfit colour sets: the same clothes in other colours. Each cartoon kid has a mask next to its GLB
 * (<id>-outfit.png from scripts/blender/kids/kid.py KID_MASK): red = shirt, green = pants, blue = shoes,
 * each holding the cloth's shading. The toon material (stylize.ts toonify) swaps the colours where the mask says.
 * Characters without a mask (the mannequin, the plain kids) just keep their clothes.
 */
export interface Outfit {
  id: string
  name: string
  shirt: string
  pants: string
  shoes: string
  rainbow?: boolean
}

export const OUTFITS: Outfit[] = [
  { id: 'outfit-sunset', name: 'Sunset outfit', shirt: '#f2873a', pants: '#7b3a6c', shoes: '#ffd34d' },
  { id: 'outfit-forest', name: 'Forest outfit', shirt: '#3f9150', pants: '#6e4c2c', shoes: '#39452f' },
  { id: 'outfit-night', name: 'Night outfit', shirt: '#2a3170', pants: '#161935', shoes: '#cfd6ff' },
  { id: 'outfit-rainbow', name: 'Rainbow outfit', shirt: '#ff5d8f', pants: '#3a6fd8', shoes: '#ffe14d', rainbow: true },
]
export const outfitById = (id: string | null | undefined) => OUTFITS.find((o) => o.id === id) ?? null

/** Characters that have a mask file. */
export const HAS_OUTFITS = new Set(['cora', 'roland', 'amirah'])

const masks = new Map<string, THREE.Texture>()
function maskFor(character: string) {
  let t = masks.get(character)
  if (!t) {
    t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}models/characters/${character}-outfit.png`)
    t.flipY = false
    t.colorSpace = THREE.NoColorSpace
    t.magFilter = t.minFilter = THREE.NearestFilter
    t.generateMipmaps = false
    masks.set(character, t)
  }
  return t
}

interface OutfitUniforms { uOutfitMask: { value: THREE.Texture }; uOutfitOn: { value: number }; uShirt: { value: THREE.Color }; uPants: { value: THREE.Color }; uShoes: { value: THREE.Color }; uRainbow: { value: number } }

/** Dress a model (made toon by toonify) in an outfit, or back in its own clothes with null. */
export function setOutfit(model: THREE.Object3D, character: string, outfit: Outfit | null) {
  const on = outfit && HAS_OUTFITS.has(character) ? outfit : null
  model.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const mat = m as THREE.MeshStandardMaterial
      const u = mat.userData.outfit as OutfitUniforms | undefined
      if (!u) continue
      if (mesh.name === 'Skirt' || mat.name === 'Dress') {
        // the dress skirt is its own little mesh with painted-in colours: tint it as the shirt
        mat.vertexColors = !on
        mat.color.set(on ? (on.rainbow ? '#b455d6' : on.shirt) : '#ffffff')
        mat.needsUpdate = true
        continue
      }
      if (!mat.map || mesh.name !== 'Kid') continue
      u.uOutfitOn.value = on ? 1 : 0
      if (!on) continue
      u.uOutfitMask.value = maskFor(character)
      u.uShirt.value.set(on.shirt)
      u.uPants.value.set(on.pants)
      u.uShoes.value.set(on.shoes)
      u.uRainbow.value = on.rainbow ? 1 : 0
    }
  })
}

/** Keeps the rainbow moving. Call once per frame from whoever draws a character. */
export function tickOutfits(dt: number) {
  OUTFIT_TIME.value += Math.min(dt, 0.1)
}
