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

    KID_CFG='{"hair":"0.80,0.27,0.08","shirt":"0.95,0.95,0.95","heart":"0.95,0.45,0.55","pants":"0.55,0.88,0.74","shoes":"0.93,0.93,0.95","iris":"0.25,0.55,0.35","long_hair":{"wave":1,"bottom":0.6}}'   # cora-k
    KID_CFG='{"hair":"0.50,0.33,0.19","shirt":"0.13,0.17,0.33","heart":"0.13,0.17,0.33","long_sleeves":1,"pants":"0.16,0.17,0.20","trousers":1,"shoes":"0.10,0.55,0.55","iris":"0.35,0.30,0.18","long_hair":{"wave":1.8,"bottom":0.72}}'   # roland-k

Keys: hair, iris, skin (multiplier), shirt, heart, long_sleeves, pants, trousers, shoes, long_hair {wave, bottom, top,
half_top, half_bot, locks, thick, slope}. Both are built from kid C.
