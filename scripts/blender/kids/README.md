# Cartoon kids (kid-a .. kid-d)

Source: "Kids (avatars)" by TiZeta, CC Attribution, https://sketchfab.com/3d-models/kids-avatars-22ec160c6b594b4bb35aa503f945dbbd
(download the .blend from the model page; it is not in this repo). One mesh holds four kids, each with its own
bone set (prefix A_, B_, C_, D_; C is the red-haired kid).

    python kid.py <unzipped>/source/singleobjectandaction1.blend .cache/characters/mannequin-plain.glb C 1.3 /tmp/kid-C.glb
    npx gltf-transform optimize /tmp/kid-C.glb public/models/characters/kid-c.glb --compress meshopt --texture-compress webp --texture-size 1024

kid.py splits one kid out, swings arms, legs and fingers into our rig's T-pose (torso, head and feet keep their
modelled shape), moves our Quaternius skeleton onto the kid's joints and renames the weights. Run it with the
bpy venv from `npm run models:characters`.
