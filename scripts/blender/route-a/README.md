# Route A: Cora from concept art via image-to-3D

Experimental pipeline that made `public/models/characters/cora-a.glb` ("Cora (3D scan)" in the Player menu).

1. Concept art: Codex `$imagegen` (gpt-image-2) from family photos -> `cora-front-tpose.png` (front, T-POSE, white) and
   `cora-turnaround-v3.png` (front/side/back). Kept outside the repo in `~/Github/character-refs/`.
   The T-pose matters: an A-pose scan fuses the armpits and no weighting fixes that.
2. Mesh: Hunyuan3D 2.1 Mac port (`~/Github/character-refs/tools/hunyuan3d-2.1-mac`) on the front image, shape + Safe PBR.
   Its GLB has flipped UVs; use the re-exported `cora-hy-tpose-uvfix.glb`.
3. `weld.py in.glb hyw.glb` merges the per-triangle vertices and normalises: centred, feet at z=0, height H (env, 1.3).
4. `dump.py hyw.glb` writes mesh.npz and the Hunyuan texture; `bake.py 2048` projects the concept views onto the UVs.
   Each view is silhouette-fitted to the mesh (body and head separately), the front art owns the face, side art only
   above the shoulders, no side/back on the arms -> albedo.png.
5. `HAIRDUMP=tris.npy rig.py ...` then `hairfix.py tris.npy albedo.png albedo2.png` recolours white/shirt-coloured
   texels on the hair mass.
6. `rig.py hyw.glb <MPFB cora.glb (unoptimized, .cache/characters)> albedo2.png cora-a.glb`: fits the child skeleton
   (legs to slice centres, arms to their PCA axis, neck = most recessed point under the chin), copies weights from the
   MPFB body posed onto that skeleton, then: head rigid above the throat, hanging hair on spine_02/03 by height only,
   hair = colour test OR anything >4.5 cm off the back, arm weights only inside the arm capsules, hair-to-arm bridge
   faces cut, UV-seam duplicates share weights, face skin smoothed in welded space.
7. `npx gltf-transform optimize cora-a.glb public/models/characters/cora-a.glb --compress meshopt --texture-compress webp`.

Run the Blender scripts with the venv from scripts/build-characters.sh (`.cache/characters/venv/bin/python`); bake.py
needs numpy and Pillow (system python).
