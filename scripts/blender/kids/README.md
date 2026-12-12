# Cartoon kids (kid-a .. kid-d)

Source: "Kids (avatars)" by TiZeta, CC Attribution, https://sketchfab.com/3d-models/kids-avatars-22ec160c6b594b4bb35aa503f945dbbd
(download the .blend from the model page; it is not in this repo). One mesh holds four kids, each with its own
bone set (prefix A_, B_, C_, D_; C is the red-haired kid).

    python kid.py <unzipped>/source/singleobjectandaction1.blend .cache/characters/mannequin-plain.glb C 1.3 /tmp/kid-C.glb
    npx gltf-transform optimize /tmp/kid-C.glb public/models/characters/kid-c.glb --compress meshopt --texture-compress webp --texture-size 1024

kid.py splits one kid out, swings arms, legs and fingers into our rig's T-pose (torso, head and feet keep their
modelled shape), moves our Quaternius skeleton onto the kid's joints and renames the weights. Run it with the
bpy venv from `npm run models:characters`.

## Family members from a kid

`KID_CFG` (JSON, env) recolours the texture by body region and can add long hair (kidhair.py):

    KID_CFG='{"hair":"0.80,0.27,0.08","shirt":"0.95,0.95,0.95","heart":"0.95,0.45,0.55","pants":"0.55,0.88,0.74","shoes":"0.93,0.93,0.95","iris":"0.25,0.55,0.35","long_hair":{"wave":1,"bottom":0.6}}'   # cora
    KID_CFG='{"hair":"0.50,0.33,0.19","shirt":"0.13,0.17,0.33","heart":"0.13,0.17,0.33","long_sleeves":1,"pants":"0.16,0.17,0.20","trousers":1,"shoes":"0.10,0.55,0.55","iris":"0.35,0.30,0.18","long_hair":{"wave":1.8,"bottom":0.72}}'   # roland

Keys: hair, iris, skin (multiplier), shirt, heart, long_sleeves, pants, trousers, shoes, long_hair {wave, bottom, top,
half_top, half_bot, locks, thick, slope}. Both are built from kid C.

## Long hair v2: one piece, with bounce (Cora and Roland)

The tube locks from `kidhair.py` split from the head when a character leaned into a run. Cora and
Roland now use hair modelled in Blender through the Blender MCP connector (looking at the viewport
after each change): one shell from the crown, a side fringe and locks over the shoulders. The
Blender export is kept in `src/cora-hair-blender.glb` (body without the old cap and fringe + `LongHair`).

```
# hair bones (hair_01..03 + hair_end under Head) and weights; "mirror" flips the parting for Roland.
# It also narrows the hair below the shoulders (TAPER, default 0.5) so elbows pass outside it,
# and lifts it off the back (LIFT, default 0.03 m) so the shirt does not poke through.
node scripts/blender/kids/hairbones.mjs scripts/blender/kids/src/cora-hair-blender.glb /tmp/cora-b.glb
node scripts/blender/kids/hairbones.mjs scripts/blender/kids/src/cora-hair-blender.glb /tmp/roland-b.glb mirror
# Roland: take the textures (KidTex, LongHairTex) from a recoloured kid.py build of Roland
node scripts/blender/kids/swap-textures.mjs /tmp/roland-b.glb <roland from kid.py>.glb /tmp/roland-c.glb
npx gltf-transform optimize /tmp/cora-b.glb public/models/characters/cora.glb --compress meshopt --texture-compress webp --texture-size 1024
npx gltf-transform optimize /tmp/roland-c.glb public/models/characters/roland.glb --compress meshopt --texture-compress webp --texture-size 1024
```

The swing is done at runtime by `src/player/characters/hairSpring.ts`: any character whose GLB has
the `hair_01..hair_end` bones gets it. Watch it with `?characters&only=cora&clip=Sprint_Loop` or
`&shake=1`. A GLB exported from Blender puts a translation on the `root` node; `hairbones.mjs` zeroes it.

## Amirah (4)

```
# 1. her colours on kid C (kid A's brown skin confuses the hair/shirt masks, so darken C's skin instead; "skin" is a multiplier)
KID_CFG='{"hair":"0.10,0.07,0.06","skin":"0.66,0.50,0.40","iris":"0.20,0.11,0.06","shirt":"0.50,0.55,0.33","heart":"0.43,0.48,0.27","pants":"0.50,0.55,0.33","shoes":"0.93,0.92,0.96"}' \
  python -I scripts/blender/kids/kid.py kids.blend mannequin-plain.glb C 1.0 /tmp/amirah-colours.glb
# 2. hairless body + her texture + curly hair (spheres on the scalp, two top puffs) + dress skirt + bigger head
node scripts/blender/kids/amirah.mjs scripts/blender/kids/src/cora-hair-blender.glb /tmp/amirah-colours.glb /tmp/amirah-b.glb
npx gltf-transform optimize /tmp/amirah-b.glb public/models/characters/amirah.glb --compress meshopt --texture-compress webp --texture-size 1024
```

The body is the 1.3 m one, so her registry entry has `scale: 0.77` (about 1 m tall). Env knobs: `HAIR`, `DRESS` (sRGB), `HEAD` (head scale, 1.14).

## Phase 2: eyelids, skirt sway, cartoon shading

- `lids.mjs in.glb out.glb` adds a skin-coloured cap over each eye on the bones `blink_l` / `blink_r`. The game
  (`characters/blink.ts`) keeps them scaled to nothing and shows them for a blink. Knobs: `GROW`, `DROP`, `FWD`, `TURN`.
  Look at it with `?characters&only=cora&blink=1`.
- `amirah.mjs` adds the bone `skirt_sway`; `createSkirtSway()` in `characters/hairSpring.ts` swings it.
- `toon: true` in the registry runs `toonify()` (`characters/stylize.ts`): matte, lifted shadows, rim light.
- `kid.py`: the skin multiplier now only touches skin-hued pixels (socks stay white), and brows take the hair colour.
- Order for a family member: kid.py colours -> hairbones.mjs or amirah.mjs -> swap-textures.mjs -> lids.mjs -> gltf-transform optimize.

## Capes, scarves and the dressing room (runtime only, no Blender)

Nothing here is baked into the GLBs. `src/player/characters/`:

- `cosmetics.ts`: the ids (`COSMETIC_IDS`, shared with `src/games/unlocks.ts`, which decides who has earned what), colours, each kid's starting item, and who wears what (`localStorage farm.cosmetics.v1`). `#wear=all` in the address unlocks everything for trying on.
- `wearable.ts`: the cloth (verlet strips pinned at the shoulders or the nape, kept behind the back plane), the collar or neck loop, and the ribbon trail above ~4 m/s.
- `wind.ts`: the wind at a spot, on the trees' clock. Hair, skirt and cloth all read it.
- `fx.ts`: `createCharacterFx(model)` bundles hair, blink, skirt and wearable; Player and the viewers call `fx.update(dt)`.
- `src/ui/Wardrobe.tsx`: the dressing room (O).

Viewer: `?characters&only=roland&wear=cape-blue&run=7&clip=Sprint_Loop` (`run` = m/s, camera rides along).


### Outfit colour sets

`KID_MASK=<png>` on `kid.py` also writes which texels are shirt (R), pants (G) and shoes (B), holding the cloth's shading (0.75 = plain colour). Saved as `public/models/characters/<id>-outfit.png` (cora, roland, amirah; rebuild it whenever that kid's `KID_CFG` changes which regions are clothes). `src/player/characters/outfit.ts` has the colour sets and `setOutfit(model, id, outfit)`; the recolouring itself is in `toonify()` (stylize.ts). Viewer: `&outfit=outfit-night`.

## Clothes, hats and costumes (attire)

No new models: `src/player/characters/attire.ts` paints tops and bottoms on the kid's body in the toon shader
(`stylize.ts`, `#ifdef ATTIRE`) from each vertex's rest position (`body.ts` measures the body and writes `aBody`).
A top or bottom is a cut (sleeve / leg length), a pattern, two colours and an optional chest decal. Head things
(`headwear.ts`) are small three.js shapes on the Head bone, sized by the measured head. Costumes (`costumes.ts`)
are a whole look plus a head piece and cover the other slots while worn. `cosmetics.ts` keeps what is on per slot,
`dress.ts` puts it on, `src/ui/Wardrobe.tsx` is the dressing room (O; Q / E change shelf), and
`src/games/unlocks.ts` says how each id is won (`npm run check:games` fails if an id has no rule).
Viewer: `?characters&only=cora&top=top-newyork&pants=pants-ripped&head=head-cap` or `&outfit=suit-space`.
Only cora, roland and amirah can wear clothes (they have clothes masks); everyone can wear head things.
