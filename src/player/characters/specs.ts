/**
 * Looks of the family characters. scripts/build-characters.ts turns each spec into
 * public/models/characters/<id>.glb on the shared mannequin rig (npm run models:characters).
 * Colours are linear RGB 0..1; `srgb('#rrggbb')` converts from a picker value.
 *
 * Body paint heights are in the mannequin's bind space: feet at y ≈ -0.94, hips ≈ 0,
 * shoulders ≈ 0.54, top of the head ≈ 0.94. Arms point straight out along x.
 */
export type Rgb = [number, number, number]

export function srgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16)
  const lin = (c: number) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)]
}

export interface CharacterSpec {
  id: string
  /** >1 makes the head bigger than the mannequin's, for children. */
  headScale: number
  /** <1 makes the head rounder (less tall for its width). */
  headRound: number
  /** Thinner than the mannequin: factors for limb thickness, neck thickness, torso width and depth. */
  build?: { limbs: number; neck: number; torsoX: number; torsoZ: number }
  skin: Rgb
  skinShade: Rgb
  eyes: Rgb
  brows: Rgb
  face: { eyeY: number; mouth: Rgb; blush?: Rgb; freckles?: Rgb }
  hair: {
    style: 'braid-left' | 'braid-right' | 'cap'
    color: Rgb
    shade: Rgb
    /** Hairline height (direction y from the head centre) at the middle of the forehead and at the temples. */
    hairline: number
    temple: number
    napeY: number
    braidLength: number
    tie: Rgb
  }
  headband?: { base: Rgb; spot: Rgb; ring: Rgb }
  outfit: {
    shirt: Rgb
    /** |x| where short sleeves end (shoulder ≈ 0.12, elbow ≈ 0.48). */
    sleeveEnd: number
    neckline: number
    /** Half-width of the collar opening. */
    collarX: number
    shirtHem: number
    shorts: Rgb
    shortsFringe?: Rgb
    shortsHem: number
    socks: Rgb
    sockTop: number
    shoes: Rgb
    sole: Rgb
  }
}

export const CHARACTER_SPECS: CharacterSpec[] = [
  {
    // Cora: red braid over her left shoulder, leopard headband, white tee, mint cut-offs, white sneakers.
    id: 'cora',
    headScale: 1.26,
    headRound: 0.86,
    build: { limbs: 0.78, neck: 0.8, torsoX: 0.86, torsoZ: 0.84 },
    skin: srgb('#f3cdb4'),
    skinShade: srgb('#e9b49a'),
    eyes: srgb('#3d4d5c'),
    brows: srgb('#b0603a'),
    face: { eyeY: 0.02, mouth: srgb('#b5525a'), blush: srgb('#f0a39a'), freckles: srgb('#c9805a') },
    hair: {
      style: 'braid-left',
      color: srgb('#c0532a'),
      shade: srgb('#93391b'),
      hairline: 0.5,
      temple: -0.2,
      napeY: -0.62,
      braidLength: 0.2,
      tie: srgb('#f2c4c8'),
    },
    headband: { base: srgb('#c99b5f'), spot: srgb('#7a4f27'), ring: srgb('#21160f') },
    outfit: {
      shirt: srgb('#f4f1e8'),
      sleeveEnd: 0.29,
      neckline: 0.585,
      collarX: 0.075,
      shirtHem: 0.04,
      shorts: srgb('#a8cfae'),
      shortsFringe: srgb('#cfe5cf'),
      shortsHem: -0.2,
      socks: srgb('#fbfbf8'),
      sockTop: -0.8,
      shoes: srgb('#ecebe4'),
      sole: srgb('#d3cec4'),
    },
  },
]
